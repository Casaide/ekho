package bare.foreground.service.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Binder;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

// Listens for direct messages while ekho is closed. Its own process, apart
// from ekho's (which ends when it's swiped away), so it carries on after a
// swipe, and Android starts it again after a reboot or an update. It holds
// the person's Nostr key, written by ekho beside its own state (listen.json),
// and opens each message to say who wrote and what, as ekho would: a saved
// contact by name with their words, anyone else only as someone new, and
// nothing for someone muted, ekho's own data or our own copies.
//
// While ekho runs it's bound here, and the listener says nothing: ekho tells
// of its own messages. Once ekho's process is gone, the binding goes with
// it, and messages from then on are told.
public class ListenService extends Service implements Relay.Listener {
  static final String CHANNEL = "listening";
  static final String NEW_CHANNEL = "closed";
  static final int ID = 0x656b6872;
  static final int NEW_ID = 0x656b6873;
  static final int STRANGER_ID = 0x656b6874;
  static final String STRANGER_CHANNEL = "requests";
  static final int LINES = 5;
  static final int LONGEST = 300;
  // ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING: allowed to start
  // after a reboot, unlike data sync.
  static final int REMOTE_MESSAGING = 512;
  static final int REMEMBER = 2000;
  static final long ANSWER = 10_000;

  static volatile ListenService instance = null;

  private HandlerThread thread;
  private Handler handler;
  private final Map<String, Relay> relays = new HashMap<>();
  private final LinkedHashSet<String> seen = new LinkedHashSet<>();
  private String pub = null;
  private byte[] secret = null;
  private final Map<String, String> names = new HashMap<>();
  private final java.util.Set<String> muted = new java.util.HashSet<>();
  // What's told: lines from contacts, newest last, and how many from people
  // not saved.
  private final java.util.ArrayDeque<String> lines = new java.util.ArrayDeque<>();
  private final java.util.Set<String> writers = new java.util.HashSet<>();
  private int strangers = 0;
  // Wraps taken and not yet noted or told: awake until there are none.
  private int pending = 0;
  private long configured = 0;
  private int bound = 0;
  private int told = 0;
  private boolean destroyed = false;
  private boolean saving = false;
  // Told at most once a second, however fast they come.
  private long toldAt = 0;
  private boolean telling = false;
  private PowerManager.WakeLock awake = null;
  private ConnectivityManager.NetworkCallback network = null;

  // Start it from ekho on screen, a boot, an update, or an alarm where
  // Android allows. Throws where it doesn't.
  static void start(Context context) {
    context.startForegroundService(new Intent(context, ListenService.class));
  }

  static File configFile(Context context) {
    return new File(context.getFilesDir(), "listen.json");
  }

  // { pub, secret, relays, names, muted } as ekho wrote it, or null for off.
  static JSONObject config(Context context) {
    try {
      File file = configFile(context);
      if (!file.exists()) return null;
      JSONObject config =
          new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
      if (!Sealed.HEX64.matcher(config.optString("pub")).matches()) return null;
      if (!Sealed.HEX64.matcher(config.optString("secret")).matches()) return null;
      if (config.optJSONArray("relays") == null) return null;
      return config;
    } catch (Throwable e) {
      return null;
    }
  }

  static void write(File file, String text) throws Exception {
    File temp = new File(file.getPath() + ".tmp");
    try (FileOutputStream out = new FileOutputStream(temp)) {
      out.write(text.getBytes(StandardCharsets.UTF_8));
      out.getFD().sync();
    }
    if (!temp.renameTo(file)) throw new Exception("can't write " + file);
  }

  @Override
  public void onCreate() {
    super.onCreate();
    thread = new HandlerThread("listen");
    thread.start();
    handler = new Handler(thread.getLooper());
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    // Foreground first, whatever follows: Android ends a service started
    // this way that doesn't say so within seconds.
    try {
      foreground();
    } catch (Throwable e) {
      Log.w(Relay.TAG, "foreground: " + e);
      stopSelf();
      return START_NOT_STICKY;
    }
    instance = this;
    post(this::reload);
    return START_STICKY;
  }

  private void foreground() {
    NotificationManager manager = getSystemService(NotificationManager.class);
    // Quiet and folded away: it's only there because Android asks.
    manager.createNotificationChannel(
        new NotificationChannel(
            CHANNEL, "Listening while ekho is closed", NotificationManager.IMPORTANCE_MIN));
    Notification notification =
        new Notification.Builder(this, CHANNEL)
            .setSmallIcon(ServiceBridge.icon(this))
            .setContentTitle("Listening for messages")
            .setContentText("You’ll hear of new messages even with ekho closed.")
            .setOngoing(true)
            .setContentIntent(KeepAliveService.launch(this))
            .build();
    startForeground(ID, notification, REMOTE_MESSAGING);
  }

  // The config again, if ekho changed it: relays added and dropped.
  private void reload() {
    if (destroyed) return;
    File file = configFile(this);
    JSONObject config = config(this);
    if (config == null) {
      stopSelf();
      return;
    }
    long changed = file.lastModified();
    if (changed == configured && pub != null) return;
    configured = changed;

    secret = Nip44.hex(config.optString("secret"));
    names.clear();
    JSONObject named = config.optJSONObject("names");
    if (named != null) {
      for (java.util.Iterator<String> keys = named.keys(); keys.hasNext(); ) {
        String k = keys.next();
        names.put(k, named.optString(k));
      }
    }
    muted.clear();
    JSONArray mutes = config.optJSONArray("muted");
    if (mutes != null) for (int i = 0; i < mutes.length(); i++) muted.add(mutes.optString(i));

    String key = config.optString("pub");
    if (!key.equals(pub)) {
      for (Relay relay : relays.values()) relay.stop();
      relays.clear();
      pub = key;
      loadSeen();
    }
    boolean firstRun = seen.isEmpty() && !seenFile().exists();
    if (firstRun) writeSeen();

    List<String> wanted = new ArrayList<>();
    JSONArray list = config.optJSONArray("relays");
    for (int i = 0; i < list.length(); i++) {
      String url = list.optString(i);
      if (url.startsWith("wss://") || url.startsWith("ws://")) wanted.add(url);
    }
    for (String url : new ArrayList<>(relays.keySet())) {
      if (!wanted.contains(url)) relays.remove(url).stop();
    }
    for (String url : wanted) {
      if (relays.containsKey(url)) continue;
      Relay relay = new Relay(url, pub, firstRun, this);
      relays.put(url, relay);
      relay.start();
    }
    watchNetwork();
    ListenAlarm.schedule(this);
  }

  // A new network (wifi to mobile and back): old sockets are dead.
  private void watchNetwork() {
    if (network != null) return;
    network =
        new ConnectivityManager.NetworkCallback() {
          @Override
          public void onAvailable(Network n) {
            check();
          }
        };
    try {
      getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network);
    } catch (Throwable e) {
      network = null;
    }
  }

  // From the alarm or a new network: every relay pinged, and the ones that
  // don't answer connect again.
  void check() {
    post(
        () -> {
          reload();
          if (destroyed) return;
          for (Relay relay : relays.values()) relay.ping();
          handler.postDelayed(
              guarded(
                  () -> {
                    for (Relay relay : relays.values()) relay.dropIfStale();
                  }),
              ANSWER);
        });
  }

  // Every task on the listener's thread, caught: one that throws would end
  // the process, and with it every relay.
  private void post(Runnable task) {
    handler.post(guarded(task));
  }

  private static Runnable guarded(Runnable task) {
    return () -> {
      try {
        task.run();
      } catch (Throwable e) {
        Log.w(Relay.TAG, "listener: " + e);
      }
    };
  }

  @Override
  public boolean known(String id) {
    synchronized (seen) {
      return seen.contains(id);
    }
  }

  @Override
  public void onWrap(Relay relay, String id, JSONObject wrap, boolean quiet) {
    // Seen already (the same wrap from another relay): nothing to wake for.
    synchronized (seen) {
      if (seen.contains(id)) return;
    }
    // The phone may have woken only for this packet: awake until it's
    // noted, or told, and no longer.
    awake(+1);
    post(
        () -> {
          try {
            synchronized (seen) {
              if (!seen.add(id)) return;
              while (seen.size() > REMEMBER) seen.remove(seen.iterator().next());
            }
            saveSeen();
            if (quiet || bound > 0 || secret == null) return;
            Sealed message = Sealed.open(wrap, secret);
            if (message == null || !said(message)) return;
            tellSoon();
          } finally {
            awake(-1);
          }
        });
  }

  // A message to tell of, noted: true if there's something to say.
  private boolean said(Sealed message) {
    // Chat (14) and files (15) only: ekho's own data (a profile, a key
    // notice) and anything else are passed over, as are our own copies.
    if (message.kind != 14 && message.kind != 15) return false;
    if (message.from.equals(pub) || muted.contains(message.from)) return false;
    String name = names.get(message.from);
    if (name == null) {
      strangers++;
      return true;
    }
    String text = message.kind == 15 ? "sent a file" : message.content.trim();
    if (text.isEmpty()) return false;
    if (text.length() > LONGEST) text = text.substring(0, LONGEST) + "…";
    writers.add(name);
    lines.addLast(name + ": " + text);
    while (lines.size() > LINES) lines.removeFirst();
    told++;
    return true;
  }

  // Held while any wrap waits: one lock, not counted by Android, so a
  // release never comes before its acquire. Ten seconds at most each time.
  private synchronized void awake(int change) {
    pending = Math.max(0, pending + change);
    try {
      if (awake == null) {
        awake =
            getSystemService(PowerManager.class)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, getPackageName() + ":wrap");
        awake.setReferenceCounted(false);
      }
      if (pending > 0) awake.acquire(10_000);
      else if (awake.isHeld()) awake.release();
    } catch (Throwable e) {
      // Told a little later, then.
    }
  }

  private void tellSoon() {
    if (telling) return;
    long wait = Math.max(0, toldAt + 1_000 - SystemClock.elapsedRealtime());
    telling = true;
    awake(+1);
    handler.postDelayed(
        guarded(
            () -> {
              try {
                telling = false;
                if (destroyed || bound > 0) return;
                toldAt = SystemClock.elapsedRealtime();
                if (told > 0) tell();
                if (strangers > 0) tellStrangers();
              } finally {
                awake(-1);
              }
            }),
        wait);
  }

  // One notification for contacts, however many write: it sounds once, then
  // counts, showing the newest lines.
  private void tell() {
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(NEW_CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(
              NEW_CHANNEL, "Messages while ekho is closed", NotificationManager.IMPORTANCE_HIGH));
    }
    String last = lines.peekLast();
    String title;
    String text;
    if (writers.size() == 1) {
      title = writers.iterator().next();
      text = last.substring(title.length() + 2);
    } else {
      title = told + " new messages";
      text = last;
    }
    Notification.InboxStyle style = new Notification.InboxStyle();
    for (String line : lines) style.addLine(writers.size() == 1 ? line.substring(title.length() + 2) : line);
    if (told > lines.size()) style.setSummaryText(told + " new messages");
    Notification notification =
        new Notification.Builder(this, NEW_CHANNEL)
            .setSmallIcon(ServiceBridge.icon(this))
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(style)
            .setNumber(told)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(KeepAliveService.launch(this))
            .build();
    manager.notify(NEW_ID, notification);
  }

  // People not saved: quiet, with no words of theirs, as ekho keeps their
  // messages as requests.
  private void tellStrangers() {
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(STRANGER_CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(
              STRANGER_CHANNEL, "Message requests while ekho is closed", NotificationManager.IMPORTANCE_LOW));
    }
    Notification notification =
        new Notification.Builder(this, STRANGER_CHANNEL)
            .setSmallIcon(ServiceBridge.icon(this))
            .setContentTitle(strangers == 1 ? "Someone new wrote to you" : strangers + " messages from people you haven’t saved")
            .setContentText("Open ekho to see who.")
            .setNumber(strangers)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(KeepAliveService.launch(this))
            .build();
    manager.notify(STRANGER_ID, notification);
  }

  private File seenFile() {
    return new File(getFilesDir(), "listen-seen.txt");
  }

  private void loadSeen() {
    seen.clear();
    try {
      File file = seenFile();
      if (!file.exists()) return;
      List<String> lines = Files.readAllLines(file.toPath(), StandardCharsets.UTF_8);
      // Another key's: start over, as on the first run.
      if (lines.isEmpty() || !lines.get(0).equals(pub)) {
        file.delete();
        return;
      }
      synchronized (seen) {
        for (int i = 1; i < lines.size(); i++) seen.add(lines.get(i));
      }
    } catch (Throwable e) {
      seen.clear();
    }
  }

  // Written a moment later, once for a burst (a relay's backlog).
  private void saveSeen() {
    if (saving) return;
    saving = true;
    handler.postDelayed(
        guarded(
            () -> {
              saving = false;
              writeSeen();
            }),
        1_000);
  }

  private void writeSeen() {
    try {
      StringBuilder text = new StringBuilder(pub).append('\n');
      synchronized (seen) {
        for (String id : seen) text.append(id).append('\n');
      }
      write(seenFile(), text.toString());
    } catch (Throwable e) {
      Log.w(Relay.TAG, "seen: " + e);
    }
  }

  // ekho is running: it tells of its own messages, and what was told here
  // is read there.
  @Override
  public IBinder onBind(Intent intent) {
    opened();
    return new Binder();
  }

  @Override
  public void onRebind(Intent intent) {
    opened();
  }

  private void opened() {
    post(
        () -> {
          bound++;
          told = 0;
          strangers = 0;
          lines.clear();
          writers.clear();
          NotificationManager manager = getSystemService(NotificationManager.class);
          manager.cancel(NEW_ID);
          manager.cancel(STRANGER_ID);
        });
  }

  @Override
  public boolean onUnbind(Intent intent) {
    post(() -> bound = 0);
    return true;
  }

  @Override
  public void onDestroy() {
    instance = null;
    try {
      // Still wanted (Android stopped it): the alarm may bring it back.
      if (config(this) == null) ListenAlarm.cancel(this);
      if (network != null) {
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
      }
    } catch (Throwable e) {
      // Nothing to undo.
    }
    // On its own thread, which owns the relays.
    post(
        () -> {
          destroyed = true;
          for (Relay relay : relays.values()) relay.stop();
          relays.clear();
          if (saving) writeSeen();
          thread.quitSafely();
        });
    super.onDestroy();
  }
}

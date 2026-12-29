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
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

// Listens for direct messages while ekho is closed. Its own process, apart
// from ekho's (which ends when it's swiped away), so it carries on after a
// swipe, and Android starts it again after a reboot or an update. It holds
// the person's Nostr key, written by ekho beside its own state (listen.json),
// and opens each message to say who wrote and what, as ekho would: a saved
// contact by name with their words, anyone else who gets through only as someone new, and
// nothing for whoever ekho drops, ekho's own data or our own copies.
//
// While ekho runs it's bound here, and the listener says nothing: ekho tells
// of its own messages. Once ekho's process is gone, the binding goes with
// it, and messages from then on are told.
public class ListenService extends Service implements Relay.Listener {
  static final String CHANNEL = "listening";
  // What messages told here had before they shared ekho's own channel.
  static final String OLD_CHANNEL = "closed";
  // The same as ekho's own service (KeepAliveService.ID): one lasting
  // notification for the app, whichever is running. While ekho runs, its
  // own words show; once it's gone, the listener's.
  static final int ID = KeepAliveService.ID;
  static final int STRANGER_ID = 0x656b6874;
  static final String STRANGER_CHANNEL = "requests";
  // ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING: allowed to start
  // after a reboot, unlike data sync.
  static final int REMOTE_MESSAGING = 512;
  // Wraps are remembered for as long as a relay may send them again (its
  // backlog is asked for two days and an hour back), and then a day more,
  // by when they reached us: so nothing is told twice, however many come.
  // A cap all the same, for a flood beyond any person's.
  static final long KEEP = Relay.BACK + 86_400;
  static final int REMEMBER = 20_000;
  static final long ANSWER = 10_000;

  static volatile ListenService instance = null;

  private HandlerThread thread;
  private Handler handler;
  private final Map<String, Relay> relays = new HashMap<>();
  // By key, when each reached us (seconds), oldest first.
  private final java.util.LinkedHashMap<String, Long> seen = new java.util.LinkedHashMap<>();
  private String pub = null;
  private byte[] secret = null;
  private final Map<String, String> names = new HashMap<>();
  // What each goes by, here and to themselves.
  private final Map<String, java.util.Set<String>> called = new HashMap<>();
  // How ekho notifies of each: by key, { id, person, picture }.
  private JSONObject chats = null;
  private final Map<String, Integer> ids = new HashMap<>();
  // Whose offers of files are told.
  private final java.util.Set<String> files = new java.util.HashSet<>();
  // Files offered that ekho has already.
  private final java.util.Set<String> had = new java.util.HashSet<>();
  private final java.util.Set<String> others = new java.util.HashSet<>();
  private final Told told = new Told();
  // Wraps taken and not yet noted or told: awake until there are none.
  private int pending = 0;
  private long configured = 0;
  private int bound = 0;
  // ekho let go of the listener: only then is the shared notification the
  // listener's to say. Not before ekho first binds, when its own is up.
  private boolean unbound = false;
  private boolean destroyed = false;
  private boolean saving = false;
  // Told at most once a second, however fast they come.
  private long toldAt = 0;
  private boolean telling = false;
  static final long STRANGERS_EVERY = 5 * 60_000;
  private long strangersAt = -STRANGERS_EVERY;
  private boolean strangersWaiting = false;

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

  // { pub, secret, relays, names, chats, others, offered } as ekho wrote it, or null for off.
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
    try {
      getSystemService(NotificationManager.class).deleteNotificationChannel(OLD_CHANNEL);
    } catch (Throwable e) {
      // Only an unused line in the app's settings.
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    // Foreground first, whatever follows: Android ends a service started
    // this way that doesn't say so within seconds.
    try {
      foreground();
    } catch (Throwable e) {
      Log.w(Relay.TAG, "foreground: " + e);
      // Tried again later, in case Android allows it then.
      try {
        ListenAlarm.schedule(this, ListenAlarm.LATER);
      } catch (Throwable ignored) {
        // No alarm: ekho starts it when it's opened.
      }
      stopSelf();
      return START_NOT_STICKY;
    }
    instance = this;
    post(this::reload);
    return START_STICKY;
  }

  private void foreground() {
    // ekho's own one, if it's showing: taken as it is, so nothing changes.
    Notification showing = showing();
    startForeground(ID, showing != null ? showing : own(), REMOTE_MESSAGING);
  }

  // Quiet and folded away: it's only there because Android asks.
  private Notification own() {
    NotificationManager manager = getSystemService(NotificationManager.class);
    manager.createNotificationChannel(
        new NotificationChannel(
            CHANNEL, "Listening while ekho is closed", NotificationManager.IMPORTANCE_MIN));
    return new Notification.Builder(this, CHANNEL)
        .setSmallIcon(ServiceBridge.icon(this))
        .setContentTitle("Listening for messages")
        .setContentText("You’ll hear of new messages even with ekho closed.")
        .setOngoing(true)
        .setGroup(KeepAliveService.GROUP)
        .setContentIntent(KeepAliveService.launch(this))
        .build();
  }

  private Notification showing() {
    for (android.service.notification.StatusBarNotification posted :
        getSystemService(NotificationManager.class).getActiveNotifications()) {
      if (posted.getId() == ID) return posted.getNotification();
    }
    return null;
  }

  // ekho's process went: the notification they shared says what's
  // running now, the listener alone, whether Android took ekho's away or
  // left its words. Allowed off screen: it's only a post.
  private void shown() {
    try {
      if (destroyed || bound > 0 || !unbound) return;
      Notification showing = showing();
      if (showing != null && CHANNEL.equals(showing.getChannelId())) return;
      getSystemService(NotificationManager.class).notify(ID, own());
    } catch (Throwable e) {
      Log.w(Relay.TAG, "shown: " + e);
    }
  }

  // The config again, if ekho changed it: relays added and dropped.
  private void reload() {
    if (destroyed) return;
    File file = configFile(this);
    long changed = file.lastModified();
    if (changed != 0 && changed == configured && pub != null) return;
    JSONObject config = config(this);
    if (config == null) {
      stopSelf();
      return;
    }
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
    chats = config.optJSONObject("chats");
    ids.clear();
    files.clear();
    called.clear();
    for (String k : names.keySet()) {
      JSONObject chat = chats == null ? null : chats.optJSONObject(k);
      if (chat != null) ids.put(k, chat.optInt("id"));
      if (chat != null && chat.optBoolean("files")) files.add(k);
      JSONArray by = chat == null ? null : chat.optJSONArray("called");
      if (by == null) continue;
      java.util.Set<String> all = new java.util.HashSet<>();
      for (int i = 0; i < by.length(); i++) all.add(by.optString(i));
      called.put(k, all);
    }
    others.clear();
    JSONArray rest = config.optJSONArray("others");
    if (rest != null) for (int i = 0; i < rest.length(); i++) others.add(rest.optString(i));

    had.clear();
    JSONArray offered = config.optJSONArray("offered");
    if (offered != null) for (int i = 0; i < offered.length(); i++) had.add(offered.optString(i));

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
          shown();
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
  public boolean known(String key) {
    synchronized (seen) {
      return seen.containsKey(key);
    }
  }

  @Override
  public void onWrap(Relay relay, String id, JSONObject wrap, boolean quiet) {
    // Seen already (the same wrap from another relay): nothing to wake for.
    synchronized (seen) {
      if (seen.containsKey(id)) return;
    }
    // The phone may have woken only for this packet: awake until it's
    // noted, or told, and no longer.
    awake(+1);
    post(
        () -> {
          try {
            synchronized (seen) {
              if (seen.containsKey(id)) return;
              long at = System.currentTimeMillis() / 1000;
              seen.put(id, at);
              forget(at);
            }
            saveSeen();
            if (quiet || bound > 0) return;
            // Contacts or mutes changed off screen: ekho wrote them only.
            reload();
            if (destroyed || secret == null) return;
            Sealed message = Sealed.open(wrap, secret);
            if (message == null) return;
            // Bitchat's comes again and again while ekho is closed.
            if (message.letter != null && !first(message.letter)) return;
            long now = System.currentTimeMillis() / 1000;
            int said = told.add(message, pub, names, ids, files, had, called, others, now);
            if (said == Told.CONTACT) tellSoon();
            if (said == Told.STRANGER) strangersSoon();
          } finally {
            awake(-1);
          }
        });
  }

  private boolean first(String letter) {
    synchronized (seen) {
      if (seen.containsKey(letter)) return false;
      seen.put(letter, System.currentTimeMillis() / 1000);
    }
    saveSeen();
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
                tell();
              } finally {
                awake(-1);
              }
            }),
        wait);
  }

  // Strangers are told at most every few minutes, and never kept awake
  // for: anyone with the key can write, as often as they like.
  private void strangersSoon() {
    if (strangersWaiting) return;
    strangersWaiting = true;
    long wait = Math.max(0, strangersAt + STRANGERS_EVERY - SystemClock.elapsedRealtime());
    handler.postDelayed(
        guarded(
            () -> {
              strangersWaiting = false;
              if (destroyed || bound > 0 || told.strangers == 0) return;
              strangersAt = SystemClock.elapsedRealtime();
              tellStrangers();
            }),
        wait);
  }

  // One for each contact who wrote, as ekho itself would show it.
  private void tell() {
    for (Map.Entry<Integer, Told.Talk> entry : told.talks.entrySet()) {
      Told.Talk talk = entry.getValue();
      if (!talk.fresh) continue;
      // One that can't be shown stays to be tried with the next, and holds up
      // nobody else's.
      try {
        Chat.show(
            this, entry.getKey(), talk, chats == null ? null : chats.optJSONObject(talk.from));
        talk.fresh = false;
      } catch (RuntimeException e) {
        Log.w(Relay.TAG, "tell: " + e);
      }
    }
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
            .setContentTitle(told.strangersTitle())
            .setContentText("Open ekho to see who.")
            .setNumber(told.strangers)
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

  // The oldest let go: past KEEP, or past the cap. Hold `seen`.
  private void forget(long now) {
    java.util.Iterator<Map.Entry<String, Long>> oldest = seen.entrySet().iterator();
    while (oldest.hasNext()) {
      Map.Entry<String, Long> entry = oldest.next();
      if (seen.size() <= REMEMBER && entry.getValue() >= now - KEEP) break;
      oldest.remove();
    }
  }

  private void loadSeen() {
    synchronized (seen) {
      seen.clear();
    }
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
        long now = System.currentTimeMillis() / 1000;
        for (int i = 1; i < lines.size(); i++) {
          String[] line = lines.get(i).split(" ");
          long at = now;
          try {
            if (line.length > 1) at = Long.parseLong(line[1]);
          } catch (NumberFormatException e) {
            // Kept as taken now.
          }
          seen.put(line[0], at);
        }
        forget(now);
      }
    } catch (Throwable e) {
      synchronized (seen) {
        seen.clear();
      }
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
        for (Map.Entry<String, Long> entry : seen.entrySet()) {
          text.append(entry.getKey()).append(' ').append(entry.getValue()).append('\n');
        }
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
          unbound = false;
          NotificationManager manager = getSystemService(NotificationManager.class);
          Chat.clear(manager);
          told.clear();
          manager.cancel(STRANGER_ID);
        });
  }

  @Override
  public boolean onUnbind(Intent intent) {
    post(
        () -> {
          bound = 0;
          unbound = true;
          // A moment for ekho's process to go, and its service restarted
          // without it to say so and stop.
          handler.postDelayed(guarded(this::shown), 5_000);
          handler.postDelayed(guarded(this::shown), 20_000);
        });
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

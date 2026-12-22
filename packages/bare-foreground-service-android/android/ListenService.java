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
// only the person's public key: it can tell a message came, not who wrote it
// or what it says, so it says "New message" and ekho shows the rest.
//
// While ekho runs it's bound here, and the listener says nothing: ekho tells
// of its own messages. Once ekho's process is gone, the binding goes with
// it, and messages from then on are told.
public class ListenService extends Service implements Relay.Listener {
  static final String CHANNEL = "listening";
  static final String NEW_CHANNEL = "closed";
  static final int ID = 0x656b6872;
  static final int NEW_ID = 0x656b6873;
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

  // { pub, relays } as ekho wrote it, or null for off.
  static JSONObject config(Context context) {
    try {
      File file = configFile(context);
      if (!file.exists()) return null;
      JSONObject config =
          new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
      if (config.optString("pub").length() != 64) return null;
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
  public void onWrap(Relay relay, String id, boolean quiet) {
    // Seen already (the same wrap from another relay): nothing to wake for.
    synchronized (seen) {
      if (seen.contains(id)) return;
    }
    // The phone may have woken only for this packet: awake until it's told.
    try {
      synchronized (this) {
        if (awake == null) {
          awake =
              getSystemService(PowerManager.class)
                  .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, getPackageName() + ":wrap");
          awake.setReferenceCounted(false);
        }
        awake.acquire(5_000);
      }
    } catch (Throwable e) {
      // Told a little later, then.
    }
    post(
        () -> {
          synchronized (seen) {
            if (!seen.add(id)) return;
            while (seen.size() > REMEMBER) seen.remove(seen.iterator().next());
          }
          saveSeen();
          if (quiet || bound > 0) return;
          told++;
          tellSoon();
        });
  }

  private void tellSoon() {
    if (telling) return;
    long wait = Math.max(0, toldAt + 1_000 - SystemClock.elapsedRealtime());
    telling = true;
    handler.postDelayed(
        guarded(
            () -> {
              telling = false;
              if (destroyed || bound > 0 || told == 0) return;
              toldAt = SystemClock.elapsedRealtime();
              tell();
            }),
        wait);
  }

  // One notification, however many come: it sounds once, then counts. A
  // stranger, or someone muted, can't make it ring again and again, and
  // the listener can't tell them apart from anyone else.
  private void tell() {
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(NEW_CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(
              NEW_CHANNEL, "Messages while ekho is closed", NotificationManager.IMPORTANCE_HIGH));
    }
    Notification notification =
        new Notification.Builder(this, NEW_CHANNEL)
            .setSmallIcon(ServiceBridge.icon(this))
            .setContentTitle(told == 1 ? "New message" : told + " new messages")
            .setContentText("Open ekho to read it.")
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(KeepAliveService.launch(this))
            .build();
    manager.notify(NEW_ID, notification);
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
          getSystemService(NotificationManager.class).cancel(NEW_ID);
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

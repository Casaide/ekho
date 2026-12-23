package bare.foreground.service.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.IBinder;
import android.os.PowerManager;

// Keeps the app's process running, and so its Bare runtime, while its
// activity is off screen. Android shows its notification for as long.
public class KeepAliveService extends Service {
  static final String CHANNEL = "service";
  static final int ID = 0x656b686f;
  // A group of its own, or Android folds it with a message into one line,
  // and a tap on that opens the app but not the chat.
  static final String GROUP = "service";
  static final int STOPPED_ID = 0x656b6870;
  // Its own channel, heard: a stopped app is something to act on, unlike the
  // quiet one that says it's running.
  static final String STOPPED_CHANNEL = "stopped";

  // Set while the service runs in this process: a process the system
  // started again for a receiver has no app code running.
  static volatile boolean running = false;

  // ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE and, API 34,
  // FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING.
  static final int CONNECTED_DEVICE = 16;
  static final int REMOTE_MESSAGING = 512;

  private PowerManager.WakeLock lock;

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    // Restarted by the system after the process died: there is no runtime
    // left to keep running, so say it stopped and how to start it again.
    if (intent == null) {
      stopped(this, "killed");
      stopSelf();
      return START_NOT_STICKY;
    }

    channel(this, intent.getStringExtra("channel"));

    Notification notification =
        new Notification.Builder(this, CHANNEL)
            .setSmallIcon(ServiceBridge.icon(this))
            .setContentTitle(intent.getStringExtra("title"))
            .setContentText(intent.getStringExtra("body"))
            .setOngoing(true)
            .setGroup(GROUP)
            .setContentIntent(launch(this))
            .build();

    // Connected device needs a Bluetooth permission granted; without it, run
    // as messaging alone.
    try {
      startForeground(ID, notification, CONNECTED_DEVICE | REMOTE_MESSAGING);
    } catch (SecurityException e) {
      startForeground(ID, notification, REMOTE_MESSAGING);
    }

    // Awake: the CPU keeps running with the screen off, so timers fire and
    // the app answers a server's pings. Without it the phone sleeps between
    // packets, and a server that pings may give up on it.
    awake(intent.getBooleanExtra("awake", false));

    // What to say if the process dies while wanted, kept where a restarted
    // service or the boot receiver can read it.
    prefs(this).edit().putString("stopped", intent.getStringExtra("stopped")).apply();
    getSystemService(NotificationManager.class).cancel(STOPPED_ID);

    running = true;
    CheckReceiver.schedule(this);

    // Sticky: if the process dies (memory, swiped away, updated) the system
    // starts the service again, with no intent, which says so above.
    return START_STICKY;
  }

  private void awake(boolean on) {
    if (on && lock == null) {
      lock =
          getSystemService(PowerManager.class)
              .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, getPackageName() + ":awake");
      lock.acquire();
    } else if (!on && lock != null) {
      lock.release();
      lock = null;
    }
  }

  @Override
  public void onDestroy() {
    running = false;
    try {
      CheckReceiver.cancel(this);
    } catch (Throwable e) {
      // Nothing scheduled.
    }
    awake(false);
    super.onDestroy();
  }

  // Swiped away from recents: the app is closing, and its runtime with it.
  @Override
  public void onTaskRemoved(Intent intent) {
    stopped(this, "swiped");
    stopSelf();
  }

  static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences("bare.foreground.service", Context.MODE_PRIVATE);
  }

  static void channel(Context context, String name) {
    if (name == null) name = "Running in the background";
    context
        .getSystemService(NotificationManager.class)
        .createNotificationChannel(
            new NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_LOW));
  }

  static PendingIntent launch(Context context) {
    Intent launch =
        context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    return PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE);
  }

  // The service was wanted and the app is gone: a notification saying so,
  // which opens the app again, and why it went (`reason`: killed, swiped,
  // boot or update), for the app to read when it's opened
  // (ServiceBridge.lastStop). Nothing if the app stopped the service itself.
  static void stopped(Context context, String reason) {
    SharedPreferences prefs = prefs(context);
    String text = prefs.getString("stopped", null);
    if (text == null) return;
    // The first word wins where a later one is only its echo: a swipe ends
    // the process, which the system then restarts as a "kill", and a kill
    // not yet seen stays one through a restart of the phone.
    String before = prefs.getString("reason", null);
    long ago = System.currentTimeMillis() - prefs.getLong("at", 0);
    boolean echo =
        ("swiped".equals(before) && reason.equals("killed") && ago < 60_000)
            || ("killed".equals(before) && !reason.equals("swiped"));
    if (!echo) {
      // Written now: the process is about to end.
      prefs
          .edit()
          .putString("reason", reason)
          .putLong("at", System.currentTimeMillis())
          .commit();
    }

    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(STOPPED_CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(
              STOPPED_CHANNEL, "When ekho stops", NotificationManager.IMPORTANCE_DEFAULT));
    }
    Notification notification =
        new Notification.Builder(context, STOPPED_CHANNEL)
            .setGroup(GROUP)
            .setSmallIcon(ServiceBridge.icon(context))
            .setContentTitle(context.getApplicationInfo().loadLabel(context.getPackageManager()))
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(launch(context))
            .build();
    context.getSystemService(NotificationManager.class).notify(STOPPED_ID, notification);
  }
}

package bare.foreground.service.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

// A short wake every few minutes while the service runs and the app asked
// for it (ServiceBridge.check): a sleeping phone runs no timers, so a
// connection that dropped quietly overnight is only noticed, and taken up
// again, once something wakes it. This is that something: the app's own
// code notices the time that passed and checks its connections, while this
// keeps the phone awake for a moment.
public class CheckReceiver extends BroadcastReceiver {
  // Long enough to reconnect and take what was missed; short enough to
  // cost little.
  static final long AWAKE = 30_000;

  @Override
  public void onReceive(Context context, Intent intent) {
    // An exception here would end the app's process with it.
    try {
      if (!KeepAliveService.running) return;
      PowerManager.WakeLock lock =
          context
              .getSystemService(PowerManager.class)
              .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, context.getPackageName() + ":check");
      lock.acquire(AWAKE);
      schedule(context);
    } catch (Throwable e) {
      Log.w("ekho-service", "check: " + e);
    }
  }

  // The next wake, if wanted. Inexact, and allowed while idle: in Doze
  // Android lets an app have one about every nine minutes at most.
  static void schedule(Context context) {
    int minutes = KeepAliveService.prefs(context).getInt("check", 0);
    if (minutes <= 0 || !KeepAliveService.running) return;
    context
        .getSystemService(AlarmManager.class)
        .setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + minutes * 60_000L,
            pending(context));
  }

  static void cancel(Context context) {
    context.getSystemService(AlarmManager.class).cancel(pending(context));
  }

  private static PendingIntent pending(Context context) {
    return PendingIntent.getBroadcast(
        context,
        1,
        new Intent(context, CheckReceiver.class),
        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
}

package bare.foreground.service.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

// Wakes the listener's process now and then while the phone sleeps: a
// relay that dropped quietly is found by a ping that gets no answer, and
// connected again. Runs in the listener's own process.
public class ListenAlarm extends BroadcastReceiver {
  static final long EVERY = 10 * 60_000;
  // While Android won't start it: tried again, further apart.
  static final long LATER = 60 * 60_000;
  static final long AWAKE = 30_000;

  @Override
  public void onReceive(Context context, Intent intent) {
    // An exception here would end the listener's process.
    try {
      ListenService service = ListenService.instance;
      if (service != null) {
        context
            .getSystemService(PowerManager.class)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, context.getPackageName() + ":listen")
            .acquire(AWAKE);
        service.check();
        schedule(context);
      } else if (ListenService.config(context) != null) {
        // Gone, but wanted: Android lets it start again from here only for
        // an app left out of battery saving. Started, it sets the next alarm
        // itself; refused, it's tried again in an hour.
        schedule(context, LATER);
        ListenService.start(context);
      }
    } catch (Throwable e) {
      Log.w(Relay.TAG, "alarm: " + e);
    }
  }

  static void schedule(Context context) {
    schedule(context, EVERY);
  }

  static void schedule(Context context, long after) {
    context
        .getSystemService(AlarmManager.class)
        .setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + after,
            pending(context));
  }

  static void cancel(Context context) {
    context.getSystemService(AlarmManager.class).cancel(pending(context));
  }

  private static PendingIntent pending(Context context) {
    return PendingIntent.getBroadcast(
        context,
        2,
        new Intent(context, ListenAlarm.class),
        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
}

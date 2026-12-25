package bare.notifications.android;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

// What a tapped notification opens: it keeps which one it was, for the app to
// hear, and brings the app itself to the front, running or not. Going by which
// notification is gone once the app is back isn't enough: Android may take it
// away only after.
public class OpenActivity extends Activity {
  private static final String OPEN = "bare.notifications.android.OPEN";

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    int id = getIntent().getIntExtra("id", -1);
    if (state == null) NotificationsBridge.tapped(id);
    // A running app draws on this thread, and has just been told: a turn for it
    // to go to what was tapped, and one to lay it out.
    Handler main = new Handler(Looper.getMainLooper());
    main.post(() -> main.post(() -> open(id)));
  }

  private void open(int id) {
    Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
    if (alone(launch.getComponent())) {
      // Not the launcher's intent, and with something in it: Android then knows
      // another page is wanted, and shows its picture of the last one for less
      // long, or not at all. It goes to the app's own screen, as it is.
      launch = new Intent(OPEN).setComponent(launch.getComponent()).putExtra("id", id);
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    } else {
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }
    startActivity(launch);
    finish();
  }

  // Whether the app is there with only its own screen. With a picker or a
  // question over that, any intent but the launcher's would start a second one
  // on top, which ends the app.
  private boolean alone(ComponentName screen) {
    try {
      for (ActivityManager.AppTask task : getSystemService(ActivityManager.class).getAppTasks()) {
        ActivityManager.RecentTaskInfo info = task.getTaskInfo();
        if (screen.equals(info.baseActivity)) return info.numActivities == 1;
      }
    } catch (RuntimeException e) {
      // One gone since they were listed.
    }
    return false;
  }

  static PendingIntent of(Context context, int id) {
    Intent intent =
        new Intent(context, OpenActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("id", id);
    return PendingIntent.getActivity(
        context, id, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
}

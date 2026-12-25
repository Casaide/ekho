package bare.notifications.android;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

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
    Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
    if (NotificationsBridge.alone()) {
      // Not the launcher's intent, and with something in it: Android then knows
      // another page is wanted, and doesn't show its picture of the last one
      // first. It goes to the app's own screen, on top as it is.
      Intent open = new Intent(OPEN).setComponent(launch.getComponent()).putExtra("id", id);
      open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
      launch = open;
    } else {
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }
    startActivity(launch);
    finish();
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

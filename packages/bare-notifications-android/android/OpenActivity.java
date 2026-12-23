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
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    if (state == null) NotificationsBridge.tapped(getIntent().getIntExtra("id", -1));
    Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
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

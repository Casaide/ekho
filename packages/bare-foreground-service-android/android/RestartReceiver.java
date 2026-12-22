package bare.foreground.service.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// After a reboot or an update, the app isn't running. Android won't let it
// start a foreground service from here, so if it was wanted, a notification
// opens the app again.
public class RestartReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    // An exception here would end the process.
    try {
      String action = intent.getAction();
      boolean update = Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
      KeepAliveService.stopped(context, update ? "update" : "boot");
    } catch (Throwable e) {
      android.util.Log.w("ekho-service", "restart: " + e);
    }
  }
}

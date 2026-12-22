package casa.cassidy.ekho.testpush;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Base64;
import android.util.Log;

// The least a push app does, for scripts/machine-android.sh: it answers every
// registration with an address, and delivers what the script gives it with
//   am broadcast -n .../.PushApp -a testpush.DELIVER --es token … --es body …
// It logs each registration, as `registered <token>` or `ended <token>`.
public class PushApp extends BroadcastReceiver {
  private static final String TAG = "testpush";
  private static final String CONNECTOR = "org.unifiedpush.android.connector.";

  @Override
  public void onReceive(Context context, Intent intent) {
    String token = intent.getStringExtra("token");
    String action = intent.getAction();
    if (action.endsWith(".REGISTER")) {
      Log.i(TAG, "registered " + token);
      Intent answer = to(token, "NEW_ENDPOINT");
      context.sendBroadcast(answer.putExtra("endpoint", "https://push.example.net/" + token));
    } else if (action.endsWith(".UNREGISTER")) {
      Log.i(TAG, "ended " + token);
      context.sendBroadcast(to(token, "UNREGISTERED"));
    } else if (action.equals("testpush.DELIVER")) {
      byte[] body = Base64.decode(intent.getStringExtra("body"), Base64.URL_SAFE);
      Intent message = to(token, "MESSAGE").putExtra("bytesMessage", body);
      context.sendBroadcast(message.putExtra("id", String.valueOf(System.nanoTime())));
    }
  }

  private static Intent to(String token, String action) {
    return new Intent(CONNECTOR + action)
        .setPackage("casa.cassidy.ekho")
        .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        .putExtra("token", token);
  }
}

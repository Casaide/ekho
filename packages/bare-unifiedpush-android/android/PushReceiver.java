package bare.unifiedpush.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// What the push app sends: declared in the manifest, so it arrives even when
// the app isn't running, and Android starts its process for it.
public class PushReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    // An exception here would end the process, the app's included, while
    // it runs: whatever goes wrong with one message is that message's alone.
    try {
      receive(context, intent);
    } catch (Throwable e) {
      android.util.Log.w("ekho-push", "push: " + e);
    }
  }

  private void receive(Context context, Intent intent) {
    String action = intent.getAction();
    String token = intent.getStringExtra("token");
    if (action == null || token == null) return;
    Context app = context.getApplicationContext();
    if (Senders.has(app, token)) {
      Senders.receive(app, action, token, intent, goAsync());
      return;
    }
    switch (action) {
      case PushBridge.CONNECTOR + "NEW_ENDPOINT":
        String endpoint = intent.getStringExtra("endpoint");
        if (endpoint != null) {
          PushBridge.onEndpoint(app, token, endpoint, intent.getStringExtra("id"));
        }
        break;
      case PushBridge.CONNECTOR + "REGISTRATION_FAILED":
        String reason = intent.getStringExtra("reason");
        // In words, from push apps on the spec before this one (AND_2).
        if (reason == null) reason = intent.getStringExtra("message");
        PushBridge.onFailed(app, token, reason);
        break;
      case PushBridge.CONNECTOR + "UNREGISTERED":
        PushBridge.onUnregistered(app, token);
        break;
      case PushBridge.CONNECTOR + "MESSAGE":
        byte[] body = intent.getByteArrayExtra("bytesMessage");
        if (body != null) PushBridge.onMessage(app, token, body, intent.getStringExtra("id"));
        break;
      default:
        break;
    }
  }
}

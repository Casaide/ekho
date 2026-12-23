package bare.pick.image.android;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;

// One picture made small by PickService, and what came of it, told once: its
// process ending without an answer is one too. All on the main thread.
class Shrinking implements ServiceConnection {
  private final Context context;
  private final Bundle asked = new Bundle();
  private boolean over = false;

  private Shrinking(Context context, Uri uri, int size, int max) {
    this.context = context;
    asked.putString("uri", uri.toString());
    asked.putInt("size", size);
    asked.putInt("max", max);
  }

  static void start(Context context, Uri uri, int size, int max) {
    Shrinking shrinking = new Shrinking(context, uri, size, max);
    Intent service = new Intent(context, PickService.class);
    if (!context.bindService(service, shrinking, Context.BIND_AUTO_CREATE)) {
      shrinking.end(null, "nothing to read it with");
    }
  }

  @Override
  public void onServiceConnected(ComponentName name, IBinder service) {
    // Bound again by itself after its process ended: said already.
    if (over) return;
    Message message = Message.obtain();
    message.setData(asked);
    message.replyTo =
        new Messenger(
            new Handler(
                Looper.getMainLooper(),
                (answer) -> {
                  Bundle said = answer.getData();
                  end(said.getByteArray("jpeg"), said.getString("problem"));
                  return true;
                }));
    try {
      new Messenger(service).send(message);
    } catch (RemoteException e) {
      end(null, e.toString());
    }
  }

  @Override
  public void onServiceDisconnected(ComponentName name) {
    end(null, "what reads photos stopped");
  }

  @Override
  public void onBindingDied(ComponentName name) {
    end(null, "what reads photos stopped");
  }

  private void end(byte[] jpeg, String problem) {
    if (over) return;
    over = true;
    context.unbindService(this);
    PickBridge.done(jpeg, problem);
  }
}

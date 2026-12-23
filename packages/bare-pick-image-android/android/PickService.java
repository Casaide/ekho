package bare.pick.image.android;

import android.app.Service;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Log;
import java.io.FileOutputStream;
import java.io.IOException;

// Makes a picked picture small, in a process of its own (the manifest says
// so). Photos are read by the phone maker's decoders, in native code, and
// Android ends a process whose photo provider dies: neither can be caught, so
// it's this process that ends, and the app is told.
public class PickService extends Service {
  private final Messenger messenger =
      new Messenger(new Handler(Looper.getMainLooper(), this::asked));

  @Override
  public IBinder onBind(Intent intent) {
    return messenger.getBinder();
  }

  private boolean asked(Message message) {
    // The message is used again once this returns.
    final Bundle asked = message.getData();
    final Messenger answer = message.replyTo;
    new Thread(() -> answer(answer, asked)).start();
    return true;
  }

  private static void write(String to, byte[] jpeg) throws IOException {
    try (FileOutputStream out = new FileOutputStream(to)) {
      out.write(jpeg);
    }
  }

  private void answer(Messenger to, Bundle asked) {
    Bundle said = new Bundle();
    // scripts/pictures-android.sh ends this process here.
    Log.i("ekho-pick", "reading a picture");
    try {
      Uri uri = Uri.parse(asked.getString("uri"));
      byte[] jpeg = PickBridge.shrink(this, uri, asked.getInt("size"), asked.getInt("max"));
      if (jpeg == null) said.putString("problem", "too big, however small it was made");
      else if (asked.getString("to") == null) said.putByteArray("jpeg", jpeg);
      else write(asked.getString("to"), jpeg);
    } catch (Throwable e) {
      // Errors too: running out of memory is one.
      Log.w("ekho-pick", "couldn't read a picture", e);
      said.putString("problem", e.toString());
    }
    Message message = Message.obtain();
    message.setData(said);
    try {
      to.send(message);
    } catch (RemoteException e) {
      // The app is gone: nobody to tell.
    }
  }
}

package bare.unifiedpush.android;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;

// What the push app binds to while it delivers a message, to raise this app
// to the foreground for a few seconds (UnifiedPush AND_3,
// RAISE_TO_FOREGROUND): binding is all it takes.
public class RaiseService extends Service {
  private final IBinder binder = new Binder();

  @Override
  public IBinder onBind(Intent intent) {
    return binder;
  }
}

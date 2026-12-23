package bare.pick.image.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Log;

// An invisible activity that opens the photo picker and takes its answer:
// the app's own activity can't be asked for a result from the addon.
public class PickActivity extends Activity {
  private static final int PICK = 0x7069;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the picker is open already.
    if (state != null) return;
    Intent pick = new Intent(MediaStore.ACTION_PICK_IMAGES);
    pick.setType("image/*");
    try {
      startActivityForResult(pick, PICK);
    } catch (android.content.ActivityNotFoundException e) {
      PickBridge.done(null, e.toString());
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    final Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    if (uri == null) {
      PickBridge.done(null, null);
    } else {
      final android.content.Context context = getApplicationContext();
      // Off the main thread: decoding a big photo takes a moment.
      new Thread(
              () -> {
                byte[] jpeg = null;
                String problem = null;
                try {
                  jpeg = PickBridge.shrink(context, uri);
                  if (jpeg == null) problem = "too big, however small it was made";
                } catch (Throwable e) {
                  // Errors too, as running out of memory is one: left alone
                  // on a thread, any of them ends the app.
                  Log.w("ekho-pick", "couldn't read a picture", e);
                  problem = e.toString();
                }
                PickBridge.done(jpeg, problem);
              })
          .start();
    }
    finish();
  }
}

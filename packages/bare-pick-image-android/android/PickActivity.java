package bare.pick.image.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;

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
      PickBridge.done(null);
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    final Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    if (uri == null) {
      PickBridge.done(null);
    } else {
      final android.content.Context context = getApplicationContext();
      // Off the main thread: decoding a big photo takes a moment.
      new Thread(
              () -> {
                byte[] jpeg = null;
                try {
                  jpeg = PickBridge.shrink(context, uri);
                } catch (Exception e) {
                  jpeg = null;
                }
                PickBridge.done(jpeg);
              })
          .start();
    }
    finish();
  }
}

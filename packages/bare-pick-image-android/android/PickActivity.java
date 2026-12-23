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
  // As index.js has it: no picker, rather than a picture it can't read.
  private static final String NONE = "no picker";

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the picker is open already.
    if (state != null) return;
    Shrinking.drop();
    Intent pick = new Intent(MediaStore.ACTION_PICK_IMAGES);
    pick.setType("image/*");
    try {
      startActivityForResult(pick, PICK);
    } catch (android.content.ActivityNotFoundException e) {
      PickBridge.done(null, NONE);
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    final Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    if (uri == null) {
      PickBridge.done(null, null);
    } else {
      Shrinking.start(getApplicationContext(), uri, PickBridge.size, PickBridge.max, PickBridge::done);
    }
    finish();
  }
}

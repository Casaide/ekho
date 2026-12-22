package bare.files.android;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

// An invisible activity that opens the system's file picker and takes its
// answer: the app's own activity can't be asked for a result from the addon.
public class OpenActivity extends Activity {
  private static final int PICK = 0x6669;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the picker is open already.
    if (state != null) return;
    Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
    pick.addCategory(Intent.CATEGORY_OPENABLE);
    pick.setType("*/*");
    try {
      startActivityForResult(pick, PICK);
    } catch (android.content.ActivityNotFoundException e) {
      FilesBridge.done(id(), -1, null, -1);
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    final Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    if (uri == null) {
      FilesBridge.done(id(), -1, null, -1);
    } else {
      final int id = id();
      final Context context = getApplicationContext();
      // Off the main thread: a file kept online may be fetched first.
      new Thread(() -> FilesBridge.picked(context, id, uri)).start();
    }
    finish();
  }

  // Which pick this is, for the answer to go to whoever asked.
  private int id() {
    return getIntent().getIntExtra("id", 0);
  }
}

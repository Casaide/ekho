package bare.files.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

// An invisible activity that has the user pick a folder on this phone, to be
// written to from then on, also after a restart.
public class FolderActivity extends Activity {
  private static final int FOLDER = 0x666f;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the picker is open already.
    if (state != null) return;
    Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
    pick.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
    try {
      startActivityForResult(pick, FOLDER);
    } catch (android.content.ActivityNotFoundException e) {
      FilesBridge.done(id(), -1, null, -1);
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    Uri folder = result == RESULT_OK && data != null ? data.getData() : null;
    // One of a run before: nobody would write to it or let it go.
    if (folder == null || getIntent().getIntExtra("run", 0) != FilesBridge.RUN) {
      FilesBridge.done(id(), -1, null, -1);
    } else {
      FilesBridge.pickedFolder(id(), folder);
    }
    finish();
  }

  // Which one this is, for the answer to go to whoever asked.
  private int id() {
    return getIntent().getIntExtra("id", 0);
  }
}

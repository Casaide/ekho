package bare.files.android;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;

// An invisible activity that opens the phone's camera app and takes its
// answer. The camera has its own permission, so ekho needs none.
public class TakeActivity extends Activity {
  private static final int TAKE = 0x7470;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the camera is open already.
    if (state != null) return;
    try {
      Uri uri = Taken.start(this, name());
      Intent take = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
      take.putExtra(MediaStore.EXTRA_OUTPUT, uri);
      take.setClipData(ClipData.newRawUri(null, uri));
      take.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
      startActivityForResult(take, TAKE);
    } catch (Exception e) {
      boolean none = e instanceof android.content.ActivityNotFoundException;
      FilesBridge.done(id(), none ? -3 : -4, null, -1);
      finish();
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    final Context context = getApplicationContext();
    final int id = id();
    final String name = name();
    final boolean took = result == RESULT_OK;
    // A camera needs a lot of memory, so Android may have ended ekho behind it.
    // Nobody waits for the photo then: it goes the way of one shared from
    // another app, and ekho asks who it's for.
    final boolean waited = getIntent().getIntExtra("run", 0) == FilesBridge.RUN;
    if (took && !waited) startActivity(FilesBridge.launch(this));
    // Off the main thread: the photo is read, and may be written again.
    new Thread(
            () -> {
              FilesBridge.Opened photo = Taken.finish(context, name, took);
              if (waited) {
                if (photo != null) FilesBridge.done(id, photo.fd, photo.name, photo.size);
                else FilesBridge.done(id, took ? -4 : -1, null, -1);
              } else if (took) {
                FilesBridge.setShared(Shared.of(photo));
              }
            })
        .start();
    finish();
  }

  // Which one this is, for the answer to go to whoever asked.
  private int id() {
    return getIntent().getIntExtra("id", 0);
  }

  private String name() {
    return getIntent().getStringExtra("name");
  }
}

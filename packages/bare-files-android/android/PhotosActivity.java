package bare.files.android;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import java.util.ArrayList;
import java.util.List;

// An invisible activity that opens the phone's photo picker, for as many as
// are wanted, and takes its answer. The picker runs apart and hands over only
// what's chosen, so the app never asks to see the user's photos. This one stays
// until they're open, as only it may open them.
public class PhotosActivity extends Activity {
  private static final int PHOTOS = 0x7073;

  private final Handler main = new Handler(Looper.getMainLooper());
  // The picker has said what's chosen.
  private boolean answered = false;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the picker is open already, or
    // it answered and there's nothing more to come.
    if (state != null) {
      if (state.getBoolean("answered")) finish();
      return;
    }
    Intent pick = new Intent(MediaStore.ACTION_PICK_IMAGES);
    pick.setType("image/*");
    int most = Math.min(Shared.MOST, MediaStore.getPickImagesMaxLimit());
    // One is what it gives without being told, and refuses to be told.
    if (most > 1) pick.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, most);
    try {
      startActivityForResult(pick, PHOTOS);
    } catch (android.content.ActivityNotFoundException e) {
      FilesBridge.done(id(), -1, null, -1);
      finish();
    }
  }

  @Override
  protected void onSaveInstanceState(Bundle state) {
    super.onSaveInstanceState(state);
    state.putBoolean("answered", answered);
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    answered = true;
    final List<Uri> photos = result == RESULT_OK && data != null ? chosen(data) : List.of();
    if (photos.isEmpty()) {
      handOver(new Shared());
      return;
    }
    main.postDelayed(() -> Spinner.show(this), Spinner.SLOW);
    final Context context = getApplicationContext();
    // Off the main thread: one kept online is fetched first.
    new Thread(
            () -> {
              Shared shared = Shared.of(context, photos);
              main.post(() -> handOver(shared));
            })
        .start();
  }

  private void handOver(Shared opened) {
    Shared shared = opened;
    // Gone back from meanwhile: none of them.
    if (isFinishing() || isDestroyed()) {
      opened.close();
      shared = new Shared();
    }
    // Android may have ended the app behind the picker. Nobody waits for them
    // then: they go the way of ones shared from another app.
    if (getIntent().getIntExtra("run", 0) == FilesBridge.RUN) {
      FilesBridge.pickedAll(id(), shared);
    } else if (!shared.files.isEmpty() || shared.left > 0) {
      FilesBridge.setShared(shared);
      startActivity(FilesBridge.launch(this));
    }
    finish();
  }

  // In the order they were tapped, where the picker says.
  private static List<Uri> chosen(Intent data) {
    List<Uri> all = new ArrayList<>();
    ClipData clip = data.getClipData();
    if (clip == null) {
      if (data.getData() != null) all.add(data.getData());
      return all;
    }
    for (int i = 0; i < clip.getItemCount(); i++) all.add(clip.getItemAt(i).getUri());
    return all;
  }

  // Which one this is, for the answer to go to whoever asked.
  private int id() {
    return getIntent().getIntExtra("id", 0);
  }
}

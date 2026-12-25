package bare.files.android;

import android.app.Activity;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

// What an invisible activity shows while it opens files: one kept online can
// take a while.
class Spinner {
  // Not before this, in milliseconds.
  static final int SLOW = 400;

  static void show(Activity activity) {
    if (activity.isFinishing() || activity.isDestroyed()) return;
    FrameLayout all = new FrameLayout(activity);
    int wrap = FrameLayout.LayoutParams.WRAP_CONTENT;
    all.addView(
        new ProgressBar(activity), new FrameLayout.LayoutParams(wrap, wrap, Gravity.CENTER));
    activity.setContentView(all);
  }
}

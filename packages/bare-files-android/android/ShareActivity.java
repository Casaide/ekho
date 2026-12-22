package bare.files.android;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

// ekho in the share menu: an invisible activity that opens what was shared,
// keeps it for the app to read, and brings the app itself to the front. It
// stays until the files are open, as only it may open them. Whatever is wrong
// with a share ends here, before ekho is started for it.
public class ShareActivity extends Activity {
  // Opening one kept online can take a while: said by a spinner after this.
  private static final int SLOW = 400;

  private final Handler main = new Handler(Looper.getMainLooper());

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: what it was for is gone.
    if (state != null) {
      finish();
      return;
    }
    main.postDelayed(this::spin, SLOW);
    final Intent intent = getIntent();
    final Context context = getApplicationContext();
    new Thread(
            () -> {
              Shared shared = Shared.from(context, intent);
              main.post(() -> done(shared));
            })
        .start();
  }

  private void done(Shared shared) {
    // Gone back from meanwhile.
    if (isFinishing() || isDestroyed()) {
      shared.close();
      return;
    }
    FilesBridge.setShared(shared);
    Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    startActivity(launch);
    finish();
  }

  private void spin() {
    if (isFinishing() || isDestroyed()) return;
    FrameLayout all = new FrameLayout(this);
    int wrap = FrameLayout.LayoutParams.WRAP_CONTENT;
    all.addView(new ProgressBar(this), new FrameLayout.LayoutParams(wrap, wrap, Gravity.CENTER));
    setContentView(all);
  }
}

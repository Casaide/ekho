package bare.open.url.android;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

// What a link of the app's own opens (the manifest says which): it keeps the
// link for the app to read, and brings the app itself to the front. The link
// comes from anywhere, so the app must ask before acting on it.
public class LinkActivity extends Activity {
  // Longer than any the app reads.
  private static final int LONGEST = 4096;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    String url = getIntent().getDataString();
    if (state == null && url != null && url.length() <= LONGEST) OpenBridge.setLink(url);
    Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    startActivity(launch);
    finish();
  }
}

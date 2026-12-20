package bare.notifications.android;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Bundle;

// An invisible activity that asks for runtime permissions and takes the
// answer. The addon starts after the app's own activity is on screen, so it
// can't count on knowing that activity to ask from.
public class AskActivity extends Activity {
  private static final int ASK = 0x6e6f;
  // Whether this one answered: ended any other way (the task cleared, the
  // system finishing it), it answers no, so no ask is left waiting.
  private boolean answered = false;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the dialog is open already.
    if (state != null) return;
    String[] names = getIntent().getStringArrayExtra("names");
    if (names == null || names.length == 0) {
      answer(false);
      return;
    }
    requestPermissions(names, ASK);
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    boolean all = results.length > 0;
    for (int result : results) {
      if (result != PackageManager.PERMISSION_GRANTED) all = false;
    }
    answer(all);
  }

  @Override
  protected void onDestroy() {
    super.onDestroy();
    // Recreated (turned, say), the next one takes the answer.
    if (isFinishing() && !answered) answer(false);
  }

  private void answer(boolean granted) {
    if (answered) return;
    answered = true;
    NotificationsBridge.answer(granted);
    finish();
  }
}

package bare.play.update.android;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

// An invisible activity that shows Play's update prompt and waits for its
// answer: the app's own activity can't be asked for one from the addon.
public class UpdateActivity extends Activity {
  private static final int UPDATE = 0x7570;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Brought back after the system ended it: the prompt is open already.
    if (state != null) return;
    if (!UpdateBridge.prompt(this, UPDATE)) finish();
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    UpdateBridge.answered();
    finish();
  }
}

package bare.files.android;

import java.io.File;

// Takes where it was taken out of a photo with ekho's own code, on a phone or
// an emulator, which has the Android it's written against:
//
//   CLASSPATH=ekho.apk:check.dex app_process / bare.files.android.TakeCheck <photo>
public class TakeCheck {
  public static void main(String[] args) throws Exception {
    Taken.unplace(new File(args[0]));
    System.out.println("taken out");
  }
}

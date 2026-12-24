package bare.files.android;

import java.io.File;

// Copies a photo as ekho does one just taken, the picture alone, on a phone or
// an emulator, which has the Android it's written against:
//
//   CLASSPATH=ekho.apk:check.dex app_process / bare.files.android.TakeCheck <photo> <copy>
public class TakeCheck {
  public static void main(String[] args) throws Exception {
    Taken.plain(new File(args[0]), new File(args[1]));
  }
}

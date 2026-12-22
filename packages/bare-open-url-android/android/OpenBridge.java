package bare.open.url.android;

import android.app.Application;
import android.content.Intent;
import android.net.Uri;

public class OpenBridge {
  private static Application app;

  // Set by LinkActivity, on another thread than it's read.
  private static String link = null;

  public static void init(Application a) {
    app = a;
  }

  static synchronized void setLink(String url) {
    link = url;
  }

  // The link that opened the app, once.
  public static synchronized String opened() {
    String url = link;
    link = null;
    return url;
  }

  // In whatever app handles it, usually the browser. Throws if none does.
  public static void open(String url) {
    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }
}

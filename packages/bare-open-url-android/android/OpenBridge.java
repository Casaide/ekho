package bare.open.url.android;

import android.app.Application;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;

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

  // In whatever app handles it, usually the browser; a page of the phone's own
  // settings for `settings:` and its name. Throws if nothing does.
  public static void open(String url) {
    Intent intent =
        url.startsWith("settings:")
            ? settings(url.substring("settings:".length()))
            : new Intent(Intent.ACTION_VIEW, Uri.parse(url));
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  private static Intent settings(String page) {
    if (page.equals("bluetooth")) return new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
    if (page.equals("lock")) return new Intent(Settings.ACTION_SECURITY_SETTINGS);
    // Ours, with what it's allowed.
    Uri self = Uri.fromParts("package", app.getPackageName(), null);
    return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self);
  }
}

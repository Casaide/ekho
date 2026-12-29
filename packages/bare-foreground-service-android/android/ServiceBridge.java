package bare.foreground.service.android;

import android.app.Activity;
import android.app.Application;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import android.view.WindowInsetsController;
import java.io.File;

public class ServiceBridge {
  private static final Handler main = new Handler(Looper.getMainLooper());

  private static Application app;
  private static volatile Activity current;
  // Whether the page is dark, once ekho has said.
  private static volatile Boolean night;

  public static void init(Application a) {
    app = a;
    LastExit.keepExceptions(app);
    app.registerActivityLifecycleCallbacks(
        new Application.ActivityLifecycleCallbacks() {
          @Override
          public void onActivityCreated(Activity a, Bundle b) {}

          @Override
          public void onActivityStarted(Activity a) {}

          @Override
          public void onActivityResumed(Activity a) {
            current = a;
            if (night != null) dress(a, night);
          }

          @Override
          public void onActivityPaused(Activity a) {}

          @Override
          public void onActivityStopped(Activity a) {}

          @Override
          public void onActivitySaveInstanceState(Activity a, Bundle b) {}

          @Override
          public void onActivityDestroyed(Activity a) {
            if (current == a) current = null;
            // Closed for good (swiped away): said before the process ends,
            // as the service may not hear of it in time.
            try {
              if (a.isFinishing() && !a.isChangingConfigurations() && isMain(a)) {
                KeepAliveService.stopped(app, "swiped");
              }
            } catch (Throwable e) {
              // Only a word lost.
            }
          }
        });
  }

  // The app's own screen, not one passing over it, such as the picker for a
  // picture or a permission: those finish while ekho runs on.
  private static boolean isMain(Activity a) {
    Intent launch = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
    return launch != null && a.getComponentName().equals(launch.getComponent());
  }

  // Start, or update the notification of the running service. Throws if the
  // app is in the background: Android lets only apps on screen start one.
  public static void start(
      String channel, String title, String body, boolean awake, String stopped) {
    Intent intent =
        new Intent(app, KeepAliveService.class)
            .putExtra("channel", channel)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("awake", awake)
            .putExtra("stopped", stopped);
    app.startForegroundService(intent);
  }

  // Stopped on purpose: nothing to say if the app goes away now.
  public static void stop() {
    KeepAliveService.prefs(app).edit().remove("stopped").apply();
    app.stopService(new Intent(app, KeepAliveService.class));
  }

  // Leave the app as the home button does, still running. Finishing the
  // activity would end the process, and Bare with it.
  public static void background() {
    main.post(
        () -> {
          Activity a = current;
          if (a != null) a.moveTaskToBack(true);
        });
  }

  // The icons in the phone's own bars: light over a dark page, dark over a
  // light one.
  public static void bars(boolean dark) {
    main.post(
        () -> {
          night = dark;
          Activity a = current;
          if (a != null) dress(a, dark);
        });
  }

  private static void dress(Activity a, boolean dark) {
    // Only how it looks: never worth ending for.
    try {
      // The opening screen's landscape is behind every page until now, and would
      // show wherever one is laid out anew, as with the keyboard.
      int ground = dark ? 0xFF0B1326 : 0xFFFAF8F4;
      a.getWindow().setBackgroundDrawable(new ColorDrawable(ground));
      a.getWindow().setStatusBarColor(ground);
      a.getWindow().setNavigationBarColor(ground);
      WindowInsetsController bars = a.getWindow().getInsetsController();
      if (bars == null) return;
      int both =
          WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
              | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
      bars.setSystemBarsAppearance(dark ? 0 : both, both);
    } catch (RuntimeException e) {
      Log.w("ekho", "bars", e);
    }
  }

  // Whether the system leaves the app alone in the background: not put to
  // sleep by battery optimisation, Doze or a vendor's app killer.
  public static boolean unrestricted() {
    return app.getSystemService(PowerManager.class)
        .isIgnoringBatteryOptimizations(app.getPackageName());
  }

  // Ask the person to let it run unrestricted, with the system's dialog.
  public static void askUnrestricted() {
    main.post(
        () -> {
          Activity a = current;
          if (a == null) return;
          a.startActivity(
              new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                  .setData(Uri.parse("package:" + app.getPackageName())));
        });
  }

  // Wake the phone every `minutes` while the service runs, for the app to
  // check its connections (CheckReceiver); 0 for never. At once if the
  // service runs, else from its next start.
  public static void check(int minutes) {
    KeepAliveService.prefs(app).edit().putInt("check", minutes).apply();
    if (KeepAliveService.running) {
      if (minutes > 0) CheckReceiver.schedule(app);
      else CheckReceiver.cancel(app);
    }
  }

  // Why the app went last time it was wanted, as JSON { reason, at }
  // (reason: killed, swiped, boot or update), or "" if it didn't. Read once.
  public static String lastStop() {
    SharedPreferences prefs = KeepAliveService.prefs(app);
    String reason = prefs.getString("reason", null);
    if (reason == null) return "";
    String json =
        "{\"reason\":\""
            + reason
            + "\",\"at\":"
            + prefs.getLong("at", 0)
            + "}";
    prefs.edit().remove("reason").remove("at").apply();
    return json;
  }

  // Why the app's processes ended, as a JSON array: see LastExit. Each read once.
  public static String exits() throws Exception {
    return LastExit.read(app);
  }

  private static ServiceConnection listening = null;

  private static synchronized void let(ServiceConnection connection) {
    try {
      app.unbindService(connection);
    } catch (Throwable e) {
      // Already gone.
    }
    if (listening == connection) listening = null;
  }

  // Listen for direct messages while the app is closed (ListenService):
  // JSON { pub, secret, relays, names, chats, others, offered } (the person's Nostr key and
  // its secret in hex, the relays' URLs, saved contacts' keys by name, who gets
  // through without being one, files offered that ekho has), or "" for off. Started here, so call it while on screen; bound
  // while the app runs, so the listener knows to keep quiet; `bind` false
  // lets it go (the app frozen off screen hears nothing, so it tells).
  public static synchronized void listen(String json, boolean bind) throws Exception {
    File file = ListenService.configFile(app);
    if (json.isEmpty()) {
      if (listening != null) app.unbindService(listening);
      listening = null;
      file.delete();
      new File(file.getPath() + ".tmp").delete();
      app.stopService(new Intent(app, ListenService.class));
      return;
    }
    if (!file.exists() || !json.equals(new String(java.nio.file.Files.readAllBytes(file.toPath()), "UTF-8"))) {
      ListenService.write(file, json);
    }
    if (!bind) {
      if (listening != null) app.unbindService(listening);
      listening = null;
      return;
    }
    ListenService.start(app);
    if (listening == null) {
      listening =
          new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName name, IBinder service) {}

            @Override
            public void onServiceDisconnected(ComponentName name) {}

            // Android gave the binding up (the service ended for good):
            // dropped, so the next listen() binds again.
            @Override
            public void onBindingDied(ComponentName name) {
              let(this);
            }

            @Override
            public void onNullBinding(ComponentName name) {
              let(this);
            }
          };
      app.bindService(new Intent(app, ListenService.class), listening, 0);
    }
  }

  // The config only, for the listener to read when a message comes: allowed
  // off screen, as nothing is started or bound. "" for off: it stops itself.
  public static synchronized void listenWrite(String json) throws Exception {
    File file = ListenService.configFile(app);
    if (json.isEmpty()) {
      file.delete();
      new File(file.getPath() + ".tmp").delete();
    } else {
      ListenService.write(file, json);
    }
  }

  // The app's own small icon if it has one (res/drawable/ic_notification),
  // else its launcher icon.
  static int icon(Context context) {
    int id =
        context
            .getResources()
            .getIdentifier("ic_notification", "drawable", context.getPackageName());
    return id != 0 ? id : context.getApplicationInfo().icon;
  }
}

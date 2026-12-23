package bare.foreground.service.android;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.SharedPreferences;
import android.util.Log;
import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import org.json.JSONObject;

// Why the app's process ended when it wasn't meant to, from Android's own
// record of it: a crash in native code ends the process before the app can
// write anything down.
class LastExit {
  // How far back Android's records are looked through.
  private static final int RECORDS = 16;

  // The stack of an exception nothing caught, which Android keeps no copy of
  // that the app may read. It still ends the process, as it would have.
  static void keepExceptions(Application app) {
    Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
    Thread.setDefaultUncaughtExceptionHandler(
        (thread, e) -> {
          try {
            String text = "on " + thread.getName() + ": " + Log.getStackTraceString(e);
            Files.write(stack(app).toPath(), text.getBytes("UTF-8"));
          } catch (Throwable lost) {
            // Only a word lost.
          }
          if (before != null) before.uncaughtException(thread, e);
        });
  }

  // The newest crash, freeze or kill not read before, as JSON { reason, status,
  // description, at, stack, trace }, or "". `stack` is an uncaught exception's;
  // `trace` a file with what Android wrote of it, for the caller to delete:
  // a tombstone (protobuf) for a native crash, text for a freeze.
  static String read(Application app) throws Exception {
    SharedPreferences prefs = KeepAliveService.prefs(app);
    long seen = prefs.getLong("exit", 0);
    ActivityManager manager = app.getSystemService(ActivityManager.class);
    for (ApplicationExitInfo exit : manager.getHistoricalProcessExitReasons(null, 0, RECORDS)) {
      // Newest first.
      if (exit.getTimestamp() <= seen) break;
      String reason = reason(exit.getReason());
      // The app's own process, not the listener's beside it.
      if (reason == null || !app.getPackageName().equals(exit.getProcessName())) continue;
      prefs.edit().putLong("exit", exit.getTimestamp()).apply();

      JSONObject json = new JSONObject();
      json.put("reason", reason);
      json.put("status", exit.getStatus());
      json.put("description", exit.getDescription() == null ? "" : exit.getDescription());
      json.put("at", exit.getTimestamp());
      File stack = stack(app);
      if (exit.getReason() == ApplicationExitInfo.REASON_CRASH && stack.exists()) {
        json.put("stack", new String(Files.readAllBytes(stack.toPath()), "UTF-8"));
      }
      stack.delete();
      File trace = new File(app.getCacheDir(), "exit.trace");
      try (InputStream in = exit.getTraceInputStream()) {
        if (in != null) {
          Files.copy(in, trace.toPath(), StandardCopyOption.REPLACE_EXISTING);
          json.put("trace", trace.getPath());
        }
      }
      return json.toString();
    }
    return "";
  }

  // Null for the ordinary ways to go: closed, swiped away, updated, or killed
  // by Android off screen.
  private static String reason(int reason) {
    switch (reason) {
      case ApplicationExitInfo.REASON_CRASH:
        return "crash";
      case ApplicationExitInfo.REASON_CRASH_NATIVE:
        return "native crash";
      case ApplicationExitInfo.REASON_SIGNALED:
        return "signal";
      case ApplicationExitInfo.REASON_ANR:
        return "froze";
      case ApplicationExitInfo.REASON_LOW_MEMORY:
        return "low memory";
      case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
        return "used too much";
      case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
        return "didn't start";
      default:
        return null;
    }
  }

  private static File stack(Application app) {
    return new File(app.getCacheDir(), "exit.stack");
  }
}

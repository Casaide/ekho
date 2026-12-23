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
import org.json.JSONArray;
import org.json.JSONObject;

// Why the app's process ended when it wasn't meant to, from Android's own
// record of it: a crash in native code ends the process before the app can
// write anything down.
class LastExit {
  // How far back Android's records are looked through.
  private static final int RECORDS = 16;
  // How many of them have their trace read, which can be megabytes.
  private static final int TRACES = 3;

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

  // Each end not read before, newest first, as a JSON array of { process,
  // reason, status, description, importance, memory, at, stack, trace }.
  // `importance` is Android's for how much on screen it was (100: in front),
  // `memory` what it held, in kB; `stack` an uncaught exception's; `trace` a
  // file with what Android wrote of it, for the caller to delete: a tombstone
  // (protobuf) for a native crash, text for a freeze.
  static String read(Application app) throws Exception {
    SharedPreferences prefs = KeepAliveService.prefs(app);
    long seen = prefs.getLong("exit", 0);
    ActivityManager manager = app.getSystemService(ActivityManager.class);
    JSONArray all = new JSONArray();
    int traces = 0;
    for (ApplicationExitInfo exit : manager.getHistoricalProcessExitReasons(null, 0, RECORDS)) {
      if (exit.getTimestamp() <= seen) break;
      String reason = reason(exit.getReason());
      if (reason == null) continue;
      String process = exit.getProcessName();
      JSONObject json = new JSONObject();
      json.put("process", process);
      json.put("reason", reason);
      json.put("status", exit.getStatus());
      json.put("description", exit.getDescription() == null ? "" : exit.getDescription());
      json.put("importance", exit.getImportance());
      json.put("memory", exit.getRss());
      json.put("at", exit.getTimestamp());
      // What more there is may not be readable: the rest is still told.
      try {
        File stack = stack(app);
        if (exit.getReason() == ApplicationExitInfo.REASON_CRASH
            && process.equals(app.getPackageName())
            && stack.exists()) {
          json.put("stack", new String(Files.readAllBytes(stack.toPath()), "UTF-8"));
          stack.delete();
        }
        if (traces < TRACES && trace(app, exit, json)) traces++;
      } catch (Exception e) {
        Log.w("ekho-exit", "couldn't read more of an exit", e);
      }
      all.put(json);
    }
    if (all.length() > 0) {
      prefs.edit().putLong("exit", all.getJSONObject(0).getLong("at")).apply();
    }
    return all.toString();
  }

  // Whether Android wrote anything of it.
  private static boolean trace(Application app, ApplicationExitInfo exit, JSONObject json)
      throws Exception {
    File trace = new File(app.getCacheDir(), "exit-" + exit.getTimestamp() + ".trace");
    try (InputStream in = exit.getTraceInputStream()) {
      if (in == null) return false;
      Files.copy(in, trace.toPath(), StandardCopyOption.REPLACE_EXISTING);
      json.put("trace", trace.getPath());
      return true;
    }
  }

  // Null for the ordinary ways to go: updated, stopped by the person, or a
  // permission taken away.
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
      case ApplicationExitInfo.REASON_DEPENDENCY_DIED:
        return "what it was using died";
      // A swipe from recents too: Bare ends the process with its screen.
      case ApplicationExitInfo.REASON_EXIT_SELF:
        return "closed";
      case ApplicationExitInfo.REASON_OTHER:
      case ApplicationExitInfo.REASON_UNKNOWN:
        return "other";
      default:
        return null;
    }
  }

  private static File stack(Application app) {
    return new File(app.getCacheDir(), "exit.stack");
  }
}

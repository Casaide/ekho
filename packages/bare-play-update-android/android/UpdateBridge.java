package bare.play.update.android;

import android.app.Activity;
import android.app.Application;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.util.Log;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallState;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

// Between the addon and Play's update library, which talks to the Play Store
// app on this phone. Whatever goes wrong there is no update, never an error:
// an app that isn't Play's, a phone with no Play Store.
public class UpdateBridge {
  private static final String TAG = "bare-play-update";

  // As index.js names them.
  private static final int NONE = 0;
  private static final int AVAILABLE = 1;
  private static final int DOWNLOADING = 2;
  private static final int READY = 3;

  static native void nativeOnState(int state, int code, int percent);

  private static Application app;
  private static AppUpdateManager manager;
  // The new version's code, which news of its download doesn't carry.
  private static int code = 0;
  // What UpdateActivity is to ask about, once.
  private static AppUpdateInfo asking = null;

  public static void init(Application a) {
    app = a;
  }

  public static String installer() throws PackageManager.NameNotFoundException {
    return app.getPackageManager()
        .getInstallSourceInfo(app.getPackageName())
        .getInstallingPackageName();
  }

  public static void check() {
    main(
        () ->
            manager()
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> safely(() -> tell(info)))
                .addOnFailureListener(UpdateBridge::failed));
  }

  // The prompt wants what Play says just now, and only once.
  public static void start() {
    main(
        () ->
            manager()
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> safely(() -> ask(info)))
                .addOnFailureListener(UpdateBridge::failed));
  }

  public static void finish() {
    main(() -> manager().completeUpdate().addOnFailureListener(e -> check()));
  }

  private static void ask(AppUpdateInfo info) {
    if (!takes(info)) {
      tell(info);
      return;
    }
    asking = info;
    Intent intent = new Intent(app, UpdateActivity.class);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // Play's prompt over an activity of ours, which gets its answer. False if
  // there's nothing to ask, as in a process started again only for the
  // activity.
  static boolean prompt(Activity activity, int request) {
    AppUpdateInfo info = asking;
    asking = null;
    if (info == null) return false;
    try {
      return manager()
          .startUpdateFlowForResult(
              info,
              activity,
              AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(),
              request);
    } catch (Exception e) {
      Log.w(TAG, e);
      return false;
    }
  }

  // Said yes or no: an activity Android started again in a new process has no
  // addon to tell.
  static void answered() {
    if (app != null) check();
  }

  // Made on first use, on the main thread, like everything here that uses it.
  private static AppUpdateManager manager() {
    if (manager == null) {
      manager = AppUpdateManagerFactory.create(app);
      manager.registerListener(state -> safely(() -> moved(state)));
    }
    return manager;
  }

  private static boolean takes(AppUpdateInfo info) {
    return info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
        && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE);
  }

  private static void tell(AppUpdateInfo info) {
    code = info.availableVersionCode();
    int state = stateOf(info.installStatus());
    if (state == NONE && takes(info)) state = AVAILABLE;
    nativeOnState(
        state, code, percent(info.bytesDownloaded(), info.totalBytesToDownload()));
  }

  private static void moved(InstallState install) {
    int state = stateOf(install.installStatus());
    // Failed or cancelled: whether it can still be had is Play's to say. So is
    // which version, for one going on since before this process.
    if (state == NONE || code == 0) check();
    else {
      nativeOnState(
          state, code, percent(install.bytesDownloaded(), install.totalBytesToDownload()));
    }
  }

  private static int stateOf(int status) {
    switch (status) {
      case InstallStatus.DOWNLOADED:
        return READY;
      case InstallStatus.PENDING:
      case InstallStatus.DOWNLOADING:
      case InstallStatus.INSTALLING:
        return DOWNLOADING;
      default:
        return NONE;
    }
  }

  private static int percent(long done, long total) {
    return total <= 0 ? 0 : (int) (done * 100 / total);
  }

  // Not reached, or not Play's copy: what it said last stands.
  private static void failed(Exception e) {
    Log.i(TAG, "no answer from Play: " + e.getMessage());
  }

  private static void main(Runnable run) {
    app.getMainExecutor().execute(() -> safely(run));
  }

  // On the main thread an exception would end the app.
  private static void safely(Runnable run) {
    try {
      run.run();
    } catch (RuntimeException | LinkageError e) {
      Log.w(TAG, e);
    }
  }
}

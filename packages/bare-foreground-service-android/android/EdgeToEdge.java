package bare.foreground.service.android;

import android.app.Activity;
import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;

// The app's window drawn edge to edge before Android 15 too, where it isn't by
// itself. Without it Android takes the keyboard's size for its own and never
// tells the app, whose bottom row then ends up under the keys. A provider only
// because Android makes one before any activity: it holds nothing.
public class EdgeToEdge extends ContentProvider {
  @Override
  public boolean onCreate() {
    if (Build.VERSION.SDK_INT >= 35) return true;
    if (!(getContext().getApplicationContext() instanceof Application)) return true;
    ((Application) getContext().getApplicationContext())
        .registerActivityLifecycleCallbacks(
            new Application.ActivityLifecycleCallbacks() {
              @Override
              public void onActivityCreated(Activity a, Bundle b) {
                // Never worth not starting for.
                try {
                  a.getWindow().setDecorFitsSystemWindows(false);
                } catch (RuntimeException e) {
                  Log.w("ekho", "edge to edge", e);
                }
              }

              @Override
              public void onActivityStarted(Activity a) {}

              @Override
              public void onActivityResumed(Activity a) {}

              @Override
              public void onActivityPaused(Activity a) {}

              @Override
              public void onActivityStopped(Activity a) {}

              @Override
              public void onActivitySaveInstanceState(Activity a, Bundle b) {}

              @Override
              public void onActivityDestroyed(Activity a) {}
            });
    return true;
  }

  @Override
  public Cursor query(Uri uri, String[] p, String s, String[] args, String order) {
    return null;
  }

  @Override
  public String getType(Uri uri) {
    return null;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    return null;
  }

  @Override
  public int delete(Uri uri, String s, String[] args) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String s, String[] args) {
    return 0;
  }
}

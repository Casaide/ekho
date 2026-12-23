package bare.pick.image.android;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;

// One picture, picked or in a file, made small by PickService, and what came of it, told once: its
// process ending without an answer is one too. All on the main thread.
class Shrinking implements ServiceConnection {
  // A photo takes a second or two; a decoder that hangs never answers.
  private static final long LONGEST = 60_000;

  // What came of it: the JPEG, null when it went to a file, or what went wrong.
  interface Done {
    void done(byte[] jpeg, String problem);
  }

  // The pick under way, if any.
  private static Shrinking current = null;

  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable late = () -> end(null, "it took too long");
  private final Context context;
  private final Uri uri;
  private final Bundle asked = new Bundle();
  private final Done done;
  private boolean over = false;

  private Shrinking(Context context, Uri uri, int size, int max, Done done) {
    this.done = done;
    this.context = context;
    this.uri = uri;
    asked.putString("uri", uri.toString());
    asked.putInt("size", size);
    asked.putInt("max", max);
  }

  static void start(Context context, Uri uri, int size, int max, Done done) {
    drop();
    Shrinking shrinking = new Shrinking(context, uri, size, max, done);
    current = shrinking;
    // What the picker lets us read ends with the activity that asked, which
    // can be before the picture is opened, unless it's kept.
    try {
      context
          .getContentResolver()
          .takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    } catch (SecurityException e) {
      // Not one that can be kept: read in time, most likely.
    }
    shrinking.ask();
  }

  // One of ekho's own files, or saved by it, to the file `to`. Apart from picks,
  // which give way only to each other.
  static void copy(Context context, Uri uri, String to, int size, int max, Done done) {
    Shrinking shrinking = new Shrinking(context, uri, size, max, done);
    shrinking.asked.putString("to", to);
    shrinking.ask();
  }

  private void ask() {
    Intent service = new Intent(context, PickService.class);
    try {
      if (!context.bindService(service, this, Context.BIND_AUTO_CREATE)) {
        end(null, "nothing to read it with");
        return;
      }
    } catch (RuntimeException e) {
      end(null, e.toString());
      return;
    }
    main.postDelayed(late, LONGEST);
  }

  // Another is being picked: nobody waits for this one now.
  static void drop() {
    if (current != null) current.close();
  }

  @Override
  public void onServiceConnected(ComponentName name, IBinder service) {
    // Bound again by itself after its process ended: said already.
    if (over) return;
    Message message = Message.obtain();
    message.setData(asked);
    message.replyTo =
        new Messenger(
            new Handler(
                main.getLooper(),
                (answer) -> {
                  Bundle said = answer.getData();
                  end(said.getByteArray("jpeg"), said.getString("problem"));
                  return true;
                }));
    try {
      new Messenger(service).send(message);
    } catch (RemoteException e) {
      end(null, e.toString());
    }
  }

  @Override
  public void onServiceDisconnected(ComponentName name) {
    end(null, "what reads photos stopped");
  }

  @Override
  public void onBindingDied(ComponentName name) {
    end(null, "what reads photos stopped");
  }

  private void end(byte[] jpeg, String problem) {
    if (over) return;
    close();
    done.done(jpeg, problem);
  }

  private void close() {
    over = true;
    if (current == this) current = null;
    main.removeCallbacks(late);
    try {
      context.unbindService(this);
    } catch (IllegalArgumentException e) {
      // Never bound.
    }
    try {
      context
          .getContentResolver()
          .releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    } catch (SecurityException e) {
      // Never kept.
    }
  }
}

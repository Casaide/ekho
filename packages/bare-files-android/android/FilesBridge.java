package bare.files.android;

import android.app.Application;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;
import org.json.JSONException;

// Between the addon and Android's files: one the user picks is handed over
// open, and files are saved to Downloads, hidden until they're whole. A file
// open here belongs to whoever it's handed to, who closes it.
public class FilesBridge {
  static native void nativeOnPicked(int id, int fd, String name, long size);

  static native void nativeOnShared();

  // This run of ekho, to tell an answer to it from one to a run before.
  static final int RUN = new Random().nextInt();

  private static Application app;
  // Set once the addon is loaded and its native method registered: a
  // process the system started again just to deliver a pick has neither.
  private static volatile boolean registered = false;

  public static void init(Application a) {
    app = a;
    registered = true;
  }

  // `id` comes back with what's picked.
  public static void pick(int id) {
    Intent intent = new Intent(app, OpenActivity.class);
    intent.putExtra("id", id);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // The same for photos the user has, as many as they like: each comes back
  // with `id`, then -1 once there are no more.
  public static void photos(int id) {
    Intent intent = new Intent(app, PhotosActivity.class);
    intent.putExtra("id", id);
    intent.putExtra("run", RUN);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // The same for a photo taken now, in the phone's camera app.
  public static void take(int id) {
    Intent intent = new Intent(app, TakeActivity.class);
    intent.putExtra("id", id);
    intent.putExtra("run", RUN);
    String now = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(new Date());
    intent.putExtra("name", "photo-" + now + ".jpg");
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // The same for a folder to write to from then on.
  public static void folder(int id) {
    Intent intent = new Intent(app, FolderActivity.class);
    intent.putExtra("id", id);
    intent.putExtra("run", RUN);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // Brings the app itself to the front, starting it if it isn't running.
  static Intent launch(Context context) {
    Intent launch =
        context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    return launch;
  }

  // `fd` is -1 when nothing was picked, -2 when it couldn't be opened, -3 when
  // there's no camera app, -4 when the photo it took couldn't be read, -5 when
  // the folder isn't on this phone, -6 for a folder, whose address `name` is.
  static void done(int id, int fd, String name, long size) {
    if (registered) nativeOnPicked(id, fd, name, size);
  }

  static void picked(Context context, int id, Uri uri) {
    Opened file = open(context, uri);
    if (file == null) done(id, -2, null, -1);
    else done(id, file.fd, file.name, file.size);
  }

  // Each of several, one that couldn't be opened as -2, then -1.
  static void pickedAll(int id, Shared all) {
    for (Opened file : all.files) done(id, file.fd, file.name, file.size);
    for (int i = 0; i < all.left; i++) done(id, -2, null, -1);
    done(id, -1, null, -1);
  }

  // Android's own files, on the phone or a card in it. Others' may be anywhere
  // online: writing there would wait for it.
  private static final String STORAGE = "com.android.externalstorage.documents";
  private static final int KEEP =
      Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

  static void pickedFolder(int id, Uri folder) {
    if (!STORAGE.equals(folder.getAuthority())) {
      done(id, -5, null, -1);
      return;
    }
    try {
      app.getContentResolver().takePersistableUriPermission(folder, KEEP);
      done(id, -6, folder.toString(), -1);
    } catch (SecurityException e) {
      done(id, -2, null, -1);
    }
  }

  // Not written to any more.
  public static void release(String folder) {
    app.getContentResolver().releasePersistableUriPermission(Uri.parse(folder), KEEP);
  }

  // A new file in a folder the user picked: its address.
  public static String createIn(String folder, String name) throws IOException {
    Uri tree = Uri.parse(folder);
    Uri at =
        DocumentsContract.buildDocumentUriUsingTree(
            tree, DocumentsContract.getTreeDocumentId(tree));
    Uri file =
        DocumentsContract.createDocument(app.getContentResolver(), at, typeOf(name), name);
    if (file == null) throw new IOException("Couldn't make a file in the folder");
    return file.toString();
  }

  // One of those, open for reading.
  public static int read(String uri) throws IOException {
    return open(inFolder(uri), "r");
  }

  public static void remove(String uri) throws IOException {
    DocumentsContract.deleteDocument(app.getContentResolver(), inFolder(uri));
  }

  private static boolean isInFolder(String uri) {
    return STORAGE.equals(Uri.parse(uri).getAuthority());
  }

  private static Uri inFolder(String uri) {
    if (!isInFolder(uri)) throw new IllegalArgumentException("Not a file in a folder");
    return Uri.parse(uri);
  }

  private static int open(Uri uri, String mode) throws IOException {
    ParcelFileDescriptor file = app.getContentResolver().openFileDescriptor(uri, mode);
    if (file == null) throw new IOException("Couldn't open the file");
    return file.detachFd();
  }

  // A file open for reading, its name and size as its owner says; `size` is
  // -1 when it doesn't.
  static class Opened {
    final int fd;
    final String name;
    final long size;

    Opened(int fd, String name, long size) {
      this.fd = fd;
      this.name = name;
      this.size = size;
    }

    void close() {
      try {
        ParcelFileDescriptor.adoptFd(fd).close();
      } catch (IOException e) {
        // Closed all the same.
      }
    }
  }

  // A name of any length, short enough to hand over, with both its ends.
  private static String near(String name) {
    int length = name.length();
    return length <= 1000 ? name : name.substring(0, 500) + name.substring(length - 500);
  }

  // Null when it can't be opened.
  static Opened open(Context context, Uri uri) {
    String name = null;
    long size = -1;
    ContentResolver files = context.getContentResolver();
    try (Cursor c =
        files.query(
            uri,
            new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE},
            null,
            null,
            null)) {
      if (c != null && c.moveToFirst()) {
        name = c.getString(0);
        if (!c.isNull(1)) size = c.getLong(1);
      }
    } catch (Exception e) {
      name = null;
    }
    try {
      ParcelFileDescriptor file = files.openFileDescriptor(uri, "r");
      if (file == null) return null;
      return new Opened(file.detachFd(), name == null ? "file" : near(name), size);
    } catch (Exception e) {
      return null;
    }
  }

  // Shared from another app, set by ShareActivity on another thread than
  // it's read. One nobody took gives way to the next.
  private static Shared shared = null;

  static synchronized void setShared(Shared next) {
    if (shared != null) shared.close();
    shared = next;
    // Running already, and maybe on screen beside the other app, where
    // nothing else would say so.
    if (registered) nativeOnShared();
  }

  // What was shared, once, as JSON; null when nothing was since it was last
  // asked. Its files are the caller's to close.
  public static synchronized String shared() throws JSONException {
    if (shared == null) return null;
    Shared taken = shared;
    shared = null;
    return taken.toJson();
  }

  // The chats the share menu offers by name from now on (Offered).
  public static void offer(String chats) throws JSONException {
    Offered.set(app, chats);
  }

  // A new file in Downloads that nobody else sees until `commit`: its address.
  public static String create(String name) {
    ContentValues values = new ContentValues();
    values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
    values.put(MediaStore.MediaColumns.MIME_TYPE, typeOf(name));
    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
    Uri uri =
        app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
    if (uri == null) throw new IllegalStateException("Couldn't make a file in Downloads");
    return uri.toString();
  }

  public static int write(String uri) throws IOException {
    return open(isInFolder(uri) ? inFolder(uri) : mine(uri), "w");
  }

  public static void commit(String uri) {
    ContentValues values = new ContentValues();
    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
    if (app.getContentResolver().update(mine(uri), values, null, null) != 1) {
      throw new IllegalStateException("The file is gone");
    }
  }

  // Only one that was never committed: a whole file is the user's.
  public static void discard(String uri) {
    ContentResolver files = app.getContentResolver();
    String[] pending = {MediaStore.MediaColumns.IS_PENDING};
    // Left out of what's asked for unless it says so.
    Bundle all = new Bundle();
    all.putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE);
    try (Cursor c = files.query(mine(uri), pending, all, null)) {
      if (c == null || !c.moveToFirst() || c.getInt(0) != 1) return;
    }
    files.delete(mine(uri), null, null);
  }

  // In whichever app opens its kind; throws if none does.
  public static void open(String uri) {
    Uri file = mine(uri);
    String type = app.getContentResolver().getType(file);
    Intent view = new Intent(Intent.ACTION_VIEW);
    view.setDataAndType(file, type == null ? "*/*" : type);
    view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    app.startActivity(view);
  }

  // Only ever a file in Downloads, whatever address is asked for.
  private static Uri mine(String uri) {
    return ContentUris.withAppendedId(
        MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentUris.parseId(Uri.parse(uri)));
  }

  // From how its name ends, never from what whoever sent it said it is. A
  // kind Android doesn't know keeps its name as it is.
  private static String typeOf(String name) {
    int dot = name.lastIndexOf('.');
    String ending = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ending);
    return type == null ? "application/octet-stream" : type;
  }
}

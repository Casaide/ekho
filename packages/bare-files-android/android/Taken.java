package bare.files.android;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.regex.Pattern;

// Where the camera app puts a photo it takes for ekho: a file of ekho's own,
// lent to it for that one photo, so it never shows in the phone's gallery or
// goes up with its backups. Gone from the folder once it's open here.
public class Taken extends ContentProvider {
  private static final Pattern NAME = Pattern.compile("photo-[0-9]{8}-[0-9]{6}\\.jpg");

  // Long enough for the last one to be handed over, and no camera is waited
  // for any more.
  private static final long LEFT = 60_000;

  private static File dir(Context context) {
    return new File(context.getCacheDir(), "taken");
  }

  // An empty file for the camera to fill, by its address. Any left from a
  // photo that never came back goes.
  static Uri start(Context context, String name) throws IOException {
    File dir = dir(context);
    File[] left = dir.listFiles();
    long now = System.currentTimeMillis();
    if (left != null) {
      for (File file : left) if (now - file.lastModified() > LEFT) file.delete();
    }
    dir.mkdirs();
    if (!new File(dir, name).createNewFile()) throw new IOException("Couldn't make a file");
    return Uri.parse("content://" + context.getPackageName() + ".taken/" + name);
  }

  // The photo open for reading, with nothing in it but the picture, and
  // nothing left in the folder; null when there's none, or it isn't whole.
  static FilesBridge.Opened finish(Context context, String name, boolean took) {
    File file = new File(dir(context), name);
    File plain = new File(dir(context), name + ".plain");
    try {
      if (!took || file.length() == 0) return null;
      plain(file, plain);
      ParcelFileDescriptor open =
          ParcelFileDescriptor.open(plain, ParcelFileDescriptor.MODE_READ_ONLY);
      return new FilesBridge.Opened(open.detachFd(), name, plain.length());
    } catch (IOException | RuntimeException e) {
      Log.w("ekho", "photo taken", e);
      return null;
    } finally {
      file.delete();
      plain.delete();
    }
  }

  // Cameras write where a photo was taken, and more, in it.
  static void plain(File from, File to) throws IOException {
    int upright =
        new ExifInterface(from.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
    try (InputStream in = new FileInputStream(from);
        OutputStream out = new FileOutputStream(to)) {
      Plain.copy(in, out, upright);
    }
  }

  private File at(Uri uri) throws FileNotFoundException {
    String name = uri.getLastPathSegment();
    if (name == null || !NAME.matcher(name).matches()) throw new FileNotFoundException();
    return new File(dir(getContext()), name);
  }

  @Override
  public boolean onCreate() {
    return true;
  }

  // Only the one being taken: never makes a file.
  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    int how = ParcelFileDescriptor.parseMode(mode) & ~ParcelFileDescriptor.MODE_CREATE;
    return ParcelFileDescriptor.open(at(uri), how);
  }

  @Override
  public Cursor query(Uri uri, String[] columns, String s, String[] args, String order) {
    String[] all = {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
    MatrixCursor found = new MatrixCursor(columns == null ? all : columns);
    try {
      File file = at(uri);
      MatrixCursor.RowBuilder row = found.newRow();
      row.add(OpenableColumns.DISPLAY_NAME, file.getName());
      row.add(OpenableColumns.SIZE, file.length());
    } catch (FileNotFoundException e) {
      // Nothing by that name.
    }
    return found;
  }

  @Override
  public String getType(Uri uri) {
    return "image/jpeg";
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

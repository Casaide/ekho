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
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.regex.Pattern;

// Where the camera app puts a photo it takes for ekho: a file of ekho's own,
// lent to it for that one photo, so it never shows in the phone's gallery or
// goes up with its backups. Gone from the folder once it's open here.
public class Taken extends ContentProvider {
  private static final Pattern NAME = Pattern.compile("photo-[0-9]{8}-[0-9]{6}\\.jpg");

  private static final String[] PLACE = {
    ExifInterface.TAG_GPS_ALTITUDE,
    ExifInterface.TAG_GPS_ALTITUDE_REF,
    ExifInterface.TAG_GPS_AREA_INFORMATION,
    ExifInterface.TAG_GPS_DATESTAMP,
    ExifInterface.TAG_GPS_DEST_BEARING,
    ExifInterface.TAG_GPS_DEST_BEARING_REF,
    ExifInterface.TAG_GPS_DEST_DISTANCE,
    ExifInterface.TAG_GPS_DEST_DISTANCE_REF,
    ExifInterface.TAG_GPS_DEST_LATITUDE,
    ExifInterface.TAG_GPS_DEST_LATITUDE_REF,
    ExifInterface.TAG_GPS_DEST_LONGITUDE,
    ExifInterface.TAG_GPS_DEST_LONGITUDE_REF,
    ExifInterface.TAG_GPS_DIFFERENTIAL,
    ExifInterface.TAG_GPS_DOP,
    ExifInterface.TAG_GPS_IMG_DIRECTION,
    ExifInterface.TAG_GPS_IMG_DIRECTION_REF,
    ExifInterface.TAG_GPS_LATITUDE,
    ExifInterface.TAG_GPS_LATITUDE_REF,
    ExifInterface.TAG_GPS_LONGITUDE,
    ExifInterface.TAG_GPS_LONGITUDE_REF,
    ExifInterface.TAG_GPS_MAP_DATUM,
    ExifInterface.TAG_GPS_MEASURE_MODE,
    ExifInterface.TAG_GPS_PROCESSING_METHOD,
    ExifInterface.TAG_GPS_SATELLITES,
    ExifInterface.TAG_GPS_SPEED,
    ExifInterface.TAG_GPS_SPEED_REF,
    ExifInterface.TAG_GPS_STATUS,
    ExifInterface.TAG_GPS_TIMESTAMP,
    ExifInterface.TAG_GPS_TRACK,
    ExifInterface.TAG_GPS_TRACK_REF,
    ExifInterface.TAG_GPS_VERSION_ID
  };

  private static File dir(Context context) {
    return new File(context.getCacheDir(), "taken");
  }

  // An empty file for the camera to fill, by its address. Any left from a
  // photo that never came back goes.
  static Uri start(Context context, String name) throws IOException {
    File dir = dir(context);
    File[] left = dir.listFiles();
    if (left != null) for (File file : left) file.delete();
    dir.mkdirs();
    if (!new File(dir, name).createNewFile()) throw new IOException("Couldn't make a file");
    return Uri.parse("content://" + context.getPackageName() + ".taken/" + name);
  }

  // The photo open for reading, and nothing left in the folder; null when
  // there's none, or it couldn't be read.
  static FilesBridge.Opened finish(Context context, String name, boolean took) {
    File file = new File(dir(context), name);
    try {
      if (!took || file.length() == 0) return null;
      unplace(file);
      ParcelFileDescriptor open =
          ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
      return new FilesBridge.Opened(open.detachFd(), name, file.length());
    } catch (IOException | RuntimeException e) {
      Log.w("ekho", "photo taken", e);
      return null;
    } finally {
      file.delete();
    }
  }

  // Where it was taken, which many cameras write into a photo, taken out.
  // Throws rather than let one through that still says it.
  static void unplace(File file) throws IOException {
    ExifInterface exif = new ExifInterface(file.getPath());
    if (!placed(exif)) return;
    for (String tag : PLACE) exif.setAttribute(tag, null);
    exif.saveAttributes();
    if (placed(new ExifInterface(file.getPath()))) throw new IOException("Still says where");
  }

  private static boolean placed(ExifInterface exif) {
    for (String tag : PLACE) if (exif.getAttribute(tag) != null) return true;
    return false;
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

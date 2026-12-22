package casa.cassidy.ekho.testshare;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

// Its photos, by name: `missing.jpg` can't be opened, and `slow.jpg` takes a
// while, as one kept online does.
public class Photos extends ContentProvider {
  @Override
  public boolean onCreate() {
    return true;
  }

  @Override
  public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
    MatrixCursor cursor =
        new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
    cursor.addRow(new Object[] {uri.getLastPathSegment(), made().length()});
    return cursor;
  }

  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    String name = uri.getLastPathSegment();
    if (name.equals("missing.jpg")) throw new FileNotFoundException(name);
    if (name.equals("slow.jpg")) SystemClock.sleep(4000);
    return ParcelFileDescriptor.open(made(), ParcelFileDescriptor.MODE_READ_ONLY);
  }

  private synchronized File made() {
    File file = new File(getContext().getCacheDir(), "photo.jpg");
    if (file.exists()) return file;
    try (FileOutputStream out = new FileOutputStream(file)) {
      Bitmap.createBitmap(800, 600, Bitmap.Config.ARGB_8888)
          .compress(Bitmap.CompressFormat.JPEG, 90, out);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
    return file;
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
  public int delete(Uri uri, String where, String[] args) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String where, String[] args) {
    return 0;
  }
}

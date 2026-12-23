package bare.pick.image.android;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;

// Between the addon and PickActivity: starts a pick, makes the picture small,
// and hands it back; then cuts the square the user chose from it.
public class PickBridge {
  static native void nativeOnPicked(byte[] jpeg, String problem);

  static native void nativeOnShrunk(int id, String problem);

  private static Application app;
  // Set once the addon is loaded and its native method registered: a
  // process the system started again just to deliver a pick has neither.
  private static volatile boolean registered = false;
  // The most pixels read: a phone's largest photos fit.
  private static final long MOST_JPEG = 250_000_000;
  private static final long MOST = 64_000_000;
  static int size = 640;
  static int max = 300 * 1024;

  public static void init(Application a) {
    app = a;
    registered = true;
  }

  public static void pick(int s, int m) {
    size = s;
    max = m;
    Intent intent = new Intent(app, PickActivity.class);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    app.startActivity(intent);
  }

  // The picture, or null and what went wrong, or null twice if they cancelled.
  static void done(byte[] jpeg, String problem) {
    if (registered) nativeOnPicked(jpeg, problem);
  }

  // A small copy of the picture at `from`, a path or an address, written to the
  // path `to`: nativeOnShrunk says `id` and what went wrong, or null.
  public static void shrink(int id, String from, String to, int size, int max) {
    Uri uri = from.startsWith("content:") ? Uri.parse(from) : Uri.fromFile(new File(from));
    new Handler(Looper.getMainLooper())
        .post(() -> Shrinking.copy(app, uri, to, size, max, (jpeg, problem) -> nativeOnShrunk(id, problem)));
  }

  // The whole picture, fitted within `size` by `size`, as a JPEG of at most
  // `max` bytes, lowering the quality until it fits; null if it never does.
  // ImageDecoder turns the picture the way its camera said it was held, and
  // gives it at the size wanted, not at full size.
  static byte[] shrink(Context context, Uri uri, int size, int max) throws IOException {
    ImageDecoder.Source source = ImageDecoder.createSource(context.getContentResolver(), uri);
    Bitmap decoded =
        ImageDecoder.decodeBitmap(
            source,
            (decoder, info, s) -> {
              int w = info.getSize().getWidth();
              int h = info.getSize().getHeight();
              // A few kilobytes can say they're a picture of any size, and only
              // a JPEG is read a part at a time.
              long most = "image/jpeg".equals(info.getMimeType()) ? MOST_JPEG : MOST;
              if ((long) w * h > most) throw new IllegalArgumentException("too large: " + w + "x" + h);
              float scale = Math.min(1f, (float) size / Math.max(w, h));
              decoder.setTargetSize(
                  Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
              decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
    return jpeg(decoded, max);
  }

  // The square at `x`, `y`, `side` pixels across, of a picture `shrink`
  // made, scaled to `size` across, as a JPEG of at most `max` bytes; null if
  // it never fits or the picture doesn't decode.
  public static byte[] crop(byte[] picture, int x, int y, int side, int size, int max) {
    Bitmap decoded = BitmapFactory.decodeByteArray(picture, 0, picture.length);
    if (decoded == null) return null;
    Bitmap square = Bitmap.createBitmap(decoded, x, y, side, side);
    Bitmap small = Bitmap.createScaledBitmap(square, size, size, true);
    if (square != decoded) decoded.recycle();
    if (small != square) square.recycle();
    return jpeg(small, max);
  }

  // Drawn from pixels, the photo's metadata (where and when it was taken)
  // stays behind. Recycles the bitmap.
  private static byte[] jpeg(Bitmap bitmap, int max) {
    for (int quality = 85; quality >= 20; quality -= 10) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out);
      if (out.size() <= max) {
        bitmap.recycle();
        return out.toByteArray();
      }
    }
    bitmap.recycle();
    return null;
  }
}

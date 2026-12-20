package bare.pick.image.android;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

// Between the addon and PickActivity: starts a pick, makes the picture small,
// and hands it back.
public class PickBridge {
  static native void nativeOnPicked(byte[] jpeg);

  private static Application app;
  // Set once the addon is loaded and its native method registered: a
  // process the system started again just to deliver a pick has neither.
  private static volatile boolean registered = false;
  static int size = 160;
  static int max = 10 * 1024;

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

  static void done(byte[] jpeg) {
    if (registered) nativeOnPicked(jpeg);
  }

  // The middle square of the picture, `size` across, as a JPEG of at most
  // `max` bytes, lowering the quality until it fits; null if it never does.
  // ImageDecoder turns the picture the way its camera said it was held.
  static byte[] shrink(Context context, Uri uri) throws IOException {
    ImageDecoder.Source source = ImageDecoder.createSource(context.getContentResolver(), uri);
    Bitmap decoded =
        ImageDecoder.decodeBitmap(
            source,
            (decoder, info, s) -> {
              int w = info.getSize().getWidth();
              int h = info.getSize().getHeight();
              // Decoded at about twice the size wanted, not at full size.
              float scale = Math.min(1f, size * 2f / Math.min(w, h));
              decoder.setTargetSize(
                  Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
              decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
    int side = Math.min(decoded.getWidth(), decoded.getHeight());
    Bitmap square =
        Bitmap.createBitmap(
            decoded, (decoded.getWidth() - side) / 2, (decoded.getHeight() - side) / 2, side, side);
    Bitmap small = Bitmap.createScaledBitmap(square, size, size, true);
    if (square != decoded) decoded.recycle();
    if (small != square) square.recycle();
    for (int quality = 85; quality >= 20; quality -= 10) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      small.compress(Bitmap.CompressFormat.JPEG, quality, out);
      if (out.size() <= max) {
        small.recycle();
        return out.toByteArray();
      }
    }
    small.recycle();
    return null;
  }
}

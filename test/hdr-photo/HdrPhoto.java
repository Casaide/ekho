import android.graphics.Bitmap;
import android.graphics.Gainmap;
import java.io.FileOutputStream;

// A 12 megapixel photo with a brightness map, as phones save them since
// Android 14, made up on the emulator itself: only Android writes them.
// Run with app_process: HdrPhoto <file>.
public class HdrPhoto {
  public static void main(String[] args) throws Exception {
    Bitmap photo = noise(3024, 4032);
    photo.setGainmap(new Gainmap(noise(1512, 2016)));
    try (FileOutputStream out = new FileOutputStream(args[0])) {
      photo.compress(Bitmap.CompressFormat.JPEG, 92, out);
    }
  }

  private static Bitmap noise(int width, int height) {
    Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
    int[] row = new int[width];
    java.util.Random random = new java.util.Random(7);
    for (int y = 0; y < height; y++) {
      for (int x = 0; x < width; x++) {
        int light = (x * 120 / width) + (y * 100 / height) + random.nextInt(30);
        row[x] = 0xff000000 | light << 16 | light << 8 | (255 - light);
      }
      bitmap.setPixels(row, 0, width, 0, y, width, 1);
    }
    return bitmap;
  }
}

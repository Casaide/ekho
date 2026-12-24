package bare.files.android;

import java.awt.Color;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;

// Photos with a place in them, wherever a camera could write it, and what
// Plain leaves of each.
public class PlainCheck {
  private static final String PLACE = "somewhere 42.1 23.7";
  private static int failed = 0;

  public static void main(String[] args) throws IOException {
    for (boolean progressive : new boolean[] {false, true}) {
      String kind = progressive ? "progressive " : "";
      byte[] photo = photo(progressive);
      byte[] exif = part(0xe1, "Exif\0\0" + PLACE);
      byte[] xmp = part(0xe1, "http://ns.adobe.com/xap/1.0/\0" + PLACE);
      byte[] filled = join(new byte[] {(byte) 0xff, (byte) 0xff}, exif);
      byte[] end = PLACE.getBytes(StandardCharsets.ISO_8859_1);
      same(kind + "as it is", photo, photo);
      same(kind + "exif", photo, with(photo, exif));
      same(kind + "exif after filling", photo, with(photo, filled));
      same(kind + "exif after stray bytes", photo, with(photo, join(new byte[] {1, 2, 3}, exif)));
      same(kind + "xmp", photo, with(photo, xmp));
      same(kind + "a comment", photo, with(photo, part(0xfe, PLACE)));
      same(kind + "another maker's part", photo, with(photo, part(0xe5, PLACE)));
      same(kind + "after the end", photo, join(photo, end));

      byte[] half = Arrays.copyOf(photo, photo.length / 2);
      refused(kind + "cut short", half);
      refused(kind + "without its end", Arrays.copyOf(photo, photo.length - 2));
    }

    byte[] photo = photo(false);
    byte[] colours = part(0xe2, "ICC_PROFILE\0\1\1colours");
    check("its colours stay", has(plain(with(photo, colours)), "ICC_PROFILE\0\1\1colours"));
    for (boolean little : new boolean[] {false, true}) {
      String kind = little ? "turned, little end first: " : "turned: ";
      byte[] turned = plain(with(photo, turned(little, 6)));
      check(kind + "no place", !has(turned, PLACE));
      check(kind + "said", has(turned, "Exif\0\0MM\0*\0\0\0\10\0\1\1\22\0\3\0\0\0\1\0\6"));
      check(kind + "still drawn", pixels(turned, pixels(photo, null)) != null);
    }
    check("a turn there isn't is left out", !has(plain(with(photo, turned(false, 9))), "Exif"));
    refused("nothing", new byte[0]);
    refused("not a photo", "not a photo".getBytes(StandardCharsets.ISO_8859_1));
    System.exit(failed);
  }

  private static byte[] photo(boolean progressive) throws IOException {
    BufferedImage image = new BufferedImage(320, 200, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    g.setPaint(new GradientPaint(0, 0, Color.ORANGE, 320, 200, Color.BLUE));
    g.fillRect(0, 0, 320, 200);
    g.drawString("a photo", 20, 90);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
    ImageWriteParam how = writer.getDefaultWriteParam();
    if (progressive) how.setProgressiveMode(ImageWriteParam.MODE_DEFAULT);
    writer.setOutput(ImageIO.createImageOutputStream(out));
    writer.write(null, new IIOImage(image, null, null), how);
    ((javax.imageio.stream.ImageOutputStream) writer.getOutput()).flush();
    return out.toByteArray();
  }

  // The same picture, with no place in it.
  private static void same(String name, byte[] photo, byte[] given) throws IOException {
    byte[] left = plain(given);
    check(name + ": no place", !has(left, PLACE));
    check(name + ": the same picture", pixels(left, pixels(photo, null)) != null);
  }

  private static void refused(String name, byte[] given) {
    try {
      plain(given);
      check(name + ": refused", false);
    } catch (IOException e) {
      check(name + ": refused", true);
    }
  }

  private static byte[] plain(byte[] photo) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    Plain.copy(new ByteArrayInputStream(photo), out);
    return out.toByteArray();
  }

  // Null when they aren't those `like` has.
  private static int[] pixels(byte[] photo, int[] like) throws IOException {
    BufferedImage image = ImageIO.read(new ByteArrayInputStream(photo));
    int[] all = image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth());
    return like == null || Arrays.equals(all, like) ? all : null;
  }

  private static byte[] part(int marker, String body) {
    byte[] bytes = body.getBytes(StandardCharsets.ISO_8859_1);
    int length = bytes.length + 2;
    return join(new byte[] {(byte) 0xff, (byte) marker, (byte) (length >> 8), (byte) length}, bytes);
  }

  // Exif with a place, and after it how it's turned.
  private static byte[] turned(boolean little, int upright) {
    ByteBuffer tiff = ByteBuffer.allocate(80);
    tiff.order(little ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
    tiff.put((little ? "II" : "MM").getBytes(StandardCharsets.ISO_8859_1));
    tiff.putShort((short) 42).putInt(8).putShort((short) 2);
    tiff.putShort((short) 0x10e).putShort((short) 2).putInt(PLACE.length()).putInt(40);
    tiff.putShort((short) 0x112).putShort((short) 3).putInt(1).putShort((short) upright);
    tiff.position(40);
    tiff.put(PLACE.getBytes(StandardCharsets.ISO_8859_1));
    return part(0xe1, "Exif\0\0" + new String(tiff.array(), StandardCharsets.ISO_8859_1));
  }

  // Right after its start.
  private static byte[] with(byte[] photo, byte[] part) {
    byte[] start = Arrays.copyOf(photo, 2);
    return join(join(start, part), Arrays.copyOfRange(photo, 2, photo.length));
  }

  private static byte[] join(byte[] a, byte[] b) {
    byte[] all = Arrays.copyOf(a, a.length + b.length);
    System.arraycopy(b, 0, all, a.length, b.length);
    return all;
  }

  private static boolean has(byte[] bytes, String text) {
    return new String(bytes, StandardCharsets.ISO_8859_1).contains(text);
  }

  private static void check(String name, boolean ok) {
    System.out.println((ok ? "ok   " : "FAIL ") + name);
    if (!ok) failed = 1;
  }
}

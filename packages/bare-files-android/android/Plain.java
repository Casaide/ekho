package bare.files.android;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

// A JPEG with the picture alone: what's needed to draw it and which way up it
// goes. Everything else a camera adds is left behind, wherever it puts it:
// where and when it was taken, on what, a small copy, a video after its end.
// The parts to keep are listed, not those to leave, so one nobody thought of
// never goes. Throws for one that isn't whole, or isn't a JPEG.
class Plain {
  private static final int SOI = 0xd8, EOI = 0xd9, SOS = 0xda;

  static void copy(InputStream from, OutputStream to) throws IOException {
    InputStream in = new BufferedInputStream(from, 1 << 16);
    OutputStream out = new BufferedOutputStream(to, 1 << 16);
    if (in.read() != 0xff || in.read() != SOI) throw new IOException("Not a JPEG");
    out.write(0xff);
    out.write(SOI);

    boolean told = false;
    int marker = marker(in);
    while (marker != EOI) {
      // Those that stand alone.
      if (marker == 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        marker = marker(in);
        continue;
      }
      int length = (next(in) << 8) | next(in);
      if (length < 2) throw new IOException("Not a JPEG");
      byte[] body = new byte[length - 2];
      for (int i = 0; i < body.length; i++) body[i] = (byte) next(in);
      if (draws(marker, body)) {
        out.write(0xff);
        out.write(marker);
        out.write(length >> 8);
        out.write(length & 0xff);
        out.write(body);
      } else if (!told && marker == 0xe1 && starts(body, "Exif\0\0")) {
        // The first is the one read.
        told = true;
        int upright = upright(body);
        if (upright > 1 && upright <= 8) out.write(turned(upright));
      }
      marker = marker == SOS ? pixels(in, out) : marker(in);
    }
    out.write(0xff);
    out.write(EOI);
    out.flush();
  }

  // Whether the picture can't be drawn right without it.
  private static boolean draws(int marker, byte[] body) {
    // Tables, frames and scans.
    if (marker == SOS || (marker >= 0xc0 && marker <= 0xcf) || (marker >= 0xdb && marker <= 0xdf)) {
      return true;
    }
    // How its colours are written, and which they are.
    if (marker == 0xee) return starts(body, "Adobe");
    return marker == 0xe2 && starts(body, "ICC_PROFILE\0");
  }

  private static boolean starts(byte[] body, String with) {
    if (body.length < with.length()) return false;
    for (int i = 0; i < with.length(); i++) if (body[i] != with.charAt(i)) return false;
    return true;
  }

  // Copies a scan's pixels, and gives the marker after them.
  private static int pixels(InputStream in, OutputStream out) throws IOException {
    while (true) {
      int b = next(in);
      if (b != 0xff) {
        out.write(b);
        continue;
      }
      do b = next(in);
      while (b == 0xff);
      // Part of the pixels, or a place to pick up from after a fault.
      if (b != 0 && (b < 0xd0 || b > 0xd7)) return b;
      out.write(0xff);
      out.write(b);
    }
  }

  // The next marker, past anything before it, as whatever draws one does.
  private static int marker(InputStream in) throws IOException {
    int b;
    do {
      while (next(in) != 0xff);
      do b = next(in);
      while (b == 0xff);
    } while (b == 0);
    return b;
  }

  private static int next(InputStream in) throws IOException {
    int b = in.read();
    if (b < 0) throw new EOFException("Cut short");
    return b;
  }

  // How Exif says it's turned, 1 to 8; 1, as it is, when it doesn't.
  private static int upright(byte[] exif) {
    // Its own numbers count from after its name.
    ByteBuffer tiff = ByteBuffer.wrap(exif, 6, exif.length - 6).slice();
    try {
      tiff.order(tiff.get(0) == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
      int at = tiff.getInt(4);
      int entries = tiff.getShort(at) & 0xffff;
      for (int i = 0; i < entries; i++) {
        int entry = at + 2 + i * 12;
        if (tiff.getShort(entry) == 0x112) return tiff.getShort(entry + 8);
      }
    } catch (IndexOutOfBoundsException e) {
      // Damaged: not worth not sending it for.
    }
    return 1;
  }

  // Exif that says only which way up it goes.
  private static byte[] turned(int upright) {
    return new byte[] {
      (byte) 0xff, (byte) 0xe1, 0, 34, 'E', 'x', 'i', 'f', 0, 0, 'M', 'M', 0, 42, 0, 0, 0, 8,
      0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) upright, 0, 0, 0, 0, 0, 0
    };
  }
}

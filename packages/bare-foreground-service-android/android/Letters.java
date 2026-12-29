package bare.foreground.service.android;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.Base64;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

// Bitchat's private messages over Nostr, for reading only: sealed its own way,
// from before it spoke NIP-44, and the words inside one of its packets. As
// anypath's lib/bitchat/letters.ts. Checked against the examples Bitchat
// publishes (test/check.sh).
final class Letters {
  private static final String LOCKED = "v2:";
  private static final String PREFIX = "bitchat1:";
  private static final byte[] INFO = "nip44-v2".getBytes(StandardCharsets.US_ASCII);
  private static final int NONCE = 24;
  private static final int TAG = 16;
  // Far above any message of its own: groups' are longer, and not for us.
  private static final int LONGEST = 65536;

  // What one says: its sender's id for it, and the words, null for word that
  // one of ours arrived.
  final String id;
  final String text;

  private Letters(String id, String text) {
    this.id = id;
    this.text = text;
  }

  static boolean locked(String content) {
    return content.startsWith(LOCKED);
  }

  static boolean isLetter(String content) {
    return content.startsWith(PREFIX);
  }

  // What's locked to `secret` by `pub`, or null.
  static String unlock(String content, byte[] secret, byte[] pub) throws GeneralSecurityException {
    if (content.length() > LONGEST) return null;
    byte[] data;
    try {
      data = Base64.getUrlDecoder().decode(content.substring(LOCKED.length()));
    } catch (IllegalArgumentException e) {
      return null;
    }
    if (data.length <= NONCE + TAG) return null;
    byte[] x = Nip44.sharedX(secret, pub);
    if (x == null) return null;
    // Which of two points it is depends on halves of keys nobody sends.
    for (byte sign = 2; sign <= 3; sign++) {
      byte[] shared = new byte[33];
      shared[0] = sign;
      System.arraycopy(x, 0, shared, 1, 32);
      byte[] text = open(derive(shared), data);
      if (text != null) return new String(text, StandardCharsets.UTF_8);
    }
    return null;
  }

  // HKDF (RFC 5869) with SHA-256 and no salt, one block.
  private static byte[] derive(byte[] shared) throws GeneralSecurityException {
    byte[] prk = hmac(new byte[32], shared);
    byte[] info = Arrays.copyOf(INFO, INFO.length + 1);
    info[INFO.length] = 1;
    return hmac(prk, info);
  }

  private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(key, "HmacSHA256"));
    return mac.doFinal(data);
  }

  // XChaCha20-Poly1305: ChaCha20-Poly1305 under a key made from the first 16
  // bytes of the nonce.
  private static byte[] open(byte[] key, byte[] data) throws GeneralSecurityException {
    byte[] nonce = new byte[12];
    System.arraycopy(data, 16, nonce, 4, 8);
    Cipher cipher = Cipher.getInstance("ChaCha20-Poly1305");
    SecretKeySpec once = new SecretKeySpec(Nip44.hchacha20(key, data), "ChaCha20");
    cipher.init(Cipher.DECRYPT_MODE, once, new IvParameterSpec(nonce));
    try {
      return cipher.doFinal(data, NONCE, data.length - NONCE);
    } catch (AEADBadTagException e) {
      return null;
    }
  }

  // Null for what isn't a message or word that one arrived.
  static Letters read(String content) {
    byte[] p;
    try {
      p = Base64.getUrlDecoder().decode(content.substring(PREFIX.length()));
    } catch (IllegalArgumentException e) {
      return null;
    }
    // Version, type, hops, date (8), flags, length (2, or 4 from version 2),
    // sender (8), who to (8) if flagged; packed, its true length first.
    if (p.length < 14 || (p[0] != 1 && p[0] != 2) || p[1] != 0x11) return null;
    int flags = p[11];
    int at = p[0] == 1 ? 14 : 16;
    if (p.length < at) return null;
    long size = 0;
    for (int i = 12; i < at; i++) size = size << 8 | (p[i] & 0xff);
    at += 8 + ((flags & 0x01) != 0 ? 8 : 0);
    if (p[0] == 2 && (flags & 0x08) != 0) return null;
    if (size < 1 || at + size > p.length) return null;
    byte[] said = Arrays.copyOfRange(p, at, at + (int) size);
    if ((flags & 0x04) != 0) said = inflate(said, p[0] == 1 ? 2 : 4);
    return said == null || said.length == 0 ? null : say(said);
  }

  private static byte[] inflate(byte[] packed, int width) {
    if (packed.length <= width) return null;
    long size = 0;
    for (int i = 0; i < width; i++) size = size << 8 | (packed[i] & 0xff);
    if (size < 1 || size > LONGEST) return null;
    byte[] out = new byte[(int) size];
    Inflater inflater = new Inflater(true);
    try {
      inflater.setInput(packed, width, packed.length - width);
      int length = 0;
      while (length < out.length) {
        int more = inflater.inflate(out, length, out.length - length);
        if (more == 0) return null;
        length += more;
      }
      return out;
    } catch (DataFormatException e) {
      return null;
    } finally {
      inflater.end();
    }
  }

  private static Letters say(byte[] p) {
    int at = 0;
    int end = p.length;
    int type = p[at++];
    if (type == 0x02 || type == 0x03) return new Letters(string(p, at, end), null);
    if (type != 0x01) return null;

    String id = null;
    String text = null;
    while (end - at >= 2) {
      int field = p[at++];
      int length = p[at++] & 0xff;
      if (field == 0x02 && at < end) length = length << 8 | (p[at++] & 0xff);
      if (field < 0 || field > 2 || end - at < length) return null;
      String value = string(p, at, at + length);
      if (field == 0x00) id = value;
      else text = value;
      at += length;
    }
    return id == null || text == null ? null : new Letters(id, text);
  }

  private static String string(byte[] bytes, int from, int to) {
    return new String(bytes, from, to - from, StandardCharsets.UTF_8);
  }
}

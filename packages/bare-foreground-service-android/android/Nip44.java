package bare.foreground.service.android;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

// NIP-44 version 2, decryption only: what a gift wrap and its seal are
// sealed with. Android has no secp256k1, so the curve is here too, just what
// the shared secret needs. Checked against the NIP's own test vectors and
// against wraps nostr-tools makes (test/check.sh).
final class Nip44 {
  private static final BigInteger P =
      new BigInteger("fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f", 16);
  private static final BigInteger N =
      new BigInteger("fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141", 16);
  private static final BigInteger SEVEN = BigInteger.valueOf(7);
  private static final byte[] SALT = "nip44-v2".getBytes(StandardCharsets.US_ASCII);

  private Nip44() {}

  // The key two people share: HKDF-extract of the x of their ECDH point.
  // Null for a secret out of range or a public key not on the curve.
  static byte[] conversationKey(byte[] secret, byte[] pub) throws GeneralSecurityException {
    BigInteger d = new BigInteger(1, secret);
    if (d.signum() == 0 || d.compareTo(N) >= 0) return null;
    byte[] x = sharedX(secret, pub);
    return x == null ? null : hmac(SALT, x);
  }

  // The x of secret·pub, 32 bytes, or null if pub isn't on the curve.
  static byte[] sharedX(byte[] secret, byte[] pub) {
    BigInteger[] point = lift(new BigInteger(1, pub));
    if (point == null) return null;
    BigInteger x = multiply(point, new BigInteger(1, secret));
    return x == null ? null : fixed(x);
  }

  // Whether it could be a version 2 payload, by its length and first letter.
  static boolean plausible(String payload) {
    int length = payload.length();
    return length >= 132 && length <= 87472 && payload.charAt(0) == 'A';
  }

  // The plaintext, or null if it isn't a version 2 payload under this key.
  static String decrypt(String payload, byte[] conversationKey) throws GeneralSecurityException {
    int length = payload.length();
    if (length < 132 || length > 87472 || payload.charAt(0) == '#') return null;
    byte[] data;
    try {
      data = Base64.getDecoder().decode(payload);
    } catch (IllegalArgumentException e) {
      return null;
    }
    if (data.length < 99 || data.length > 65603 || data[0] != 2) return null;
    byte[] nonce = Arrays.copyOfRange(data, 1, 33);
    byte[] ciphertext = Arrays.copyOfRange(data, 33, data.length - 32);
    byte[] mac = Arrays.copyOfRange(data, data.length - 32, data.length);

    byte[] keys = expand(conversationKey, nonce, 76);
    byte[] chachaKey = Arrays.copyOfRange(keys, 0, 32);
    byte[] chachaNonce = Arrays.copyOfRange(keys, 32, 44);
    byte[] hmacKey = Arrays.copyOfRange(keys, 44, 76);

    byte[] signed = new byte[nonce.length + ciphertext.length];
    System.arraycopy(nonce, 0, signed, 0, nonce.length);
    System.arraycopy(ciphertext, 0, signed, nonce.length, ciphertext.length);
    if (!MessageDigest.isEqual(hmac(hmacKey, signed), mac)) return null;

    byte[] padded = chacha20(chachaKey, chachaNonce, ciphertext);
    if (padded.length < 2) return null;
    int size = ((padded[0] & 0xff) << 8) | (padded[1] & 0xff);
    if (size < 1 || padded.length != 2 + paddedLength(size)) return null;
    return new String(padded, 2, size, StandardCharsets.UTF_8);
  }

  static int paddedLength(int size) {
    if (size <= 32) return 32;
    int next = Integer.highestOneBit(size - 1) << 1;
    int chunk = next <= 256 ? 32 : next / 8;
    return chunk * ((size - 1) / chunk + 1);
  }

  // The point with this x and an even y (BIP-340), or null if there's none.
  private static BigInteger[] lift(BigInteger x) {
    if (x.compareTo(P) >= 0) return null;
    BigInteger c = x.modPow(BigInteger.valueOf(3), P).add(SEVEN).mod(P);
    BigInteger y = c.modPow(P.add(BigInteger.ONE).shiftRight(2), P);
    if (!y.multiply(y).mod(P).equals(c)) return null;
    if (y.testBit(0)) y = P.subtract(y);
    return new BigInteger[] {x, y};
  }

  // x of d·point, by a Montgomery ladder in Jacobian coordinates: the same
  // steps for every bit of the secret. Null at infinity.
  private static BigInteger multiply(BigInteger[] point, BigInteger d) {
    BigInteger[] r0 = {BigInteger.ONE, BigInteger.ONE, BigInteger.ZERO};
    BigInteger[] r1 = {point[0], point[1], BigInteger.ONE};
    for (int i = 255; i >= 0; i--) {
      if (d.testBit(i)) {
        r0 = add(r0, r1);
        r1 = twice(r1);
      } else {
        r1 = add(r0, r1);
        r0 = twice(r0);
      }
    }
    if (r0[2].signum() == 0) return null;
    BigInteger z = r0[2].modInverse(P);
    return r0[0].multiply(z.multiply(z)).mod(P);
  }

  private static BigInteger[] twice(BigInteger[] a) {
    if (a[2].signum() == 0 || a[1].signum() == 0) return new BigInteger[] {BigInteger.ONE, BigInteger.ONE, BigInteger.ZERO};
    BigInteger ysq = a[1].multiply(a[1]).mod(P);
    BigInteger s = a[0].multiply(ysq).shiftLeft(2).mod(P);
    BigInteger m = a[0].multiply(a[0]).multiply(BigInteger.valueOf(3)).mod(P);
    BigInteger x = m.multiply(m).subtract(s.shiftLeft(1)).mod(P);
    BigInteger y = m.multiply(s.subtract(x)).subtract(ysq.multiply(ysq).shiftLeft(3)).mod(P);
    BigInteger z = a[1].multiply(a[2]).shiftLeft(1).mod(P);
    return new BigInteger[] {x, y, z};
  }

  private static BigInteger[] add(BigInteger[] a, BigInteger[] b) {
    if (a[2].signum() == 0) return b;
    if (b[2].signum() == 0) return a;
    BigInteger z1 = a[2].multiply(a[2]).mod(P);
    BigInteger z2 = b[2].multiply(b[2]).mod(P);
    BigInteger u1 = a[0].multiply(z2).mod(P);
    BigInteger u2 = b[0].multiply(z1).mod(P);
    BigInteger s1 = a[1].multiply(z2).multiply(b[2]).mod(P);
    BigInteger s2 = b[1].multiply(z1).multiply(a[2]).mod(P);
    if (u1.equals(u2)) {
      if (s1.equals(s2)) return twice(a);
      return new BigInteger[] {BigInteger.ONE, BigInteger.ONE, BigInteger.ZERO};
    }
    BigInteger h = u2.subtract(u1).mod(P);
    BigInteger r = s2.subtract(s1).mod(P);
    BigInteger h2 = h.multiply(h).mod(P);
    BigInteger h3 = h2.multiply(h).mod(P);
    BigInteger u1h2 = u1.multiply(h2).mod(P);
    BigInteger x = r.multiply(r).subtract(h3).subtract(u1h2.shiftLeft(1)).mod(P);
    BigInteger y = r.multiply(u1h2.subtract(x)).subtract(s1.multiply(h3)).mod(P);
    BigInteger z = h.multiply(a[2]).multiply(b[2]).mod(P);
    return new BigInteger[] {x, y, z};
  }

  private static byte[] fixed(BigInteger x) {
    byte[] raw = x.toByteArray();
    byte[] out = new byte[32];
    int from = Math.max(0, raw.length - 32);
    System.arraycopy(raw, from, out, 32 - (raw.length - from), raw.length - from);
    return out;
  }

  private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(key, "HmacSHA256"));
    return mac.doFinal(data);
  }

  // HKDF-expand (RFC 5869) with SHA-256.
  private static byte[] expand(byte[] prk, byte[] info, int length)
      throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(prk, "HmacSHA256"));
    byte[] out = new byte[length];
    byte[] block = new byte[0];
    for (int at = 0, i = 1; at < length; i++) {
      mac.update(block);
      mac.update(info);
      mac.update((byte) i);
      block = mac.doFinal();
      int take = Math.min(block.length, length - at);
      System.arraycopy(block, 0, out, at, take);
      at += take;
    }
    return out;
  }

  // ChaCha20 (RFC 8439) from block counter 0.
  static byte[] chacha20(byte[] key, byte[] nonce, byte[] input) {
    int[] state = new int[16];
    state[0] = 0x61707865;
    state[1] = 0x3320646e;
    state[2] = 0x79622d32;
    state[3] = 0x6b206574;
    for (int i = 0; i < 8; i++) state[4 + i] = word(key, i * 4);
    state[12] = 0;
    for (int i = 0; i < 3; i++) state[13 + i] = word(nonce, i * 4);
    byte[] out = new byte[input.length];
    int[] x = new int[16];
    for (int at = 0; at < input.length; at += 64) {
      System.arraycopy(state, 0, x, 0, 16);
      for (int round = 0; round < 10; round++) rounds(x);
      for (int i = 0; i < 16 && at + i * 4 < input.length; i++) {
        int k = x[i] + state[i];
        for (int b = 0; b < 4 && at + i * 4 + b < input.length; b++) {
          int j = at + i * 4 + b;
          out[j] = (byte) (input[j] ^ (k >>> (8 * b)));
        }
      }
      state[12]++;
    }
    return out;
  }

  // The key XChaCha20 makes of one and the first 16 bytes of its nonce:
  // ChaCha20's rounds with nothing added after.
  static byte[] hchacha20(byte[] key, byte[] nonce) {
    int[] x = new int[16];
    x[0] = 0x61707865;
    x[1] = 0x3320646e;
    x[2] = 0x79622d32;
    x[3] = 0x6b206574;
    for (int i = 0; i < 8; i++) x[4 + i] = word(key, i * 4);
    for (int i = 0; i < 4; i++) x[12 + i] = word(nonce, i * 4);
    for (int round = 0; round < 10; round++) rounds(x);
    byte[] out = new byte[32];
    for (int i = 0; i < 8; i++) {
      int k = x[i < 4 ? i : i + 8];
      for (int b = 0; b < 4; b++) out[i * 4 + b] = (byte) (k >>> (8 * b));
    }
    return out;
  }

  private static void rounds(int[] x) {
    quarter(x, 0, 4, 8, 12);
    quarter(x, 1, 5, 9, 13);
    quarter(x, 2, 6, 10, 14);
    quarter(x, 3, 7, 11, 15);
    quarter(x, 0, 5, 10, 15);
    quarter(x, 1, 6, 11, 12);
    quarter(x, 2, 7, 8, 13);
    quarter(x, 3, 4, 9, 14);
  }

  private static void quarter(int[] x, int a, int b, int c, int d) {
    x[a] += x[b];
    x[d] = Integer.rotateLeft(x[d] ^ x[a], 16);
    x[c] += x[d];
    x[b] = Integer.rotateLeft(x[b] ^ x[c], 12);
    x[a] += x[b];
    x[d] = Integer.rotateLeft(x[d] ^ x[a], 8);
    x[c] += x[d];
    x[b] = Integer.rotateLeft(x[b] ^ x[c], 7);
  }

  private static int word(byte[] b, int at) {
    return (b[at] & 0xff)
        | (b[at + 1] & 0xff) << 8
        | (b[at + 2] & 0xff) << 16
        | (b[at + 3] & 0xff) << 24;
  }

  static byte[] hex(String text) {
    if (text.length() % 2 != 0) throw new IllegalArgumentException("odd hex");
    byte[] out = new byte[text.length() / 2];
    for (int i = 0; i < out.length; i++) {
      out[i] = (byte) Integer.parseInt(text.substring(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
}

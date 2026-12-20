package bare.unifiedpush.android;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

// Web Push decryption (RFC 8291), in plain Java so it can be checked off a
// phone too.
public class WebPush {
  // RFC 8291 for one record: null if it isn't for this key and secret.
  // `provider` holds the private key: the Keystore on a phone.
  static byte[] open(
      PrivateKey privateKey, ECPublicKey uaPublic, byte[] auth, byte[] body, String provider)
      throws Exception {
    if (body.length < 16 + 4 + 1 + 65 + 16 + 1 || (body[20] & 0xff) != 65) return null;
    byte[] salt = Arrays.copyOfRange(body, 0, 16);
    byte[] asPublic = Arrays.copyOfRange(body, 21, 86);
    byte[] sealed = Arrays.copyOfRange(body, 86, body.length);

    KeyAgreement agreement =
        provider == null
            ? KeyAgreement.getInstance("ECDH")
            : KeyAgreement.getInstance("ECDH", provider);
    agreement.init(privateKey);
    agreement.doPhase(publicKey(asPublic, uaPublic.getParams()), true);
    byte[] shared = agreement.generateSecret();

    byte[] uaPoint = point(uaPublic);
    byte[] keyInfo = concat(ascii("WebPush: info\0"), uaPoint, asPublic);
    byte[] ikm = hkdf(auth, shared, keyInfo, 32);
    byte[] cek = hkdf(salt, ikm, ascii("Content-Encoding: aes128gcm\0"), 16);
    byte[] nonce = hkdf(salt, ikm, ascii("Content-Encoding: nonce\0"), 12);

    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(
        Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
    byte[] record = cipher.doFinal(sealed);
    int end = record.length - 1;
    while (end >= 0 && record[end] == 0) end--;
    if (end < 0 || record[end] != 2) return null;
    return Arrays.copyOfRange(record, 0, end);
  }

  private static byte[] ascii(String text) {
    return text.getBytes(StandardCharsets.US_ASCII);
  }

  static byte[] hkdf(byte[] salt, byte[] ikm, byte[] info, int length) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(salt, "HmacSHA256"));
    byte[] prk = mac.doFinal(ikm);
    mac.init(new SecretKeySpec(prk, "HmacSHA256"));
    mac.update(info);
    mac.update((byte) 1);
    return Arrays.copyOf(mac.doFinal(), length);
  }

  static PublicKey publicKey(byte[] point, ECParameterSpec params) throws Exception {
    BigInteger x = new BigInteger(1, Arrays.copyOfRange(point, 1, 33));
    BigInteger y = new BigInteger(1, Arrays.copyOfRange(point, 33, 65));
    return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(x, y), params));
  }

  // A P-256 public key as 65 bytes, uncompressed.
  static byte[] point(PublicKey key) {
    ECPoint w = ((ECPublicKey) key).getW();
    return concat(new byte[] {4}, fixed(w.getAffineX()), fixed(w.getAffineY()));
  }

  private static byte[] fixed(BigInteger n) {
    byte[] bytes = n.toByteArray();
    byte[] out = new byte[32];
    int copy = Math.min(32, bytes.length);
    System.arraycopy(bytes, bytes.length - copy, out, 32 - copy, copy);
    return out;
  }

  static byte[] concat(byte[]... parts) {
    int length = 0;
    for (byte[] p : parts) length += p.length;
    byte[] out = new byte[length];
    int at = 0;
    for (byte[] p : parts) {
      System.arraycopy(p, 0, out, at, p.length);
      at += p.length;
    }
    return out;
  }

}

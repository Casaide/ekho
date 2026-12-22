package bare.unifiedpush.android;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// This phone's Web Push key (P-256) and auth secret, made once.
//
// Best kept in the Android Keystore for key agreement, but many phones'
// Keystore hardware refuses that purpose (emulators accept it, so only a real
// phone shows it). So each way is tried, and proven with a key agreement
// before it's used, falling back in turn:
//   keystore  the key in the Keystore, used there;
//   wrapped   a key made in software, kept encrypted under a Keystore AES key;
//   plain     a key made in software, kept in the app's own storage.
// Which one is saved as `key`, so it stays the same until it's forgotten.
final class Keys {
  private static final String STORE = "AndroidKeyStore";

  // The always-on device's, and the one every other sender shares (Senders):
  // apart, so forgetting one leaves the other.
  static final Keys KEEPER = new Keys("bare.unifiedpush.webpush", "bare.unifiedpush.wrap");
  static final Keys SENDERS = new Keys("bare.unifiedpush.senders", "bare.unifiedpush.senders.wrap");

  // Their names in the Keystore.
  private final String KEY;
  private final String WRAP;

  // The public key once looked up: settings ask for it often, and the
  // Keystore is a call to another process each time.
  private volatile PublicKey cached = null;

  private Keys(String key, String wrap) {
    KEY = key;
    WRAP = wrap;
  }

  // Made now if there's none, or if a part of the one saved is gone (the
  // Keystore was reset, or a save was cut short): the next registration
  // hands the new one over. A Keystore that only fails for now throws, and
  // the key is kept: a new one would leave the push app's endpoint sealing
  // to the old key until ekho next runs. One caller at a time, so the JS
  // thread and a receiver can't both make one.
  synchronized PublicKey publicKey(SharedPreferences prefs) throws Exception {
    PublicKey known = cached;
    if (known != null && prefs.getString("key", null) != null) return known;
    cached = null;
    String kind = prefs.getString("key", null);
    if (kind != null && gone(prefs, kind)) kind = null;
    if (kind == null) kind = make(prefs);
    PublicKey key =
        kind.equals("keystore")
            ? store().getCertificate(KEY).getPublicKey()
            : KeyFactory.getInstance("EC")
                .generatePublic(
                    new X509EncodedKeySpec(PushBridge.unb64(prefs.getString("public", ""))));
    cached = key;
    return key;
  }

  // Whether a part of the saved key is missing for good: its secret, its
  // public half, or its Keystore entry. Throws if the Keystore can't be asked.
  private boolean gone(SharedPreferences prefs, String kind) throws Exception {
    if (prefs.getString("auth", null) == null) return true;
    if (kind.equals("keystore")) return !store().containsAlias(KEY);
    if (prefs.getString("public", null) == null) return true;
    if (prefs.getString("private", null) == null) return true;
    return kind.equals("wrapped") && !store().containsAlias(WRAP);
  }

  // The plaintext of a Web Push message to this key, or an exception.
  byte[] open(SharedPreferences prefs, byte[] body) throws Exception {
    String kind = prefs.getString("key", null);
    if (kind == null) throw new IllegalStateException("no key yet");
    byte[] auth = PushBridge.unb64(prefs.getString("auth", ""));
    ECPublicKey uaPublic = (ECPublicKey) publicKey(prefs);
    if (kind.equals("keystore")) {
      PrivateKey privateKey = (PrivateKey) store().getKey(KEY, null);
      return WebPush.open(privateKey, uaPublic, auth, body, STORE);
    }
    return WebPush.open(softwarePrivate(prefs, kind), uaPublic, auth, body, null);
  }

  // Gone with the registration: the next one gets a new key.
  synchronized void forget() {
    cached = null;
    try {
      store().deleteEntry(KEY);
    } catch (Throwable e) {
      // Nothing there, or no Keystore: nothing to forget.
    }
  }

  private String make(SharedPreferences prefs) throws Exception {
    forget();
    String kind;
    String publicKey = null;
    String privateKey = null;
    // `force`: only the boot test sets it, to run a fallback on an emulator
    // whose Keystore would take the first way.
    String force = prefs.getString("force", "");
    if (force.isEmpty() && keystore()) {
      kind = "keystore";
    } else {
      KeyPair pair = software();
      publicKey = PushBridge.b64(pair.getPublic().getEncoded());
      byte[] encoded = pair.getPrivate().getEncoded();
      byte[] wrapped = force.equals("plain") ? null : wrap(encoded);
      kind = wrapped == null ? "plain" : "wrapped";
      privateKey = PushBridge.b64(wrapped == null ? encoded : wrapped);
    }
    byte[] auth = new byte[16];
    new SecureRandom().nextBytes(auth);
    // Committed before it's used: a key half saved would decrypt nothing.
    boolean saved =
        prefs
            .edit()
            .putString("key", kind)
            .putString("public", publicKey)
            .putString("private", privateKey)
            .putString("auth", PushBridge.b64(auth))
            .commit();
    if (!saved) throw new IllegalStateException("push: the key couldn't be saved");
    return kind;
  }

  // A Keystore key, kept only if a key agreement with it works here.
  private boolean keystore() {
    try {
      KeyPairGenerator generator =
          KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE);
      generator.initialize(
          new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_AGREE_KEY)
              .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
              .build());
      KeyPair pair = generator.generateKeyPair();
      KeyAgreement agreement = KeyAgreement.getInstance("ECDH", STORE);
      agreement.init(pair.getPrivate());
      agreement.doPhase(software().getPublic(), true);
      agreement.generateSecret();
      return true;
    } catch (Throwable e) {
      forget();
      return false;
    }
  }

  private static KeyPair software() throws Exception {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
    generator.initialize(new ECGenParameterSpec("secp256r1"));
    return generator.generateKeyPair();
  }

  private PrivateKey softwarePrivate(SharedPreferences prefs, String kind) throws Exception {
    byte[] saved = PushBridge.unb64(prefs.getString("private", ""));
    byte[] encoded = kind.equals("wrapped") ? unwrap(saved) : saved;
    return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(encoded));
  }

  // Encrypted under a Keystore AES key (IV first), or null if the Keystore
  // can't do even that.
  private byte[] wrap(byte[] plain) {
    try {
      KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
      generator.init(
          new KeyGenParameterSpec.Builder(
                  WRAP, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
              .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
              .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
              .setKeySize(256)
              .build());
      SecretKey key = generator.generateKey();
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, key);
      byte[] iv = cipher.getIV();
      byte[] sealed = cipher.doFinal(plain);
      byte[] out = WebPush.concat(new byte[] {(byte) iv.length}, iv, sealed);
      // Proven to open again before it's relied on.
      return Arrays.equals(unwrap(out), plain) ? out : null;
    } catch (Throwable e) {
      return null;
    }
  }

  private byte[] unwrap(byte[] wrapped) throws Exception {
    int length = wrapped[0] & 0xff;
    byte[] iv = Arrays.copyOfRange(wrapped, 1, 1 + length);
    SecretKey key = (SecretKey) store().getKey(WRAP, null);
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
    return cipher.doFinal(wrapped, 1 + length, wrapped.length - 1 - length);
  }

  private static KeyStore store() throws Exception {
    KeyStore store = KeyStore.getInstance(STORE);
    store.load(null);
    return store;
  }
}

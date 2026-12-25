package bare.secret.lock.android;

import android.app.Activity;
import android.app.Application;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.ContextWrapper;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.view.View;
import android.view.WindowManager;
import java.security.Key;
import java.security.KeyStore;
import java.security.UnrecoverableKeyException;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;

// Seals a few bytes under a key kept by the phone's own hardware, which it
// uses only once the fingerprint, face or screen lock was given, each time.
public class LockBridge {
  static native void nativeOnDone(int id, byte[] data, String problem);

  // Said in place of bytes, for the addon to tell apart.
  private static final String CANCELLED = "cancelled";
  private static final String GONE = "gone";
  // Before what Android says to the user about it.
  private static final String SAID = "said:";

  private static final String STORE = "AndroidKeyStore";
  private static final int IV = 12;
  private static final int EITHER =
      Authenticators.BIOMETRIC_STRONG | Authenticators.DEVICE_CREDENTIAL;

  private static final Handler main = new Handler(Looper.getMainLooper());
  private static Application app;
  private static CancellationSignal asking = null;
  // What we last put on the clipboard, by its label.
  private static String copied = null;

  public static void init(Application a) {
    app = a;
  }

  // Whether the phone has a screen lock: without one there's nothing to ask.
  public static boolean ready() {
    return app.getSystemService(KeyguardManager.class).isDeviceSecure();
  }

  // Whether that key is still there and good. One that fails some other way is
  // taken to be: asking for it says what's wrong.
  public static boolean has(String name) {
    try {
      return opening(name, new byte[IV]) != null;
    } catch (KeyPermanentlyInvalidatedException e) {
      return false;
    } catch (Throwable e) {
      return true;
    }
  }

  // `data` sealed under a new key named `name`, or opened with it.
  public static void run(int id, boolean seal, String name, byte[] data, String title) {
    main.post(
        () -> {
          try {
            Cipher cipher = seal ? sealing(name) : opening(name, data);
            if (cipher == null) finish(id, null, GONE);
            else ask(id, seal, cipher, data, title);
          } catch (KeyPermanentlyInvalidatedException e) {
            finish(id, null, GONE);
          } catch (Throwable e) {
            finish(id, null, e.toString());
          }
        });
  }

  public static void forget(String name) throws Exception {
    KeyStore store = KeyStore.getInstance(STORE);
    store.load(null);
    store.deleteEntry(name);
  }

  private static Cipher sealing(String name) throws Exception {
    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
    generator.init(
        new KeyGenParameterSpec.Builder(
                name, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(
                0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL)
            .build());
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey());
    return cipher;
  }

  // Null if the key isn't there any more.
  private static Cipher opening(String name, byte[] data) throws Exception {
    KeyStore store = KeyStore.getInstance(STORE);
    store.load(null);
    Key key;
    try {
      key = store.getKey(name, null);
    } catch (UnrecoverableKeyException e) {
      // Taken away with the screen lock, Android says so with no cause. Any other
      // trouble it had has one, and may pass: the key is still there.
      if (e.getCause() != null) throw e;
      return null;
    }
    if (key == null) return null;
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, data, 0, IV));
    return cipher;
  }

  private static void ask(int id, boolean seal, Cipher cipher, byte[] data, String title) {
    if (asking != null) asking.cancel();
    CancellationSignal signal = new CancellationSignal();
    asking = signal;
    new BiometricPrompt.Builder(app)
        .setTitle(title)
        .setAllowedAuthenticators(EITHER)
        .setConfirmationRequired(false)
        .build()
        .authenticate(
            new BiometricPrompt.CryptoObject(cipher),
            signal,
            main::post,
            new BiometricPrompt.AuthenticationCallback() {
              @Override
              public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                if (asking == signal) asking = null;
                try {
                  Cipher ready = result.getCryptoObject().getCipher();
                  finish(id, seal ? sealed(ready, data) : opened(ready, data), null);
                } catch (Throwable e) {
                  finish(id, null, e.toString());
                }
              }

              // Every way it ends without them: a failed finger only asks again.
              @Override
              public void onAuthenticationError(int code, CharSequence words) {
                if (asking == signal) asking = null;
                boolean theirs =
                    code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                        || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                        || code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT;
                finish(id, null, theirs ? CANCELLED : SAID + words);
              }
            });
  }

  private static byte[] sealed(Cipher cipher, byte[] data) throws Exception {
    try {
      byte[] body = cipher.doFinal(data);
      byte[] all = Arrays.copyOf(cipher.getIV(), IV + body.length);
      System.arraycopy(body, 0, all, IV, body.length);
      return all;
    } finally {
      Arrays.fill(data, (byte) 0);
    }
  }

  private static byte[] opened(Cipher cipher, byte[] data) throws Exception {
    return cipher.doFinal(data, IV, data.length - IV);
  }

  private static void finish(int id, byte[] data, String problem) {
    nativeOnDone(id, data, problem);
    if (data != null) Arrays.fill(data, (byte) 0);
  }

  // Onto the clipboard, not shown as it's copied, and off it after `ms`.
  public static void copy(String words, int ms) {
    String label = UUID.randomUUID().toString();
    ClipData clip = ClipData.newPlainText(label, words);
    PersistableBundle extras = new PersistableBundle();
    extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
    clip.getDescription().setExtras(extras);
    clipboard().setPrimaryClip(clip);
    copied = label;
    main.postDelayed(
        () -> {
          try {
            clear(label);
          } catch (Throwable e) {
            // Android clears it by itself after an hour.
          }
        },
        ms);
  }

  private static void clear(String label) {
    if (!label.equals(copied)) return;
    copied = null;
    // Off screen, Android doesn't say what's there: it's cleared all the same,
    // as leaving a secret there is worse than losing what was copied since.
    ClipDescription now = clipboard().getPrimaryClipDescription();
    if (now == null || label.contentEquals(String.valueOf(now.getLabel()))) {
      clipboard().clearPrimaryClip();
    }
  }

  private static ClipboardManager clipboard() {
    return app.getSystemService(ClipboardManager.class);
  }

  // Whether the window `view` is in is kept out of screenshots, recordings, the
  // list of recent apps, and what a password manager offers to save or fill.
  public static void hide(View view, boolean on) {
    main.post(
        () -> {
          Activity activity = activity(view.getContext());
          if (activity == null) return;
          if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
          else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
          activity
              .getWindow()
              .getDecorView()
              .setImportantForAutofill(
                  on
                      ? View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
                      : View.IMPORTANT_FOR_AUTOFILL_AUTO);
        });
  }

  private static Activity activity(Context context) {
    while (context instanceof ContextWrapper) {
      if (context instanceof Activity) return (Activity) context;
      context = ((ContextWrapper) context).getBaseContext();
    }
    return null;
  }
}

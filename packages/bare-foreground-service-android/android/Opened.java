package bare.foreground.service.android;

import org.json.JSONObject;

// Opening a sealed message for the push addon, which calls this by name: its
// classes are in a file of their own, and a second copy of these in it would
// clash.
public final class Opened {
  private Opened() {}

  // { who wrote it, its kind, what it says }, or null if it isn't a seal to
  // `secret` (hex).
  public static String[] seal(String secret, String seal) {
    try {
      Sealed message = Sealed.unseal(new JSONObject(seal), Nip44.hex(secret));
      if (message == null) return null;
      return new String[] {message.from, String.valueOf(message.kind), message.content};
    } catch (Throwable e) {
      return null;
    }
  }
}

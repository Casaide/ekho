package bare.foreground.service.android;

import org.json.JSONArray;
import org.json.JSONObject;

// A direct message (NIP-17) opened: the gift wrap under a one-off key, the
// seal inside it from its sender, and the message (the rumor) inside that.
// Only the sender, or we, can seal to our shared key, so a seal that opens
// says who wrote, with no signature to check: a stranger can't make one in
// someone else's name.
final class Sealed {
  static final java.util.regex.Pattern HEX64 = java.util.regex.Pattern.compile("[0-9a-f]{64}");

  // What an app says to itself on another device (NIP-78).
  static final int DATA = 30078;

  final String from;
  final int kind;
  final String content;
  // When its sender wrote it, by their clock (seconds).
  final long at;
  // What app data is, by its first `d` tag; null for anything else.
  final String type;

  Sealed(String from, int kind, String content, long at) {
    this(from, kind, content, at, null);
  }

  Sealed(String from, int kind, String content, long at, String type) {
    this.from = from;
    this.kind = kind;
    this.content = content;
    this.at = at;
    this.type = type;
  }

  // What a wrap is known by: a hash of its one-off key and its sealed bytes,
  // neither of which can change without it failing to open. The bytes, not
  // their base64, which can be written more than one way.
  static String key(JSONObject wrap) throws java.security.GeneralSecurityException {
    java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
    digest.update(wrap.optString("pubkey").getBytes(java.nio.charset.StandardCharsets.UTF_8));
    digest.update((byte) 0);
    String content = wrap.optString("content");
    byte[] bytes;
    try {
      bytes = java.util.Base64.getDecoder().decode(content);
    } catch (IllegalArgumentException e) {
      bytes = content.getBytes(java.nio.charset.StandardCharsets.UTF_8);
      digest.update((byte) 1);
    }
    byte[] hash = digest.digest(bytes);
    StringBuilder out = new StringBuilder();
    for (byte b : hash) out.append(String.format("%02x", b));
    return out.toString();
  }

  private static String typeOf(JSONArray tags) {
    for (int i = 0; tags != null && i < tags.length(); i++) {
      JSONArray tag = tags.optJSONArray(i);
      if (tag != null && "d".equals(tag.opt(0))) return tag.optString(1, null);
    }
    return null;
  }

  // Null for anything that isn't a wrap sealed to `secret` as NIP-59 says.
  static Sealed open(JSONObject wrap, byte[] secret) {
    try {
      String once = wrap.getString("pubkey");
      if (!HEX64.matcher(once).matches()) return null;
      // The cheap checks first: no curve maths for what can't be a payload.
      if (!Nip44.plausible(wrap.getString("content"))) return null;
      byte[] outer = Nip44.conversationKey(secret, Nip44.hex(once));
      if (outer == null) return null;
      String text = Nip44.decrypt(wrap.getString("content"), outer);
      if (text == null) return null;

      return unseal(new JSONObject(text), secret);
    } catch (Throwable e) {
      return null;
    }
  }

  // The seal alone, as it comes when nothing had to hide who it's from. Null
  // unless it's to `secret`.
  static Sealed unseal(JSONObject seal, byte[] secret) {
    try {
      if (seal.optInt("kind") != 13) return null;
      String from = seal.getString("pubkey");
      if (!HEX64.matcher(from).matches()) return null;
      byte[] inner = Nip44.conversationKey(secret, Nip44.hex(from));
      if (inner == null) return null;
      if (!Nip44.plausible(seal.getString("content"))) return null;
      String text = Nip44.decrypt(seal.getString("content"), inner);
      if (text == null) return null;

      JSONObject rumor = new JSONObject(text);
      // The rumor says who wrote too: it must be the seal's sender.
      if (!from.equals(rumor.optString("pubkey"))) return null;
      Object kind = rumor.opt("kind");
      Object at = rumor.opt("created_at");
      if (!(kind instanceof Integer) || !(at instanceof Number)) return null;
      String type = (Integer) kind == DATA ? typeOf(rumor.optJSONArray("tags")) : null;
      return new Sealed(
          from, (Integer) kind, rumor.optString("content", ""), ((Number) at).longValue(), type);
    } catch (Throwable e) {
      return null;
    }
  }
}

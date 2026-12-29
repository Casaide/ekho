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

  // From Bitchat, what it's known by: it sends one again in a new wrap until
  // ekho says it came. Null for anything else.
  final String letter;

  Sealed(String from, int kind, String content, long at) {
    this(from, kind, content, at, null, null);
  }

  Sealed(String from, int kind, String content, long at, String type) {
    this(from, kind, content, at, type, null);
  }

  Sealed(String from, int kind, String content, long at, String type, String letter) {
    this.from = from;
    this.kind = kind;
    this.content = content;
    this.at = at;
    this.type = type;
    this.letter = letter;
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
    return text(digest.digest(bytes));
  }

  private static String text(byte[] hash) {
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
      if (Letters.locked(wrap.getString("content"))) {
        String text = Letters.unlock(wrap.getString("content"), secret, Nip44.hex(once));
        return text == null ? null : unseal(new JSONObject(text), secret, true);
      }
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
    return unseal(seal, secret, false);
  }

  // `locked`: Bitchat's own way, on both layers or neither.
  private static Sealed unseal(JSONObject seal, byte[] secret, boolean locked) {
    try {
      if (seal.optInt("kind") != 13) return null;
      String from = seal.getString("pubkey");
      if (!HEX64.matcher(from).matches()) return null;
      String text = opened(seal.getString("content"), secret, Nip44.hex(from), locked);
      if (text == null) return null;

      JSONObject rumor = new JSONObject(text);
      // The rumor says who wrote too: it must be the seal's sender.
      if (!from.equals(rumor.optString("pubkey"))) return null;
      Object kind = rumor.opt("kind");
      Object at = rumor.opt("created_at");
      if (!(kind instanceof Integer) || !(at instanceof Number)) return null;
      String type = (Integer) kind == DATA ? typeOf(rumor.optJSONArray("tags")) : null;
      String content = rumor.optString("content", "");
      long when = ((Number) at).longValue();
      if ((Integer) kind == 14 && Letters.isLetter(content)) {
        Letters letter = Letters.read(content);
        // Word that ours arrived, or that they made us a favourite.
        if (letter == null || letter.text == null) return null;
        if (letter.text.matches("(?s)\\[(UN)?FAVORITED\\].*")) return null;
        String name = from + '\0' + letter.id;
        byte[] bytes = name.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String known = text(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        return new Sealed(from, 14, letter.text, when, null, known);
      }
      return new Sealed(from, (Integer) kind, content, when, type);
    } catch (Throwable e) {
      return null;
    }
  }

  private static String opened(String content, byte[] secret, byte[] from, boolean locked)
      throws java.security.GeneralSecurityException {
    if (locked) return Letters.locked(content) ? Letters.unlock(content, secret, from) : null;
    if (!Nip44.plausible(content)) return null;
    byte[] key = Nip44.conversationKey(secret, from);
    return key == null ? null : Nip44.decrypt(content, key);
  }
}

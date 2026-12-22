package bare.foreground.service.android;

import org.json.JSONObject;

// A direct message (NIP-17) opened: the gift wrap under a one-off key, the
// seal inside it from its sender, and the message (the rumor) inside that.
// Only the sender, or we, can seal to our shared key, so a seal that opens
// says who wrote, with no signature to check: a stranger can't make one in
// someone else's name.
final class Sealed {
  static final java.util.regex.Pattern HEX64 = java.util.regex.Pattern.compile("[0-9a-f]{64}");

  final String from;
  final int kind;
  final String content;

  private Sealed(String from, int kind, String content) {
    this.from = from;
    this.kind = kind;
    this.content = content;
  }

  // Null for anything that isn't a wrap sealed to `secret` as NIP-59 says.
  static Sealed open(JSONObject wrap, byte[] secret) {
    try {
      String once = wrap.getString("pubkey");
      if (!HEX64.matcher(once).matches()) return null;
      byte[] outer = Nip44.conversationKey(secret, Nip44.hex(once));
      if (outer == null) return null;
      String text = Nip44.decrypt(wrap.getString("content"), outer);
      if (text == null) return null;

      JSONObject seal = new JSONObject(text);
      if (seal.optInt("kind") != 13) return null;
      String from = seal.getString("pubkey");
      if (!HEX64.matcher(from).matches()) return null;
      byte[] inner = Nip44.conversationKey(secret, Nip44.hex(from));
      if (inner == null) return null;
      text = Nip44.decrypt(seal.getString("content"), inner);
      if (text == null) return null;

      JSONObject rumor = new JSONObject(text);
      // The rumor says who wrote too: it must be the seal's sender.
      if (!from.equals(rumor.optString("pubkey"))) return null;
      if (!rumor.has("kind")) return null;
      return new Sealed(from, rumor.getInt("kind"), rumor.optString("content", ""));
    } catch (Throwable e) {
      return null;
    }
  }
}

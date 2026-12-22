package bare.foreground.service.android;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.json.JSONArray;
import org.json.JSONObject;

// Opening direct messages as the listener does, on a desktop JVM: NIP-44
// against its own test vectors, and gift wraps nostr-tools made (wraps.cjs).
//
//   sh test/check.sh
public class Check {
  static int failed = 0;
  static int passed = 0;

  public static void main(String[] args) throws Exception {
    JSONObject v2 = new JSONObject(read(args[0])).getJSONObject("v2");
    JSONObject valid = v2.getJSONObject("valid");
    JSONObject invalid = v2.getJSONObject("invalid");

    JSONArray keys = valid.getJSONArray("get_conversation_key");
    for (int i = 0; i < keys.length(); i++) {
      JSONObject c = keys.getJSONObject(i);
      byte[] got = Nip44.conversationKey(Nip44.hex(c.getString("sec1")), Nip44.hex(c.getString("pub2")));
      expect("conversation key " + i, got != null && hex(got).equals(c.getString("conversation_key")));
    }
    JSONArray badKeys = invalid.getJSONArray("get_conversation_key");
    for (int i = 0; i < badKeys.length(); i++) {
      JSONObject c = badKeys.getJSONObject(i);
      byte[] got;
      try {
        got = Nip44.conversationKey(Nip44.hex(c.getString("sec1")), Nip44.hex(c.getString("pub2")));
      } catch (java.security.GeneralSecurityException e) {
        got = null;
      }
      expect("no conversation key: " + c.optString("note"), got == null);
    }
    JSONArray lengths = valid.getJSONArray("calc_padded_len");
    for (int i = 0; i < lengths.length(); i++) {
      JSONArray c = lengths.getJSONArray(i);
      expect("padded " + c.getInt(0), Nip44.paddedLength(c.getInt(0)) == c.getInt(1));
    }
    JSONArray messages = valid.getJSONArray("encrypt_decrypt");
    for (int i = 0; i < messages.length(); i++) {
      JSONObject c = messages.getJSONObject(i);
      byte[] key = Nip44.conversationKey(Nip44.hex(c.getString("sec1")), Nip44.hex(getPub(c)));
      expect("conversation key for message " + i, hex(key).equals(c.getString("conversation_key")));
      String got = Nip44.decrypt(c.getString("payload"), key);
      expect("decrypt " + i, c.getString("plaintext").equals(got));
    }
    JSONArray broken = invalid.getJSONArray("decrypt");
    for (int i = 0; i < broken.length(); i++) {
      JSONObject c = broken.getJSONObject(i);
      String got = Nip44.decrypt(c.getString("payload"), Nip44.hex(c.getString("conversation_key")));
      expect("refused: " + c.optString("note"), got == null);
    }

    JSONObject wraps = new JSONObject(read(args[1]));
    byte[] secret = Nip44.hex(wraps.getString("secret"));
    JSONArray cases = wraps.getJSONArray("cases");
    for (int i = 0; i < cases.length(); i++) {
      JSONObject c = cases.getJSONObject(i);
      Sealed got = Sealed.open(c.getJSONObject("wrap"), secret);
      JSONObject want = c.optJSONObject("want");
      boolean ok =
          want == null
              ? got == null
              : got != null
                  && got.from.equals(want.getString("from"))
                  && got.kind == want.getInt("kind")
                  && got.content.equals(want.getString("content"));
      expect("wrap: " + c.getString("name"), ok);
    }

    System.out.println(passed + " passed, " + failed + " failed");
    System.exit(failed == 0 ? 0 : 1);
  }

  // The vectors give the second key as a secret.
  static String getPub(JSONObject c) throws Exception {
    return c.has("pub2") ? c.getString("pub2") : publicOf(c.getString("sec2"));
  }

  static String publicOf(String sec) throws Exception {
    // x of sec·G: the shared x with G as the other side's key.
    String g = "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
    return hex(Nip44.sharedX(Nip44.hex(sec), Nip44.hex(g)));
  }

  static void expect(String name, boolean ok) {
    if (ok) passed++;
    else {
      failed++;
      System.out.println("FAIL " + name);
    }
  }

  static String read(String path) throws Exception {
    return new String(Files.readAllBytes(Path.of(path)), StandardCharsets.UTF_8);
  }

  static String hex(byte[] bytes) {
    StringBuilder out = new StringBuilder();
    for (byte b : bytes) out.append(String.format("%02x", b));
    return out.toString();
  }
}

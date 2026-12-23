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

    JSONArray seals = wraps.getJSONArray("seals");
    for (int i = 0; i < seals.length(); i++) {
      JSONObject c = seals.getJSONObject(i);
      String[] got = Opened.seal(wraps.getString("secret"), c.getString("seal"));
      JSONObject want = c.optJSONObject("want");
      boolean ok =
          want == null
              ? got == null
              : got != null
                  && got[0].equals(want.getString("from"))
                  && got[1].equals(String.valueOf(want.getInt("kind")))
                  && got[2].equals(want.getString("content"));
      expect("seal: " + c.getString("name"), ok);
    }

    told();
    keys();

    System.out.println(passed + " passed, " + failed + " failed");
    System.exit(failed == 0 ? 0 : 1);
  }

  // What a wrap is known by: the same however its base64 is written, and
  // another for another one-off key.
  static void keys() throws Exception {
    byte[] raw = new byte[100];
    for (int i = 0; i < raw.length; i++) raw[i] = (byte) i;
    String padded = java.util.Base64.getEncoder().encodeToString(raw);
    expect("padded", padded.endsWith("="));
    JSONObject a = new JSONObject().put("pubkey", "01".repeat(32)).put("content", padded);
    JSONObject bare = new JSONObject().put("pubkey", "01".repeat(32)).put("content", padded.replace("=", ""));
    JSONObject other = new JSONObject().put("pubkey", "02".repeat(32)).put("content", padded);
    expect("same bytes, same key", Sealed.key(a).equals(Sealed.key(bare)));
    expect("another one-off key, another key", !Sealed.key(a).equals(Sealed.key(other)));
  }

  // What's told, as ekho would tell it.
  static void told() {
    String me = "aa".repeat(32);
    String ana = "01".repeat(32);
    String ivo = "02".repeat(32);
    String stranger = "03".repeat(32);
    String hushed = "04".repeat(32);
    java.util.Map<String, String> names = new java.util.HashMap<>();
    names.put(ana, "Ana");
    names.put(ivo, "Ivo");
    java.util.Set<String> muted = java.util.Set.of(hushed);
    long now = 1_800_000_000L;

    Told told = new Told();
    expect("own copy", Told.NOTHING == told.add(new Sealed(me, 14, "hi", now), me, names, muted, now));
    expect("a file", Told.NOTHING == told.add(new Sealed(ana, 15, "https://f", now), me, names, muted, now));
    expect("app data", Told.NOTHING == told.add(new Sealed(ana, 30078, "{}", now), me, names, muted, now));
    expect("written long ago", Told.NOTHING == told.add(new Sealed(ana, 14, "old", now - 4 * 86_400), me, names, muted, now));
    expect("empty", Told.NOTHING == told.add(new Sealed(ana, 14, "  ", now), me, names, muted, now));
    expect("muted stranger", Told.NOTHING == told.add(new Sealed(hushed, 14, "buy now", now), me, names, muted, now));
    expect("nothing yet", told.messages == 0 && told.strangers == 0);

    expect("stranger", Told.STRANGER == told.add(new Sealed(stranger, 14, "secret words", now), me, names, muted, now));
    expect("stranger counted, not said", told.strangers == 1 && told.messages == 0);
    expect("stranger title", told.strangersTitle().equals("Someone new wrote to you"));

    told.add(new Sealed(ana, 14, "are you up?", now), me, names, muted, now);
    told.add(new Sealed(ana, 14, "ok: call at one", now - 2 * 86_400), me, names, muted, now);
    expect("one person: titled by name", told.title().equals("Ana"));
    expect("one person: a tap opens their chat", ana.equals(told.chat()));
    expect("one person: their words", told.text().equals("ok: call at one"));
    expect("one person: lines alone", told.lines().equals(java.util.List.of("are you up?", "ok: call at one")));

    told.add(new Sealed(ivo, 14, "/me waves", now), me, names, muted, now);
    expect("several: counted", told.title().equals("3 new messages"));
    expect("several: by name", told.text().equals("Ivo: * waves"));
    expect("several: a tap opens no one chat", told.chat() == null);
    for (int i = 0; i < 4; i++) told.add(new Sealed(ivo, 14, "line " + i, now), me, names, muted, now);
    expect("several: still, though the last few are one person's", told.chat() == null);
    expect("newest five", told.lines().size() == 5 && told.lines().get(4).equals("Ivo: line 3"));
    expect("all counted", told.messages == 7);

    String link = "https://meshtastic.org/e/?add=true#CgkSAQEaBEh1dHM";
    told.clear();
    told.add(new Sealed(ana, 14, "join my private radio channel Huts: " + link, now), me, names, muted, now);
    expect("a channel, never its key", told.text().equals("join my private radio channel Huts"));
    told.add(new Sealed(ana, 14, link, now), me, names, muted, now);
    expect("only a channel", told.text().equals("a radio channel"));

    String map = "https://www.openstreetmap.org/?mlat=46.36&mlon=-14.11";
    told.add(new Sealed(ana, 14, "📍 " + map, now), me, names, muted, now);
    expect("a position, not its link", told.text().equals("📍 a position"));
    told.add(new Sealed(ana, 14, "meet here: " + map, now), me, names, muted, now);
    expect("words with a position", told.text().equals("meet here: a position"));

    String emoji = "x".repeat(299) + "👋👋";
    told.clear();
    told.add(new Sealed(ana, 14, emoji, now), me, names, muted, now);
    expect("cut whole", told.text().equals("x".repeat(299) + "👋…"));
    expect("cleared", told.strangers == 0 && told.messages == 1 && told.title().equals("Ana"));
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

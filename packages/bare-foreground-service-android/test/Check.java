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
                  && got.content.equals(want.getString("content"))
                  && java.util.Objects.equals(got.type, want.optString("type", null));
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

    // From an iPhone and from Android, as Bitchat publishes them, and letters
    // as anypath writes them.
    JSONArray letters = new JSONArray(read(args[2]));
    for (int i = 0; i < letters.length(); i++) {
      JSONObject c = letters.getJSONObject(i);
      Sealed got = Sealed.open(c.getJSONObject("wrap"), Nip44.hex(c.getString("secret")));
      boolean ok =
          c.isNull("content")
              ? got == null
              : got != null
                  && got.from.equals(c.getString("from"))
                  && got.content.equals(c.getString("content"))
                  && (got.letter != null) == c.getBoolean("letter");
      expect("bitchat: " + c.getString("name"), ok);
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
    java.util.Map<String, Integer> ids = new java.util.HashMap<>();
    ids.put(ana, 7);
    java.util.Set<String> files = java.util.Set.of(ana, stranger, me);
    java.util.Set<String> others = java.util.Set.of(stranger);
    java.util.Set<String> had = java.util.Set.of();
    java.util.Map<String, java.util.Set<String>> called =
        java.util.Map.of(ana, java.util.Set.of("Ana", "ana_"));
    long now = 1_800_000_000L;

    Told told = new Told();
    expect("own copy", Told.NOTHING == told.add(new Sealed(me, 14, "hi", now), me, names, ids, files, had, called, others, now));
    expect("a file", Told.NOTHING == told.add(new Sealed(ana, 15, "https://f", now), me, names, ids, files, had, called, others, now));
    expect("app data", Told.NOTHING == told.add(new Sealed(ana, 30078, "{}", now), me, names, ids, files, had, called, others, now));
    expect("written long ago", Told.NOTHING == told.add(new Sealed(ana, 14, "old", now - 4 * 86_400), me, names, ids, files, had, called, others, now));
    expect("empty", Told.NOTHING == told.add(new Sealed(ana, 14, "  ", now), me, names, ids, files, had, called, others, now));
    expect("someone not let in", Told.NOTHING == told.add(new Sealed(hushed, 14, "buy now", now), me, names, ids, files, had, called, others, now));
    expect("nothing yet", told.talks.isEmpty() && told.strangers == 0);

    expect("stranger", Told.STRANGER == told.add(new Sealed(stranger, 14, "secret words", now), me, names, ids, files, had, called, others, now));
    expect("stranger counted, not said", told.strangers == 1 && told.talks.isEmpty());
    expect("stranger title", told.strangersTitle().equals("Someone new wrote to you"));

    told.add(new Sealed(ana, 14, "are you up?", now), me, names, ids, files, had, called, others, now);
    told.add(new Sealed(ana, 14, "ok: call at one", now - 2 * 86_400), me, names, ids, files, had, called, others, now);
    Told.Talk anas = told.talks.get(7);
    expect("under ekho's own id, by name", told.talks.size() == 1 && anas.name.equals("Ana"));
    expect("a tap opens their chat", ana.equals(anas.from));
    expect("their words", java.util.List.copyOf(anas.lines).equals(java.util.List.of("are you up?", "ok: call at one")));
    expect("each dated as it came", anas.times.peekFirst() == now * 1000);
    anas.fresh = false;

    told.add(new Sealed(ivo, 14, "/me waves", now), me, names, ids, files, had, called, others, now);
    Told.Talk ivos = told.talks.get(ivo.hashCode());
    expect("someone else apart, without an id too", told.talks.size() == 2 && ivos.name.equals("Ivo"));
    expect("an action", ivos.lines.peekLast().equals("* waves"));
    expect("only theirs is told again", ivos.fresh && !anas.fresh);
    for (int i = 0; i < 6; i++) told.add(new Sealed(ivo, 14, "line " + i, now), me, names, ids, files, had, called, others, now);
    expect("newest five", ivos.lines.size() == 5 && ivos.times.size() == 5 && ivos.lines.peekLast().equals("line 5"));
    expect("all counted", ivos.messages == 7 && anas.messages == 2);

    // One person's two keys are one chat.
    String anaToo = "05".repeat(32);
    names.put(anaToo, "Ana");
    ids.put(anaToo, 7);
    told.add(new Sealed(anaToo, 14, "new key", now), me, names, ids, files, had, called, others, now);
    expect("two keys, one chat", told.talks.size() == 2 && anas.messages == 3 && anas.fresh);

    offers(names, ids, files, now);

    String link = "https://meshtastic.org/e/?add=true#CgkSAQEaBEh1dHM";
    told.clear();
    told.add(new Sealed(ana, 14, "join my private radio channel Huts: " + link, now), me, names, ids, files, had, called, others, now);
    expect("a channel, never its key", told.talks.get(7).lines.peekLast().equals("join my private radio channel Huts"));
    told.add(new Sealed(ana, 14, link, now), me, names, ids, files, had, called, others, now);
    expect("only a channel", told.talks.get(7).lines.peekLast().equals("a radio channel"));

    String map = "https://www.openstreetmap.org/?mlat=46.36&mlon=-14.11";
    told.add(new Sealed(ana, 14, "📍 " + map, now), me, names, ids, files, had, called, others, now);
    expect("a position, not its link", told.talks.get(7).lines.peekLast().equals("📍 a position"));
    told.add(new Sealed(ana, 14, "meet here: " + map, now), me, names, ids, files, had, called, others, now);
    expect("words with a position", told.talks.get(7).lines.peekLast().equals("meet here: a position"));

    told.add(new Sealed(ana, 14, "↩️ \"Bo: see you…\": 👍🏽", now), me, names, ids, files, had, called, others, now);
    expect("a reaction, in words", told.talks.get(7).lines.peekLast().equals("reacted 👍🏽 to “see you…”"));
    told.add(new Sealed(ana, 14, "↩ \"Bo: see you...\": ❤️", now), me, names, ids, files, had, called, others, now);
    expect("one a bridge wrote", told.talks.get(7).lines.peekLast().equals("reacted ❤️ to “see you…”"));
    expect("a tick on what they said", Told.NOTHING == told.add(new Sealed(ana, 14, "↩️ \"ana_: see you…\": ✅", now), me, names, ids, files, had, called, others, now));
    expect("but a reply to it is told", Told.CONTACT == told.add(new Sealed(ana, 14, "↩️ \"ana_: see you…\": at six", now), me, names, ids, files, had, called, others, now));
    told.add(new Sealed(ana, 14, "↩️ \"Bo: the code\": 42", now), me, names, ids, files, had, called, others, now);
    expect("a reply, by who it's to", told.talks.get(7).lines.peekLast().equals("↩️ Bo: 42"));
    told.add(new Sealed(ana, 14, "↩️ \"Bo: no end", now), me, names, ids, files, had, called, others, now);
    expect("not an answer", told.talks.get(7).lines.peekLast().equals("↩️ \"Bo: no end"));

    told.add(new Sealed(ana, 14, "↩️ \"Bo|mt: snow\": " + link, now), me, names, ids, files, had, called, others, now);
    expect("a reply that's only a channel", told.talks.get(7).lines.peekLast().equals("↩️ Bo: a radio channel"));

    String emoji = "x".repeat(299) + "👋👋";
    told.clear();
    told.add(new Sealed(ana, 14, emoji, now), me, names, ids, files, had, called, others, now);
    expect("cut whole", told.talks.get(7).lines.peekLast().equals("x".repeat(299) + "👋…"));
    expect("cleared", told.strangers == 0 && told.talks.size() == 1 && told.talks.get(7).messages == 1);
  }

  // A file offered while ekho is closed: said once, by whoever ekho takes one
  // from.
  static void offers(
      java.util.Map<String, String> names,
      java.util.Map<String, Integer> ids,
      java.util.Set<String> files,
      long now) {
    String me = "aa".repeat(32);
    String ana = "01".repeat(32);
    String ivo = "02".repeat(32);
    String stranger = "03".repeat(32);
    java.util.Set<String> others = java.util.Set.of();
    java.util.Set<String> had = java.util.Set.of("a4".repeat(16));
    java.util.Map<String, java.util.Set<String>> called = java.util.Map.of();
    Told told = new Told();
    Sealed photo = offer(ana, "offer", "a1".repeat(16), "IMG_1.JPG", now);
    expect("a photo", Told.CONTACT == told.add(photo, me, names, ids, files, had, called, others, now));
    expect("in their chat", told.talks.get(7).lines.peekLast().equals("📎 wants to send you a photo"));
    expect("said again", Told.NOTHING == told.add(photo, me, names, ids, files, had, called, others, now));
    JSONObject note = new JSONObject(offer(ana, "offer", "a7".repeat(16), "voice_1.m4a", now).content);
    note.put("voice", new JSONObject().put("ms", 3000).put("shape", ""));
    told.add(new Sealed(ana, Sealed.DATA, note.toString(), now, "ekho/file"), me, names, ids, files, had, called, others, now);
    expect("a voice note", told.talks.get(7).lines.peekLast().equals("🎤 sent you a voice note"));
    told.clear();
    expect("and after ekho was open", Told.NOTHING == told.add(photo, me, names, ids, files, had, called, others, now));
    told.add(offer(ana, "offer", "a2".repeat(16), "/etc/\u202emap\n.pdf", now), me, names, ids, files, had, called, others, now);
    expect("a file by its name, cleaned", told.talks.get(7).lines.peekLast().equals("📎 wants to send you map.pdf"));

    expect("one ekho has", Told.NOTHING == told.add(offer(ana, "offer", "a4".repeat(16), "a.pdf", now), me, names, ids, files, had, called, others, now));

    String id = "a3".repeat(16);
    for (String is : new String[] {"stop", "want", "got", "no"}) {
      expect("not " + is, Told.NOTHING == told.add(offer(ana, is, id, "a.pdf", now), me, names, ids, files, had, called, others, now));
    }
    expect("no real id", Told.NOTHING == told.add(offer(ana, "offer", "x", "a.pdf", now), me, names, ids, files, had, called, others, now));
    expect("not one ekho takes them from", Told.NOTHING == told.add(offer(ivo, "offer", id, "a.pdf", now), me, names, ids, files, had, called, others, now));
    expect("our own copy", Told.NOTHING == told.add(offer(me, "offer", id, "a.pdf", now), me, names, ids, files, had, called, others, now));
    expect("a stranger", Told.NOTHING == told.add(offer(stranger, "offer", id, "a.pdf", now), me, names, ids, files, had, called, others, now));
    expect("nor counted", told.strangers == 0);
    for (String body : new String[] {"", "[]", "null", "{\"v\":1,\"is\":\"offer\",\"id\":\"" + id + "\",\"name\":5}"}) {
      Sealed broken = new Sealed(ana, Sealed.DATA, body, now, "ekho/file");
      expect("broken: " + body, Told.NOTHING == told.add(broken, me, names, ids, files, had, called, others, now));
    }
    Sealed other = new Sealed(ana, Sealed.DATA, photo.content, now, "ekho/profile");
    expect("other data", Told.NOTHING == told.add(other, me, names, ids, files, had, called, others, now));
  }

  static Sealed offer(String from, String is, String id, String name, long now) {
    JSONObject said = new JSONObject().put("v", 1).put("is", is).put("id", id).put("name", name);
    return new Sealed(from, Sealed.DATA, said.toString(), now, "ekho/file");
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

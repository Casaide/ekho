package bare.foreground.service.android;

import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

// What the listener has to tell, as ekho would tell it: a saved contact by
// name with their words, the newest few lines; anyone else who gets through
// only counted, with none of their words; nothing for everyone else, whom ekho
// drops, our own copies, anything but chat, or a message
// written long ago (a relay sending an old one again). A file they offer, which
// is app data, is told as a line of theirs.
final class Told {
  static final int LINES = 5;
  static final int LONGEST = 300;
  // Files remembered, at most.
  static final int OFFERS = 1000;
  // Older than the furthest back a relay is asked, and then some.
  static final long OLDEST = 3 * 86_400;

  // One contact's messages, for a notification of their own.
  static final class Talk {
    // Whoever wrote last, by key: whose chat a tap opens.
    String from;
    String name;
    int messages = 0;
    final ArrayDeque<String> lines = new ArrayDeque<>();
    // When each came, in milliseconds.
    final ArrayDeque<Long> times = new ArrayDeque<>();
    // Something in it isn't on the notification yet.
    boolean fresh = false;
  }

  int strangers = 0;
  // By the chat's notification id.
  final Map<Integer, Talk> talks = new LinkedHashMap<>();

  // Files told of, by the id their sender gave: an offer is said again each time
  // the two connect. Kept through `clear`, as ekho has them then.
  private final Set<String> offered = new HashSet<>();

  static final int NOTHING = 0;
  static final int CONTACT = 1;
  static final int STRANGER = 2;

  // What's new to say: NOTHING, a CONTACT's line, or one more STRANGER.
  // `files`: the keys whose offers of files ekho takes; `had`: the files offered
  // that it has already; `others`: who gets through without being a contact.
  int add(
      Sealed message,
      String pub,
      Map<String, String> names,
      Map<String, Integer> ids,
      Set<String> files,
      Set<String> had,
      Map<String, Set<String>> called,
      Set<String> others,
      long now) {
    // Chat (kind 14), or a file offered: ekho shows nothing else that's sealed
    // as a message.
    boolean offer = message.kind == Sealed.DATA && FILE.equals(message.type);
    if (message.kind != 14 && !offer) return NOTHING;
    if (message.from.equals(pub)) return NOTHING;
    if (message.at < now - OLDEST) return NOTHING;
    String name = names.get(message.from);
    if (offer && (name == null || !files.contains(message.from))) return NOTHING;
    if (name == null) {
      if (!others.contains(message.from)) return NOTHING;
      strangers++;
      return STRANGER;
    }
    String text =
        offer
            ? offering(message, had)
            : withoutQuote(
                message.content.trim(), called.getOrDefault(message.from, Set.of()));
    if (text.isEmpty()) return NOTHING;
    if (text.startsWith("/me ")) text = "* " + text.substring(4).trim();
    // Without an id, ekho wrote the list before it gave them: by the key.
    Integer id = ids.get(message.from);
    if (id == null) id = message.from.hashCode();
    Talk talk = talks.get(id);
    if (talk == null) talks.put(id, talk = new Talk());
    talk.from = message.from;
    talk.name = name;
    talk.lines.addLast(shorten(text));
    talk.times.addLast(now * 1000);
    if (talk.lines.size() > LINES) {
      talk.lines.removeFirst();
      talk.times.removeFirst();
    }
    talk.messages++;
    talk.fresh = true;
    return CONTACT;
  }

  // As lib/files.ts names what two ekhos say about a file.
  private static final String FILE = "ekho/file";
  private static final Pattern ID = Pattern.compile("[0-9a-f]{32}");
  private static final Pattern PHOTO =
      Pattern.compile("\\.(jpe?g|png|webp|gif|heic|heif|avif)$", Pattern.CASE_INSENSITIVE);

  // As ekho says it (lib/notifier.ts); empty for anything but a file not told
  // of yet.
  private String offering(Sealed message, Set<String> had) {
    try {
      JSONObject said = new JSONObject(message.content);
      String id = said.optString("id");
      if (said.optInt("v") != 1 || !"offer".equals(said.opt("is"))) return "";
      if (!ID.matcher(id).matches() || !(said.opt("name") instanceof String)) return "";
      if (had.contains(id)) return "";
      if (offered.size() >= OFFERS) offered.clear();
      if (!offered.add(message.from + id)) return "";
      String name = cleaned(said.getString("name"));
      if (said.opt("voice") instanceof JSONObject) return "🎤 sent you a voice note";
      return PHOTO.matcher(name).find()
          ? "📎 wants to send you a photo"
          : "📎 wants to send you " + name;
    } catch (JSONException e) {
      return "";
    }
  }

  // A name safe to show, whoever chose it: as clean in lib/files.ts, for all
  // that shows.
  private static String cleaned(String name) {
    int length = name.length();
    String near = length > 1000 ? name.substring(0, 500) + name.substring(length - 500) : name;
    String plain =
        near.substring(Math.max(near.lastIndexOf('/'), near.lastIndexOf('\\')) + 1)
            .replaceAll("[\\p{C}\\p{Zl}\\p{Zp}]", "")
            .replaceAll("\\s+", " ")
            .replaceAll("^[.\\s]+|[.\\s]+$", "");
    return plain.isEmpty() ? "file" : plain;
  }

  void clear() {
    strangers = 0;
    talks.clear();
  }

  String strangersTitle() {
    return strangers == 1
        ? "Someone new wrote to you"
        : strangers + " messages from people you haven’t saved";
  }

  // A radio channel's link holds its key, which is no thing to show on a lock
  // screen: as withoutKeys in ekho's lib/channel-link.ts.
  private static final Pattern CHANNEL =
      Pattern.compile("\\bhttps?://(?:www\\.)?meshtastic\\.org/e/?(?:\\?[^#\\s]*)?#\\S+", Pattern.CASE_INSENSITIVE);

  private static String withoutKeys(String text) {
    String said = CHANNEL.matcher(text).replaceAll("");
    if (said.equals(text)) return text;
    said = said.trim().replaceAll(":$", "");
    return said.isEmpty() ? "a radio channel" : said;
  }

  // A position ekho sent (lib/position.ts), whose link says nothing read here.
  private static final Pattern POSITION =
      Pattern.compile("https://www\\.openstreetmap\\.org/\\?mlat=-?[\\d.]+&mlon=-?[\\d.]+");

  private static String withoutPositions(String text) {
    return POSITION.matcher(text).replaceAll("a position");
  }

  // An answer quotes what it's to: a reaction in words, and a reply without the
  // words it quotes, as in ekho's lib/reactions.ts.
  private static final Pattern WORDS = Pattern.compile("[\\p{L}\\s]|\\p{N}(?!\\uFE0F?\\u20E3)");
  private static final Pattern EMOJI =
      Pattern.compile("[\\x{1F000}-\\x{1FAFF}\\x{2190}-\\x{2BFF}\\x{3030}\\x{303D}\\x{3297}\\x{3299}\\x{203C}\\x{2049}\\x{2122}\\x{2139}\\x{A9}\\x{AE}\\x{20E3}]");

  // What a bridge adds to a name, as `bare` in ekho's lib/nicks.ts.
  private static final Pattern MARK =
      Pattern.compile("(.)\\|(mt|mc|bc|ns)$", Pattern.CASE_INSENSITIVE);

  private static String tidy(String text) {
    return withoutPositions(withoutKeys(text));
  }

  // Empty for a reaction to something its sender said, by one of the names they
  // go by: nothing said to us, and ekho doesn't notify of it either.
  private static String withoutQuote(String text, Set<String> called) {
    String open = text.startsWith("↩️ \"") ? "↩️ \"" : "↩ \"";
    if (!text.startsWith(open)) return tidy(text);
    // Looked for only as far as a quote can go.
    String head = text.substring(0, Math.min(256, text.length()));
    int end = head.indexOf('"', open.length());
    int at = head.indexOf(": ", open.length());
    if (end == -1 || at == -1 || at >= end || !head.startsWith("\": ", end)) return tidy(text);
    String answer = text.substring(end + 3);
    boolean emoji =
        answer.codePointCount(0, answer.length()) <= 10
            && !WORDS.matcher(answer).find()
            && EMOJI.matcher(answer).find();
    String who = head.substring(open.length(), at);
    if (!emoji) {
      String name = MARK.matcher(who).replaceAll("$1");
      return "↩️ " + tidy(name) + ": " + tidy(answer);
    }
    if (called.contains(who)) return "";
    String words = head.substring(at + 2, end).replaceAll("\\.\\.\\.$", "…");
    return "reacted " + answer + " to “" + tidy(words) + "”";
  }

  private static String shorten(String text) {
    if (text.codePointCount(0, text.length()) <= LONGEST) return text;
    return text.substring(0, text.offsetByCodePoints(0, LONGEST)) + "…";
  }
}

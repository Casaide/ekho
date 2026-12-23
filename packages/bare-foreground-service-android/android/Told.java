package bare.foreground.service.android;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

// What the listener has to tell, as ekho would tell it: a saved contact by
// name with their words, the newest few lines; anyone else only counted,
// with none of their words, as ekho keeps their messages as requests;
// nothing for a muted key, our own copies, anything but chat, or a message
// written long ago (a relay sending an old one again).
final class Told {
  static final int LINES = 5;
  static final int LONGEST = 300;
  // Older than the furthest back a relay is asked, and then some.
  static final long OLDEST = 3 * 86_400;

  int messages = 0;
  int strangers = 0;
  private final ArrayDeque<String[]> lines = new ArrayDeque<>();
  private String only = null;
  private boolean mixed = false;
  // Whoever wrote all of it, by key, or null: names can be shared.
  private String from = null;

  static final int NOTHING = 0;
  static final int CONTACT = 1;
  static final int STRANGER = 2;

  // What's new to say: NOTHING, a CONTACT's line, or one more STRANGER.
  int add(Sealed message, String pub, Map<String, String> names, Set<String> muted, long now) {
    // Chat only (kind 14): ekho shows nothing else that's sealed (its own
    // data, files) as a message.
    if (message.kind != 14) return NOTHING;
    if (message.from.equals(pub)) return NOTHING;
    if (message.at < now - OLDEST) return NOTHING;
    String name = names.get(message.from);
    if (name == null) {
      if (muted.contains(message.from)) return NOTHING;
      strangers++;
      return STRANGER;
    }
    String text = withoutPositions(withoutKeys(message.content.trim()));
    if (text.isEmpty()) return NOTHING;
    if (text.startsWith("/me ")) text = "* " + text.substring(4).trim();
    from = messages == 0 || message.from.equals(from) ? message.from : null;
    if (only == null) only = name;
    else if (!only.equals(name)) mixed = true;
    lines.addLast(new String[] {name, shorten(text)});
    while (lines.size() > LINES) lines.removeFirst();
    messages++;
    return CONTACT;
  }

  void clear() {
    messages = 0;
    strangers = 0;
    lines.clear();
    only = null;
    mixed = false;
    from = null;
  }

  // Whose chat a tap opens, by key, or null when several wrote.
  String chat() {
    return from;
  }

  String title() {
    return single() ? lines.peekLast()[0] : messages + " new messages";
  }

  String text() {
    String[] last = lines.peekLast();
    return single() ? last[1] : last[0] + ": " + last[1];
  }

  List<String> lines() {
    List<String> out = new ArrayList<>();
    boolean single = single();
    for (String[] line : lines) out.add(single ? line[1] : line[0] + ": " + line[1]);
    return out;
  }

  String strangersTitle() {
    return strangers == 1
        ? "Someone new wrote to you"
        : strangers + " messages from people you haven’t saved";
  }

  // Every message told came from the same name: titled by it.
  private boolean single() {
    return !mixed;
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

  private static String shorten(String text) {
    if (text.codePointCount(0, text.length()) <= LONGEST) return text;
    return text.substring(0, text.offsetByCodePoints(0, LONGEST)) + "…";
  }
}

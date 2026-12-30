package bare.files.android;

import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.util.Log;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Chats offered in the share menu itself, beside the apps. Each is a shortcut
// with a category that the app's `res/xml/shortcuts.xml` names.
final class Offered {
  // Every one of ours has the first; the second, only one that takes files.
  static final String WORDS = "bare.files.android.WORDS";
  static final String FILES = "bare.files.android.FILES";

  // Android keeps one a notification used, and goes on offering it.
  private static final int KEPT =
      ShortcutManager.FLAG_MATCH_DYNAMIC | ShortcutManager.FLAG_MATCH_CACHED;

  // Pictures are read here, never where the app draws.
  private static final ExecutorService worker = Executors.newSingleThreadExecutor();

  private Offered() {}

  // `json`: [{ id, name, picture, person, files, link, used }], the first to
  // come first. Those offered before and not in it are taken away.
  static void set(Context context, String json) throws JSONException {
    JSONArray chats = new JSONArray(json);
    worker.execute(
        () -> {
          try {
            replace(context, chats);
          } catch (Exception e) {
            // The share menu goes without: ekho itself is still in it.
            Log.w("bare-files", "offered: " + e);
          }
        });
  }

  private static void replace(Context context, JSONArray chats) throws JSONException {
    ShortcutManager shortcuts = context.getSystemService(ShortcutManager.class);
    Set<String> wanted = new HashSet<>();
    for (int i = 0; i < chats.length(); i++) wanted.add(chats.getJSONObject(i).getString("id"));

    List<String> gone = new ArrayList<>();
    Set<String> there = new HashSet<>();
    for (ShortcutInfo shortcut : shortcuts.getShortcuts(KEPT)) {
      Set<String> categories = shortcut.getCategories();
      boolean ours = categories != null && categories.contains(WORDS);
      if (ours && !wanted.contains(shortcut.getId())) gone.add(shortcut.getId());
      if (ours && shortcut.isDynamic()) there.add(shortcut.getId());
    }
    if (!gone.isEmpty()) shortcuts.removeLongLivedShortcuts(gone);

    // Pushing one also tells Android it was used, but only the first of those
    // pushed within a few seconds. So the latest used goes first, and one that
    // was there and not used isn't pushed.
    List<ShortcutInfo> all = new ArrayList<>();
    List<ShortcutInfo> fresh = new ArrayList<>();
    for (int i = 0; i < chats.length(); i++) {
      JSONObject chat = chats.getJSONObject(i);
      try {
        ShortcutInfo shortcut = of(context, chat, i);
        if (chat.getBoolean("used")) shortcuts.pushDynamicShortcut(shortcut);
        else if (!there.contains(shortcut.getId())) fresh.add(shortcut);
        all.add(shortcut);
      } catch (RuntimeException e) {
        // One Android won't take: the others are still offered.
        Log.w("bare-files", "not offered: " + e);
      }
    }
    for (ShortcutInfo shortcut : fresh) shortcuts.pushDynamicShortcut(shortcut);
    // Each push moved the others: all in their places again, and up to date.
    if (!all.isEmpty()) shortcuts.updateShortcuts(all);
  }

  // `rank`: its place, 0 the first.
  private static ShortcutInfo of(Context context, JSONObject chat, int rank) throws JSONException {
    String id = chat.getString("id");
    String name = chat.getString("name");
    Icon face = chat.isNull("picture") ? null : face(chat.getString("picture"));
    Set<String> categories = new HashSet<>();
    categories.add(WORDS);
    if (chat.getBoolean("files")) categories.add(FILES);

    // Also in the menu under ekho's icon, where a tap opens that chat.
    Intent open =
        new Intent(Intent.ACTION_VIEW, Uri.parse(chat.getString("link")))
            .setClassName(context, "bare.open.url.android.LinkActivity");
    ShortcutInfo.Builder builder =
        new ShortcutInfo.Builder(context, id)
            .setShortLabel(name)
            .setLongLived(true)
            .setRank(rank)
            .setCategories(categories)
            .setIntent(open);
    if (face != null) builder.setIcon(face);
    if (chat.getBoolean("person")) {
      builder.setPerson(new Person.Builder().setKey(id).setName(name).setIcon(face).build());
    }
    return builder.build();
  }

  // Null for one that won't load: the name is enough.
  private static Icon face(String picture) {
    try {
      Bitmap bitmap = BitmapFactory.decodeFile(picture);
      return bitmap == null ? null : Icon.createWithBitmap(bitmap);
    } catch (RuntimeException | OutOfMemoryError e) {
      return null;
    }
  }
}

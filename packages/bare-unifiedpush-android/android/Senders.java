package bare.unifiedpush.android;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

// Senders with an address each, beside the always-on device's: a registration
// with the push app for every one, known by the key it signs with. What comes
// is a sealed message (NIP-59), opened here to see that it's from the sender
// whose address it came to; kept in a file until the app has saved it; and
// shown, unless the app is on screen.
final class Senders {
  private static final String PREFS = "bare.unifiedpush.senders";
  private static final String TAG = "ekho-push";
  // Messages kept for an app that isn't opened; past it the oldest go.
  private static final int MOST = 2000;
  private static final int SEEN = 200;
  // Lines a notification shows, the newest.
  private static final int LINES = 5;
  private static final int LONGEST = 300;
  private static final int CHAT = 14;

  // Set by the app: what comes shows on it.
  static volatile boolean onScreen = false;

  // Opening one takes a while on a slow phone, so not on the main thread,
  // and one after another.
  private static final ExecutorService work = Executors.newSingleThreadExecutor();

  private Senders() {}

  // --- From the app ---

  static void add(Context context, String id, String distributor, String vapid, String about)
      throws Exception {
    SharedPreferences prefs = prefs(context);
    Keys.SENDERS.publicKey(prefs);
    String token = prefs.getString("token." + id, null);
    String before = prefs.getString("distributor." + id, null);
    if (token != null && !distributor.equals(before)) {
      // Moving to another push app: the old one stops, and its address goes.
      PushBridge.end(context, before, token);
      forget(prefs, id);
      token = null;
    }
    if (token == null) token = UUID.randomUUID().toString();
    prefs
        .edit()
        .putString("token." + id, token)
        .putString("distributor." + id, distributor)
        .commit();
    PushBridge.ask(context, distributor, token, vapid, about);
  }

  static void remove(Context context, String id) {
    SharedPreferences prefs = prefs(context);
    String token = prefs.getString("token." + id, null);
    if (token == null) return;
    PushBridge.end(context, prefs.getString("distributor." + id, null), token);
    forget(prefs, id);
  }

  // As JSON: { p256dh, auth, senders: { id: { distributor, endpoint, status,
  // reason } } }. A null one is left out, as JSONObject does.
  static String state(Context context) throws Exception {
    SharedPreferences prefs = prefs(context);
    JSONObject senders = new JSONObject();
    for (String id : ids(prefs)) {
      senders.put(
          id,
          new JSONObject()
              .put("distributor", prefs.getString("distributor." + id, null))
              .put("endpoint", prefs.getString("endpoint." + id, null))
              .put("status", prefs.getString("status." + id, "none"))
              .put("reason", prefs.getString("reason." + id, null)));
    }
    JSONObject state = new JSONObject().put("senders", senders);
    if (senders.length() > 0) {
      state.put("p256dh", PushBridge.b64(WebPush.point(Keys.SENDERS.publicKey(prefs))));
      state.put("auth", prefs.getString("auth", null));
    }
    return state.toString();
  }

  // What opens the messages and what they're shown as: JSON { secret, names:
  // { id: { id, name } } }, or "" for nothing.
  static void setOpener(Context context, String json) throws Exception {
    File file = openerFile(context);
    if (json.isEmpty()) file.delete();
    else write(file, json.getBytes(StandardCharsets.UTF_8));
  }

  // The messages kept, oldest first: [{ name, body }].
  static String waiting(Context context) throws Exception {
    JSONArray list = new JSONArray();
    for (File file : kept(context)) {
      String body = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
      list.put(new JSONObject().put("name", file.getName()).put("body", body));
    }
    return list.toString();
  }

  static void taken(Context context, String json) throws Exception {
    JSONArray names = new JSONArray(json);
    for (File file : kept(context)) {
      for (int i = 0; i < names.length(); i++) {
        if (file.getName().equals(names.getString(i))) file.delete();
      }
    }
  }

  // --- From the push app (PushReceiver) ---

  static boolean has(Context context, String token) {
    return find(prefs(context), token) != null;
  }

  static void receive(
      Context context,
      String action,
      String token,
      Intent intent,
      BroadcastReceiver.PendingResult pending) {
    work.execute(
        () -> {
          try {
            receive(context, action, token, intent);
          } catch (Throwable e) {
            Log.w(TAG, "push: " + e);
          } finally {
            pending.finish();
          }
        });
  }

  private static void receive(Context context, String action, String token, Intent intent)
      throws Exception {
    SharedPreferences prefs = prefs(context);
    String sender = find(prefs, token);
    if (sender == null) return;
    switch (action) {
      case PushBridge.CONNECTOR + "NEW_ENDPOINT":
        String endpoint = intent.getStringExtra("endpoint");
        if (endpoint == null) return;
        String before = prefs.getString("endpoint." + sender, null);
        prefs
            .edit()
            .putString("endpoint." + sender, endpoint)
            .putString("status." + sender, "on")
            .remove("reason." + sender)
            .commit();
        acknowledge(context, prefs, sender, token, intent);
        // Only the app can tell the sender, once it runs.
        if (!changed() && before != null && !before.equals(endpoint)) PushBridge.notice(context);
        break;
      case PushBridge.CONNECTOR + "REGISTRATION_FAILED":
        String reason = intent.getStringExtra("reason");
        // In words, from push apps on the spec before this one (AND_2).
        if (reason == null) reason = intent.getStringExtra("message");
        prefs
            .edit()
            .putString("status." + sender, "failed")
            .putString("reason." + sender, reason)
            .commit();
        changed();
        break;
      case PushBridge.CONNECTOR + "UNREGISTERED":
        prefs.edit().putString("status." + sender, "gone").remove("endpoint." + sender).commit();
        if (!changed()) PushBridge.notice(context);
        break;
      case PushBridge.CONNECTOR + "MESSAGE":
        byte[] body = intent.getByteArrayExtra("bytesMessage");
        if (body != null) onMessage(context, prefs, sender, body);
        acknowledge(context, prefs, sender, token, intent);
        break;
      default:
        break;
    }
  }

  private static void onMessage(
      Context context, SharedPreferences prefs, String sender, byte[] body) throws Exception {
    byte[] plain;
    try {
      plain = Keys.SENDERS.open(prefs, body);
    } catch (javax.crypto.AEADBadTagException e) {
      plain = null;
    }
    // Not for this phone's key: anyone who learns an address can post to it.
    if (plain == null) return;

    JSONObject opener = opener(context);
    String[] message = null;
    if (opener != null) {
      message = open(opener.getString("secret"), new String(plain, StandardCharsets.UTF_8));
      if (message == null || !message[0].equals(sender)) return;
    }

    String id = hash(plain);
    List<String> seen = new ArrayList<>(Arrays.asList(prefs.getString("seen", "").split("\n")));
    if (seen.contains(id)) return;
    // Kept before anything else: once acknowledged, the push app has none.
    keep(context, id, plain);
    seen.add(id);
    while (seen.size() > SEEN) seen.remove(0);
    prefs.edit().putString("seen", String.join("\n", seen)).commit();

    if (PushBridge.alive) PushBridge.event("sender-message", "");
    if (message != null && !onScreen) show(context, opener, sender, message);
  }

  // By name: the class is in another addon.
  private static String[] open(String secret, String seal) throws Exception {
    return (String[])
        Class.forName("bare.foreground.service.android.Opened")
            .getMethod("seal", String.class, String.class)
            .invoke(null, secret, seal);
  }

  // --- Showing ---

  private static void show(Context context, JSONObject opener, String sender, String[] message)
      throws Exception {
    JSONObject known = opener.getJSONObject("names").optJSONObject(sender);
    // Anything but chat is the app's own business.
    if (known == null || Integer.parseInt(message[1]) != CHAT) return;
    String text = message[2].trim();
    if (text.isEmpty()) return;
    if (text.startsWith("/me ")) text = "* " + text.substring(4).trim();

    int id = known.getInt("id");
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    // With the lines it already shows, if it's still there.
    ArrayList<String> lines = new ArrayList<>();
    int count = 1;
    for (StatusBarNotification shown : manager.getActiveNotifications()) {
      Bundle extras = shown.getNotification().extras;
      if (shown.getId() != id || extras.getStringArrayList("ekho.lines") == null) continue;
      lines.addAll(extras.getStringArrayList("ekho.lines"));
      count += extras.getInt("ekho.count");
    }
    lines.add(shorten(text));
    while (lines.size() > LINES) lines.remove(0);

    Bundle extras = new Bundle();
    extras.putStringArrayList("ekho.lines", lines);
    extras.putInt("ekho.count", count);
    String title = known.getString("name") + (count > 1 ? " · " + count : "");
    Notification notification =
        PushBridge.builder(context, id, title, lines.get(lines.size() - 1), false)
            .setStyle(new Notification.BigTextStyle().bigText(String.join("\n", lines)))
            .addExtras(extras)
            .build();
    manager.notify(id, notification);
  }

  private static String shorten(String text) {
    if (text.codePointCount(0, text.length()) <= LONGEST) return text;
    return text.substring(0, text.offsetByCodePoints(0, LONGEST)) + "…";
  }

  // --- Files ---

  private static File openerFile(Context context) {
    return new File(context.getFilesDir(), "senders.json");
  }

  private static JSONObject opener(Context context) throws Exception {
    File file = openerFile(context);
    if (!file.exists()) return null;
    return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
  }

  // Named by when it came, so in order.
  private static void keep(Context context, String id, byte[] body) throws Exception {
    File directory = new File(context.getFilesDir(), "senders");
    directory.mkdirs();
    String name = String.format("%015d-%s", System.currentTimeMillis(), id.substring(0, 16));
    write(new File(directory, name), body);
    List<File> all = kept(context);
    for (int i = 0; i < all.size() - MOST; i++) all.get(i).delete();
  }

  private static List<File> kept(Context context) {
    File[] files = new File(context.getFilesDir(), "senders").listFiles();
    List<File> list = new ArrayList<>();
    if (files == null) return list;
    for (File file : files) if (!file.getName().endsWith(".tmp")) list.add(file);
    list.sort((a, b) -> a.getName().compareTo(b.getName()));
    return list;
  }

  // Whole or not at all, and on the disk for good.
  private static void write(File file, byte[] bytes) throws Exception {
    File tmp = new File(file.getPath() + ".tmp");
    try (FileOutputStream out = new FileOutputStream(tmp)) {
      out.write(bytes);
      out.getFD().sync();
    }
    if (!tmp.renameTo(file)) throw new java.io.IOException("couldn't save " + file.getName());
  }

  // --- Small things ---

  // Whether the app heard of it.
  private static boolean changed() {
    return PushBridge.alive && PushBridge.event("senders", "");
  }

  private static void acknowledge(
      Context context, SharedPreferences prefs, String sender, String token, Intent intent) {
    String id = intent.getStringExtra("id");
    if (id == null) return;
    PushBridge.ack(context, prefs.getString("distributor." + sender, null), token, id);
  }

  private static void forget(SharedPreferences prefs, String id) {
    SharedPreferences.Editor edit = prefs.edit();
    for (String field : new String[] {"token", "distributor", "endpoint", "status", "reason"}) {
      edit.remove(field + "." + id);
    }
    edit.commit();
  }

  private static List<String> ids(SharedPreferences prefs) {
    List<String> ids = new ArrayList<>();
    for (String key : prefs.getAll().keySet()) {
      if (key.startsWith("token.")) ids.add(key.substring("token.".length()));
    }
    return ids;
  }

  private static String find(SharedPreferences prefs, String token) {
    for (String id : ids(prefs)) {
      if (token.equals(prefs.getString("token." + id, null))) return id;
    }
    return null;
  }

  private static String hash(byte[] bytes) throws Exception {
    StringBuilder out = new StringBuilder();
    for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) {
      out.append(String.format("%02x", b));
    }
    return out.toString();
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }
}

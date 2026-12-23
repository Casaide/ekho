package bare.unifiedpush.android;

import android.app.Application;
import android.app.BroadcastOptions;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

// The app side of UnifiedPush (spec AND_3): registering with a push app (a
// distributor such as ntfy or Sunup), its endpoint, and the messages it
// delivers. Messages are Web Push (RFC 8291), decrypted here with a key kept
// in the Android Keystore, so a closed app can still show them: the app's
// own code may not be running when one arrives, so this posts the
// notification itself, and hands it to the app instead when it is.
public class PushBridge {
  static final String CONNECTOR = "org.unifiedpush.android.connector.";
  static final String DISTRIBUTOR = "org.unifiedpush.android.distributor.";
  private static final String PREFS = "bare.unifiedpush";
  private static final String CHANNEL = "messages";
  private static final String QUIET = "quiet";
  // The one notification all message requests share, as in the app.
  private static final int REQUESTS = 1;
  // Asks to open the app so notifications keep working.
  private static final int NOTICE = 0x7570;
  // Ids already shown, so a wake-up retried by the push app shows once.
  private static final int SEEN = 200;

  // Set while the app's code runs in this process and listens.
  static volatile boolean alive = false;

  static native void nativeOnEvent(String type, String json);

  // --- From the app ---

  // The app's code stopped: wake-ups are shown from here again.
  public static void stop() {
    alive = false;
    Senders.onScreen = false;
  }

  public static void init(Application app) {
    alive = true;
    channels(app);
    app.getSystemService(NotificationManager.class).cancel(NOTICE);
  }

  // The push apps installed, as JSON: [{ id, name }].
  public static String distributors(Context context) {
    PackageManager pm = context.getPackageManager();
    List<ResolveInfo> found =
        pm.queryBroadcastReceivers(new Intent(DISTRIBUTOR + "REGISTER"), 0);
    JSONArray list = new JSONArray();
    List<String> seen = new ArrayList<>();
    for (ResolveInfo info : found) {
      String id = info.activityInfo.packageName;
      if (seen.contains(id) || id.equals(context.getPackageName())) continue;
      seen.add(id);
      try {
        list.put(new JSONObject().put("id", id).put("name", info.loadLabel(pm).toString()));
      } catch (Exception e) {
        // Not possible with strings.
      }
    }
    return list.toString();
  }

  // Register with `distributor`, for pushes signed with `vapid` (the
  // sender's public key, base64url). Keeps the token and keys of an earlier
  // registration, so the endpoint stays the same.
  public static void register(Context context, String distributor, String vapid, String about)
      throws Exception {
    SharedPreferences prefs = prefs(context);
    String token = prefs.getString("token", null);
    String before = prefs.getString("distributor", null);
    if (token != null && before != null && !distributor.equals(before)) {
      // Moving to another push app: the old one stops.
      end(context, before, token);
      token = null;
      // Its endpoint is no use any more: the new app gives its own.
      prefs.edit().remove("endpoint").putString("status", "none").apply();
    }
    if (token == null) token = UUID.randomUUID().toString();
    keys(context);
    prefs.edit().putString("token", token).putString("distributor", distributor).apply();
    ask(context, distributor, token, vapid, about);
  }

  static void ask(Context context, String distributor, String token, String vapid, String about) {
    Intent intent =
        new Intent(DISTRIBUTOR + "REGISTER")
            .setPackage(distributor)
            // One just installed and never opened is stopped, and would
            // otherwise not hear this.
            .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
            .putExtra("token", token)
            .putExtra("message", about)
            .putExtra("vapid", vapid)
            // For push apps on the spec before this one (AND_2), as ntfy was
            // up to 1.21.0 and as phones ship it built in: without this they
            // never answer.
            .putExtra("application", context.getPackageName())
            .putExtra("pi", identity(context));
    broadcast(context, intent);
  }

  static void end(Context context, String distributor, String token) {
    broadcast(
        context,
        new Intent(DISTRIBUTOR + "UNREGISTER")
            .setPackage(distributor)
            .putExtra("token", token)
            .putExtra("pi", identity(context)));
  }

  // Unregister, and forget the keys: a new registration gets new ones. The
  // app's conversations are kept, as it says them only when they change, and
  // what was shown, as it may come again by the new way.
  public static void unregister(Context context) throws Exception {
    SharedPreferences prefs = prefs(context);
    String token = prefs.getString("token", null);
    String distributor = prefs.getString("distributor", null);
    if (token != null && distributor != null) end(context, distributor, token);
    String force = prefs.getString("force", null);
    String conversations = prefs.getString("conversations", null);
    String seen = prefs.getString("seen", null);
    prefs
        .edit()
        .clear()
        .putString("force", force)
        .putString("conversations", conversations)
        .putString("seen", seen)
        .commit();
    Keys.KEEPER.forget();
  }

  // Where things stand, as JSON: { distributor, endpoint, p256dh, auth,
  // status } (status: none, registering, on, failed, gone). A null one is left
  // out, as JSONObject does; state.js puts it back.
  public static String state(Context context) throws Exception {
    SharedPreferences prefs = prefs(context);
    JSONObject state = new JSONObject();
    state.put("distributor", prefs.getString("distributor", null));
    state.put("endpoint", prefs.getString("endpoint", null));
    state.put("status", prefs.getString("status", "none"));
    state.put("reason", prefs.getString("reason", null));
    if (prefs.getString("token", null) != null) {
      state.put("p256dh", b64(WebPush.point(keys(context))));
      state.put("auth", prefs.getString("auth", null));
    }
    return state.toString();
  }

  // Conversations as the app knows them, for notifications shown while it's
  // closed: { address: { id, name } }, `id` the notification the app uses
  // for it, so opening it in the app clears the one shown from here.
  public static void setConversations(Context context, String json) {
    prefs(context).edit().putString("conversations", json).apply();
  }

  // The senders with an address each (Senders), for the app.

  public static void addSender(
      Context context, String id, String distributor, String vapid, String about)
      throws Exception {
    Senders.add(context, id, distributor, vapid, about);
  }

  public static void removeSender(Context context, String id) {
    Senders.remove(context, id);
  }

  public static String senders(Context context) throws Exception {
    return Senders.state(context);
  }

  public static void setOpener(Context context, String json) throws Exception {
    Senders.setOpener(context, json);
  }

  public static String waiting(Context context) throws Exception {
    return Senders.waiting(context);
  }

  public static void taken(Context context, String names) throws Exception {
    Senders.taken(context, names);
  }

  // `on` while the app is in front ("" for not): then it shows what comes.
  public static void setOnScreen(Context context, String on) {
    Senders.onScreen = !on.isEmpty();
  }

  // --- From the push app (PushReceiver) ---

  static void onEndpoint(Context context, String token, String endpoint, String id) {
    SharedPreferences prefs = prefs(context);
    if (!ours(prefs, token)) return;
    if (id != null) ack(context, distributor(prefs), token, id);
    String before = prefs.getString("endpoint", null);
    prefs.edit().putString("endpoint", endpoint).putString("status", "on").remove("reason").apply();
    if (alive) event("endpoint", endpoint);
    // A new endpoint the always-on device doesn't know yet: only the app can
    // tell it, once it runs.
    else if (before != null && !before.equals(endpoint)) notice(context);
  }

  static void onFailed(Context context, String token, String reason) {
    SharedPreferences prefs = prefs(context);
    if (!ours(prefs, token)) return;
    prefs.edit().putString("status", "failed").putString("reason", reason).apply();
    if (alive) event("failed", reason == null ? "" : reason);
  }

  static void onUnregistered(Context context, String token) {
    SharedPreferences prefs = prefs(context);
    if (!ours(prefs, token)) return;
    prefs.edit().putString("status", "gone").remove("endpoint").apply();
    if (alive) event("unregistered", "");
    else notice(context);
  }

  static void onMessage(Context context, String token, byte[] body, String id) {
    SharedPreferences prefs = prefs(context);
    if (!ours(prefs, token)) return;
    byte[] plain = null;
    try {
      plain = decrypt(context, body);
    } catch (Exception e) {
      // Not for this key and secret: anyone who learns the endpoint can post
      // to it, so it's dropped without a word.
    }
    if (plain != null) {
      try {
        show(context, new JSONObject(new String(plain, StandardCharsets.UTF_8)));
      } catch (Exception e) {
        // Not a wake-up this app understands.
      }
    }
    if (id != null) ack(context, distributor(prefs), token, id);
  }

  // A registration of ours: its token, with a key made for it. ekho 0.54
  // saved the token before the key, and its registrations are left alone
  // (the push app's messages to them dropped) until the user turns this on.
  private static boolean ours(SharedPreferences prefs, String token) {
    return token.equals(prefs.getString("token", null)) && prefs.getString("key", null) != null;
  }

  // --- Showing ---

  private static void show(Context context, JSONObject wake) throws Exception {
    String id = wake.getString("id");
    if (!fresh(context, id)) return;
    if (alive && event("wake", wake.toString())) return;
    String address = wake.getString("conversation");
    JSONObject conversations = new JSONObject(prefs(context).getString("conversations", "{}"));
    JSONObject known = conversations.optJSONObject(address);
    boolean quiet = wake.optBoolean("quiet", false);
    boolean channel = wake.optBoolean("channel", false);
    int count = wake.optInt("count", 1);
    String from = wake.optString("from", "");
    String text = wake.optString("text", "");
    String name = known != null ? known.optString("name", address) : label(address);

    int notification;
    String title;
    String body;
    if (quiet) {
      notification = REQUESTS;
      title = "message request";
      body = from + ": " + text;
    } else {
      notification = known != null ? known.getInt("id") : hash(address);
      title = (channel ? from + " in " + name : name) + (count > 1 ? " · " + count : "");
      body = text;
    }
    post(context, notification, title, body, quiet);
  }

  private static void post(Context context, int id, String title, String body, boolean quiet) {
    Notification notification =
        builder(context, id, title, body, quiet)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .build();
    context.getSystemService(NotificationManager.class).notify(id, notification);
  }

  static Notification.Builder builder(
      Context context, int id, String title, String body, boolean quiet) {
    channels(context);
    // As a notification of the app's own opens it, at its conversation: they
    // have the same ids (bare-notifications-android).
    Intent tap =
        new Intent()
            .setClassName(context, "bare.notifications.android.OpenActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("id", id);
    PendingIntent open =
        PendingIntent.getActivity(
            context, id, tap, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    return new Notification.Builder(context, quiet ? QUIET : CHANNEL)
        .setSmallIcon(icon(context))
        .setContentTitle(title)
        .setContentText(body)
        .setCategory(Notification.CATEGORY_MESSAGE)
        .setAutoCancel(true)
        .setContentIntent(open);
  }

  static void notice(Context context) {
    post(
        context,
        NOTICE,
        "open ekho to keep notifications working",
        "Your push app changed how it reaches this phone.",
        true);
  }

  // The same channels the app's notifications use.
  private static void channels(Context context) {
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(CHANNEL, "Messages", NotificationManager.IMPORTANCE_HIGH));
    }
    if (manager.getNotificationChannel(QUIET) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(QUIET, "Quiet", NotificationManager.IMPORTANCE_LOW));
    }
  }

  static int icon(Context context) {
    int id =
        context
            .getResources()
            .getIdentifier("ic_notification", "drawable", context.getPackageName());
    return id != 0 ? id : context.getApplicationInfo().icon;
  }

  // An address the app hasn't named, as it would show it: `irc:#mesh` as
  // `#mesh`.
  private static String label(String address) {
    int colon = address.indexOf(':');
    return colon == -1 ? address : address.substring(colon + 1);
  }

  // A conversation's notification id when the app hasn't said one: the same
  // hash the app uses (FNV-1a, 32 bits), kept above the app's fixed ones.
  static int hash(String text) {
    int h = 0x811c9dc5;
    byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
    for (byte b : bytes) {
      h ^= (b & 0xff);
      h *= 0x01000193;
    }
    return 16 + ((h >>> 1) % 1_000_000_000);
  }

  private static boolean fresh(Context context, String id) {
    SharedPreferences prefs = prefs(context);
    synchronized (PushBridge.class) {
      List<String> seen =
          new ArrayList<>(Arrays.asList(prefs.getString("seen", "").split("\n")));
      if (seen.contains(id)) return false;
      seen.add(id);
      while (seen.size() > SEEN) seen.remove(0);
      prefs.edit().putString("seen", String.join("\n", seen)).apply();
      return true;
    }
  }

  // --- Talking to the push app ---

  private static String distributor(SharedPreferences prefs) {
    return prefs.getString("distributor", null);
  }

  static void ack(Context context, String distributor, String token, String id) {
    if (distributor == null) return;
    Intent intent =
        new Intent(DISTRIBUTOR + "MESSAGE_ACK")
            .setPackage(distributor)
            .putExtra("token", token)
            .putExtra("id", id);
    context.sendBroadcast(intent);
  }

  // Which app is asking: a PendingIntent the push app reads the package of,
  // and on Android 14 the sender's identity shared with the broadcast.
  private static PendingIntent identity(Context context) {
    return PendingIntent.getBroadcast(
        context, 0, new Intent("org.unifiedpush.dummy_app"), PendingIntent.FLAG_IMMUTABLE);
  }

  private static void broadcast(Context context, Intent intent) {
    if (Build.VERSION.SDK_INT >= 34) {
      BroadcastOptions options = BroadcastOptions.makeBasic();
      options.setShareIdentityEnabled(true);
      context.sendBroadcast(intent, null, options.toBundle());
    } else {
      context.sendBroadcast(intent);
    }
  }

  // --- Web Push (RFC 8291) ---

  // The device's key and auth secret (Keys: in the Keystore where this
  // phone allows it).
  private static PublicKey keys(Context context) throws Exception {
    return Keys.KEEPER.publicKey(prefs(context));
  }

  static byte[] decrypt(Context context, byte[] body) throws Exception {
    return Keys.KEEPER.open(prefs(context), body);
  }

  static String b64(byte[] bytes) {
    return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
  }

  static byte[] unb64(String text) {
    return Base64.decode(text, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  static boolean event(String type, String json) {
    try {
      nativeOnEvent(type, json);
      return true;
    } catch (UnsatisfiedLinkError e) {
      // The app's code isn't loaded in this process after all.
      alive = false;
      return false;
    }
  }
}

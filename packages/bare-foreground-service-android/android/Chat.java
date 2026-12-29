package bare.foreground.service.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import java.util.Iterator;
import org.json.JSONObject;

// A contact's notification while ekho is closed, the same as ekho's own
// (bare-notifications-android): its channel, its id and, for someone met, their
// conversation. What the user chose for those in Android's settings, such as
// letting them through Do Not Disturb, then holds either way.
final class Chat {
  // NotificationsBridge.CHANNEL, by the name ekho gives it.
  static final String CHANNEL = "messages";

  // On what's told here, to know it from ekho's own under the same id.
  private static final String OURS = "ekho.closed";

  private Chat() {}

  // `as`: { person, picture }, or null for a plain one.
  static void show(Context context, int id, Told.Talk talk, JSONObject as) {
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(
          new NotificationChannel(CHANNEL, "Messages", NotificationManager.IMPORTANCE_HIGH));
    }
    Bundle ours = new Bundle();
    ours.putBoolean(OURS, true);
    Notification.Builder builder =
        new Notification.Builder(context, CHANNEL)
            .setSmallIcon(ServiceBridge.icon(context))
            .setContentTitle(talk.name)
            .setContentText(talk.lines.peekLast())
            .setNumber(talk.messages)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .addExtras(ours)
            .setContentIntent(open(context, id, talk.from));

    String key = as == null || as.isNull("person") ? "" : as.optString("person");
    if (key.isEmpty()) {
      Notification.InboxStyle style = new Notification.InboxStyle();
      for (String line : talk.lines) style.addLine(line);
      if (talk.messages > talk.lines.size()) style.setSummaryText(talk.messages + " new messages");
      builder.setStyle(style);
    } else {
      Icon face = as.isNull("picture") ? null : face(as.optString("picture"));
      Person person = new Person.Builder().setKey(key).setName(talk.name).setIcon(face).build();
      shortcut(context, key, talk.name, person, face);
      Notification.MessagingStyle style =
          new Notification.MessagingStyle(new Person.Builder().setName("you").build());
      Iterator<Long> times = talk.times.iterator();
      for (String line : talk.lines) style.addMessage(line, times.next(), person);
      builder.setStyle(style).setShortcutId(key);
    }
    manager.notify(id, builder.build());
  }

  // Takes away all that was told here, by an earlier run of the listener too.
  static void clear(NotificationManager manager) {
    for (StatusBarNotification shown : manager.getActiveNotifications()) {
      if (shown.getNotification().extras.getBoolean(OURS)) manager.cancel(shown.getId());
    }
  }

  // Opens ekho at their chat, as a link does (bare-open-url-android), which
  // works whether or not ekho runs.
  private static PendingIntent open(Context context, int id, String from) {
    Intent intent =
        new Intent(Intent.ACTION_VIEW, Uri.parse("anypath://chat/" + from))
            .setClassName(context, "bare.open.url.android.LinkActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    return PendingIntent.getActivity(
        context, id, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  // Android lists a conversation only with a long-lived shortcut for it. One
  // it won't take costs only that, never the notification.
  private static void shortcut(
      Context context, String key, String name, Person person, Icon face) {
    try {
      ShortcutManager shortcuts = context.getSystemService(ShortcutManager.class);
      // Offered in the share menu (bare-files-android): kept as it is there.
      for (ShortcutInfo shortcut : shortcuts.getDynamicShortcuts()) {
        if (!shortcut.getId().equals(key) || shortcut.getCategories() == null) continue;
        if (shortcut.getCategories().isEmpty()) continue;
        shortcuts.reportShortcutUsed(key);
        return;
      }
      Intent launch =
          context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
      ShortcutInfo.Builder builder =
          new ShortcutInfo.Builder(context, key)
              .setShortLabel(name)
              .setLongLived(true)
              .setPerson(person)
              .setIntent(launch.setAction(Intent.ACTION_VIEW));
      if (face != null) builder.setIcon(face);
      shortcuts.pushDynamicShortcut(builder.build());
    } catch (RuntimeException e) {
      Log.w(Relay.TAG, "shortcut: " + e);
    }
  }

  // Null for one that won't load: it never stops the message.
  private static Icon face(String picture) {
    try {
      Bitmap bitmap = BitmapFactory.decodeFile(picture);
      return bitmap == null ? null : Icon.createWithBitmap(bitmap);
    } catch (RuntimeException | OutOfMemoryError e) {
      return null;
    }
  }
}

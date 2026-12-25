package bare.notifications.android;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class NotificationsBridge {
  private static final String CHANNEL = "messages";
  // Quiet ones, as message requests: no sound, no vibration, no pop-up.
  private static final String QUIET = "quiet";
  private static final String PERMISSION = "android.permission.POST_NOTIFICATIONS";
  // Context.RECEIVER_NOT_EXPORTED, API 33.
  private static final int RECEIVER_NOT_EXPORTED = 4;

  private static final Handler main = new Handler(Looper.getMainLooper());

  private static Application app;
  private static NotificationManager manager;
  private static String dismissAction;

  // Shown and not yet gone, in order; and those swiped away.
  private static final List<Integer> shown = new ArrayList<>();
  private static final Set<Integer> dismissed = new HashSet<>();
  // The channel each was shown in: blocking it takes them away untapped.
  private static final Map<Integer, String> channels = new HashMap<>();

  static native void nativeOnOpen(int id);

  static native void nativeOnPermission(boolean granted);

  public static void init(Application a, String channelName) {
    app = a;
    manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
    manager.createNotificationChannel(
        new NotificationChannel(CHANNEL, channelName, NotificationManager.IMPORTANCE_HIGH));
    manager.createNotificationChannel(
        new NotificationChannel(QUIET, "Quiet", NotificationManager.IMPORTANCE_LOW));

    dismissAction = app.getPackageName() + ".bare.notifications.DISMISS";
    app.registerReceiver(
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context context, Intent intent) {
            synchronized (shown) {
              dismissed.add(intent.getIntExtra("id", 0));
            }
          }
        },
        new IntentFilter(dismissAction),
        RECEIVER_NOT_EXPORTED);

    app.registerActivityLifecycleCallbacks(
        new Application.ActivityLifecycleCallbacks() {
          @Override
          public void onActivityCreated(Activity a, Bundle b) {
            if (!(a instanceof OpenActivity)) over.add(a);
          }

          @Override
          public void onActivityStarted(Activity a) {}

          @Override
          public void onActivityResumed(Activity a) {
            // On its way to the app, which isn't in front yet.
            if (a instanceof OpenActivity) return;
            opened();
            // An ask that came while ekho was off screen: Android doesn't
            // start an activity for an app in the background.
            if (waiting != null && !(a instanceof AskActivity)) {
              String[] names = waiting;
              waiting = null;
              ask(names);
            }
          }

          @Override
          public void onActivityPaused(Activity a) {
            main.removeCallbacks(gone);
          }

          @Override
          public void onActivityStopped(Activity a) {}

          @Override
          public void onActivitySaveInstanceState(Activity a, Bundle b) {}

          @Override
          public void onActivityDestroyed(Activity a) {
            over.remove(a);
          }
        });

    // Started by a tap: the app's activity was up before this was listening.
    main.post(
        () -> {
          if (tapped != -1) opened();
        });
  }

  // `names`: runtime permissions, comma separated; true if all are granted.
  public static boolean granted(String names) {
    return granted(names.split(","));
  }

  private static boolean granted(String[] names) {
    for (String name : names) {
      if (app.checkSelfPermission(name) != PackageManager.PERMISSION_GRANTED) return false;
    }
    return true;
  }

  // Ask for the permissions, through an invisible activity of our own. The
  // answer (all granted or not) arrives as nativeOnPermission once the dialog
  // closes. Off screen, it waits until ekho is opened again.
  public static void request(String names) {
    main.post(
        () -> {
          String[] asking = names.split(",");
          if (granted(asking)) {
            nativeOnPermission(true);
            return;
          }
          ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
          ActivityManager.getMyMemoryState(info);
          if (info.importance > ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
            if (waiting != null) {
              // One ask at a time: the one before it is answered no.
              nativeOnPermission(false);
            }
            waiting = asking;
            return;
          }
          ask(asking);
        });
  }

  private static String[] waiting = null;

  private static void ask(String[] names) {
    try {
      Intent intent = new Intent(app, AskActivity.class);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      intent.putExtra("names", names);
      app.startActivity(intent);
    } catch (RuntimeException e) {
      nativeOnPermission(false);
    }
  }

  static void answer(boolean granted) {
    nativeOnPermission(granted);
  }

  // With a person (`key` not empty), a conversation notification: Android
  // lists it under Conversations, and the user can make it a priority one,
  // which Do Not Disturb can let through. That needs a long-lived shortcut
  // for the conversation, with the person on it. `picture`: an image file of
  // them, or empty.
  public static void show(
      int id,
      String title,
      String body,
      boolean quiet,
      String key,
      String name,
      String picture) {
    Intent launch = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);

    Intent dismiss = new Intent(dismissAction).setPackage(app.getPackageName()).putExtra("id", id);
    PendingIntent gone =
        PendingIntent.getBroadcast(
            app, id, dismiss, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

    Notification.Builder builder =
        new Notification.Builder(app, quiet ? QUIET : CHANNEL)
            .setSmallIcon(icon(app))
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setOnlyAlertOnce(quiet)
            .setContentIntent(OpenActivity.of(app, id))
            .setDeleteIntent(gone);

    if (key.isEmpty()) {
      builder.setStyle(new Notification.BigTextStyle().bigText(body));
    } else {
      Icon face = face(picture);
      Person person = new Person.Builder().setKey(key).setName(name).setIcon(face).build();
      conversation(key, name, person, face, launch);
      Person me = new Person.Builder().setName("you").build();
      builder
          .setStyle(
              new Notification.MessagingStyle(me)
                  .addMessage(body, System.currentTimeMillis(), person))
          .setShortcutId(key);
    }
    Notification notification = builder.build();

    synchronized (shown) {
      shown.remove(Integer.valueOf(id));
      // Blocked by the user, it's never there, which isn't having been tapped.
      String channel = quiet ? QUIET : CHANNEL;
      if (allowed(channel)) shown.add(id);
      channels.put(id, channel);
      dismissed.remove(id);
    }
    manager.notify(id, notification);
  }

  private static boolean allowed(String channel) {
    if (!manager.areNotificationsEnabled()) return false;
    NotificationChannel in = manager.getNotificationChannel(channel);
    return in != null && in.getImportance() != NotificationManager.IMPORTANCE_NONE;
  }

  // Their picture, or null: one that won't load never stops the message.
  private static Icon face(String picture) {
    if (picture.isEmpty()) return null;
    try {
      Bitmap bitmap = BitmapFactory.decodeFile(picture);
      return bitmap == null ? null : Icon.createWithBitmap(bitmap);
    } catch (RuntimeException | OutOfMemoryError e) {
      return null;
    }
  }

  // The conversation's shortcut, pushed again with each message so Android
  // ranks it by how recent it is.
  private static void conversation(String key, String name, Person person, Icon face, Intent launch) {
    ShortcutManager shortcuts = app.getSystemService(ShortcutManager.class);
    Intent intent = new Intent(launch).setAction(Intent.ACTION_VIEW);
    ShortcutInfo.Builder builder =
        new ShortcutInfo.Builder(app, key)
            .setShortLabel(name)
            .setLongLived(true)
            .setPerson(person)
            .setIntent(intent);
    if (face != null) builder.setIcon(face);
    shortcuts.pushDynamicShortcut(builder.build());
  }

  public static void cancel(int id) {
    synchronized (shown) {
      shown.remove(Integer.valueOf(id));
    }
    manager.cancel(id);
  }

  public static void cancelAll() {
    synchronized (shown) {
      shown.clear();
    }
    manager.cancelAll();
  }

  // The app's own small icon if it has one (res/drawable/ic_notification),
  // else its launcher icon.
  static int icon(Context context) {
    int id =
        context
            .getResources()
            .getIdentifier("ic_notification", "drawable", context.getPackageName());
    return id != 0 ? id : context.getApplicationInfo().icon;
  }

  // The one tapped, kept until the app is there to hear of it.
  private static int tapped = -1;
  private static final Runnable gone = NotificationsBridge::gone;

  // Activities begun since the app's own, which was there before this
  // listened, and still open: a picker or a question over it.
  private static final Set<Activity> over = new HashSet<>();

  // Running, with only its own screen there.
  static boolean alone() {
    return app != null && over.isEmpty();
  }

  // Said, before the app is in front, that one was: what's gone by then is
  // that one, not to be guessed at.
  private static boolean said = false;

  static void tapped(int id) {
    tapped = id;
    // Running already: it hears now, so what's tapped is drawn before the app
    // comes to the front, not after.
    if (app != null) said = tell();
  }

  // The one that started the app, once, or -1.
  public static synchronized int taken() {
    int id = tapped;
    tapped = -1;
    if (id != -1) forget(id);
    return id;
  }

  private static boolean tell() {
    int id = taken();
    if (id == -1) return false;
    nativeOnOpen(id);
    return true;
  }

  private static void forget(int id) {
    synchronized (shown) {
      shown.remove(Integer.valueOf(id));
    }
  }

  // Back in front, or started, by a tap: which one was tapped.
  private static void opened() {
    boolean told = tell() || said;
    said = false;
    main.removeCallbacks(gone);
    // Android's own line for several, folded, only opens the app: they go
    // with it, a moment later.
    if (!told) main.postDelayed(gone, 500);
  }

  // Of those gone since, and not swiped away, the latest.
  private static void gone() {
    Set<Integer> active = new HashSet<>();
    for (StatusBarNotification n : manager.getActiveNotifications()) active.add(n.getId());

    int latest = -1;
    synchronized (shown) {
      for (int i = shown.size() - 1; i >= 0; i--) {
        int id = shown.get(i);
        if (active.contains(id)) continue;
        boolean untapped = dismissed.contains(id) || !allowed(channels.get(id));
        if (latest == -1 && !untapped) latest = id;
        shown.remove(i);
      }
      dismissed.clear();
    }
    if (latest != -1) nativeOnOpen(latest);
  }
}

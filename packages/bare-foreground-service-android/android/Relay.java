package bare.foreground.service.android;

import android.os.SystemClock;
import android.util.Log;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

// One Nostr relay the listener keeps a subscription on: gift wraps (kind
// 1059) tagged with the person's public key, nothing else. It never sees
// who wrote or what: those are sealed inside, for ekho to open.
final class Relay implements Runnable {
  interface Listener {
    // `quiet`: from the relay's stored backlog the first time ever, which
    // ekho has already shown.
    void onWrap(Relay relay, String id, boolean quiet);

    // Taken already, from this relay or another.
    boolean known(String id);
  }

  static final String TAG = "ekho-listen";
  static final int CONNECT_TIMEOUT = 15_000;
  // How far back a gift wrap's time may be put: NIP-59 randomises it up to
  // two days into the past, so a fresh message can look that old.
  static final long BACK = 2 * 86_400 + 3_600;
  private static final long[] RETRY = {5_000, 15_000, 60_000, 300_000};

  final String url;
  private final String pub;
  private final Listener listener;
  private final boolean firstRun;

  private volatile WebSocket socket;
  private volatile boolean stopped = false;
  // A relay that wants a sign-in to read: skipped, as the listener holds no
  // key to sign with.
  volatile boolean refused = false;
  // The socket the last ping went to, and whether its pong came.
  private volatile WebSocket pinged = null;
  private volatile boolean ponged = false;
  private volatile int attempt = 0;
  // Stored ones in on this connection (`caughtUp`), or on any (`everCaughtUp`).
  private boolean caughtUp = false;
  private boolean everCaughtUp = false;
  private boolean ignoring = false;
  // Whether this connection got to its stored events' end: one that drops
  // before it isn't a good one, and the waits between tries grow.
  private volatile boolean through = false;
  // How long a connection lasts to count as good without that.
  private static final long LASTED = 60_000;
  private long opened = 0;
  private static final java.util.regex.Pattern HEX64 =
      java.util.regex.Pattern.compile("[0-9a-f]{64}");
  // New wraps a minute, at most: once this connection's stored ones are in,
  // and while they come. More is ignored until the minute ends.
  static final int FLOOD = 60;
  static final int BACKLOG = 500;
  private long minute = 0;
  private int count = 0;
  private final Object waiting = new Object();

  Relay(String url, String pub, boolean firstRun, Listener listener) {
    this.url = url;
    this.pub = pub;
    this.firstRun = firstRun;
    this.listener = listener;
  }

  void start() {
    Thread thread = new Thread(this, "listen " + url);
    thread.setDaemon(true);
    thread.start();
  }

  boolean open() {
    return socket != null;
  }

  @Override
  public void run() {
    while (!stopped && !refused) {
      try {
        WebSocket fresh = WebSocket.open(url, CONNECT_TIMEOUT);
        // Stopped while it connected: nothing of it wanted now.
        if (stopped) {
          fresh.close();
          break;
        }
        socket = fresh;
        through = false;
        caughtUp = false;
        opened = SystemClock.elapsedRealtime();
        subscribe();
        socket.read(
            new WebSocket.Listener() {
              @Override
              public void onText(String text) {
                handle(text);
              }

              @Override
              public void onPong() {
                if (pinged == socket) ponged = true;
              }
            });
      } catch (Throwable e) {
        if (!stopped) Log.i(TAG, url + ": " + e.getMessage());
      }
      if (through || (opened != 0 && SystemClock.elapsedRealtime() - opened > LASTED)) attempt = 0;
      opened = 0;
      WebSocket gone = socket;
      socket = null;
      if (gone != null) gone.close();
      if (stopped || refused) break;
      long wait = RETRY[Math.min(attempt++, RETRY.length - 1)];
      synchronized (waiting) {
        try {
          waiting.wait(wait);
        } catch (InterruptedException e) {
          return;
        }
      }
    }
  }

  private void subscribe() throws IOException {
    try {
      JSONObject filter =
          new JSONObject()
              .put("kinds", new JSONArray().put(1059))
              .put("#p", new JSONArray().put(pub))
              .put("since", System.currentTimeMillis() / 1000 - BACK);
      socket.send(new JSONArray().put("REQ").put("ekho").put(filter).toString());
    } catch (org.json.JSONException e) {
      throw new IOException(e);
    }
  }

  private void handle(String text) {
    if (stopped) return;
    try {
      JSONArray message = new JSONArray(text);
      String type = message.getString(0);
      if ("EVENT".equals(type)) {
        JSONObject event = message.getJSONObject(2);
        if (event.optInt("kind") != 1059 || !tagged(event) || data(event)) return;
        String id = event.getString("id");
        if (!HEX64.matcher(id).matches()) return;
        if (listener.known(id) || flooding()) return;
        listener.onWrap(this, id, firstRun && !everCaughtUp);
      } else if ("EOSE".equals(type)) {
        caughtUp = true;
        everCaughtUp = true;
        through = true;
      } else if ("CLOSED".equals(type)) {
        String why = message.optString(2, "");
        Log.i(TAG, url + " closed the subscription: " + why);
          // Anything else (rate-limited, blocked, an error): tried again later,
        // further apart each time, as the connection didn't get through.
        if (why.startsWith("auth-required") || why.startsWith("restricted")) refused = true;
        through = false;
        WebSocket open = socket;
        if (open != null) open.close();
      }
    } catch (Throwable e) {
      // Not something we asked for.
    }
  }

  // Sealed data, not a message: ekho's own (a profile, a key notice) says
  // so outside the seal with the kind inside (`kind`). Chat (14) and files (15)
  // are messages; a wrap that says nothing may be either, and counts.
  private boolean data(JSONObject event) {
    JSONArray tags = event.optJSONArray("tags");
    if (tags == null) return false;
    for (int i = 0; i < tags.length(); i++) {
      JSONArray tag = tags.optJSONArray(i);
      if (tag == null || !"kind".equals(tag.optString(0))) continue;
      String kind = tag.optString(1);
      return !kind.equals("14") && !kind.equals("15");
    }
    return false;
  }

  // More new wraps a minute than anyone writes: the rest are ignored until
  // the minute ends, so a relay flooding us can't keep the phone awake. It
  // isn't dropped: any other relay of the person's still carries what's real,
  // and this one is listened to again next minute.
  private boolean flooding() {
    long now = SystemClock.elapsedRealtime();
    if (minute == 0 || now - minute > 60_000) {
      minute = now;
      count = 0;
      ignoring = false;
    }
    if (++count <= (caughtUp ? FLOOD : BACKLOG)) return false;
    if (!ignoring) Log.i(TAG, url + " sent too many in a minute, the rest ignored");
    ignoring = true;
    return true;
  }

  private boolean tagged(JSONObject event) {
    JSONArray tags = event.optJSONArray("tags");
    if (tags == null) return false;
    for (int i = 0; i < tags.length(); i++) {
      JSONArray tag = tags.optJSONArray(i);
      if (tag != null && "p".equals(tag.optString(0)) && pub.equals(tag.optString(1))) return true;
    }
    return false;
  }

  // Whether it still answers: a ping now, checked by `dropIfStale` a little
  // later. Written on a thread of its own: a write can block for as long as
  // a relay doesn't read, and the caller's thread serves every relay.
  void ping() {
    WebSocket open = socket;
    if (open == null) {
      retryNow();
      return;
    }
    ponged = false;
    pinged = open;
    Thread thread =
        new Thread(
            () -> {
              try {
                open.ping();
              } catch (Throwable e) {
                open.close();
              }
            },
            "ping " + url);
    thread.setDaemon(true);
    thread.start();
  }

  // Closed if the last ping got no pong, so it connects again at once.
  void dropIfStale() {
    WebSocket open = socket;
    if (open != null && pinged == open && !ponged) {
      Log.i(TAG, url + " didn't answer, connecting again");
      attempt = 0;
      open.close();
    }
  }

  void retryNow() {
    attempt = 0;
    synchronized (waiting) {
      waiting.notifyAll();
    }
  }

  void stop() {
    stopped = true;
    WebSocket open = socket;
    if (open != null) open.close();
    retryNow();
  }
}

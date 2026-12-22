package bare.foreground.service.android;

import android.os.SystemClock;
import android.util.Log;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

// One Nostr relay the listener keeps a subscription on: gift wraps (kind
// 1059) tagged with the person's public key, nothing else, handed to the
// listener to open. A wrap is known by a hash of its one-off key and its
// sealed bytes, not by the id it comes with, which nothing here checks: a
// broken copy has another key, so it can't silence the real one, and the
// same message written out again is known as the same.
final class Relay implements Runnable {
  interface Listener {
    // `quiet`: from the relay's stored backlog the first time ever, which
    // ekho has already shown.
    void onWrap(Relay relay, String key, JSONObject wrap, boolean quiet);

    // Taken already, from this relay or another, by `key`.
    boolean known(String key);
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
  private volatile boolean ignoring = false;
  // Whether this connection got to its stored events' end: one that drops
  // before it isn't a good one, and the waits between tries grow.
  private volatile boolean through = false;
  // How long a connection lasts to count as good without that.
  private static final long LASTED = 60_000;
  private long opened = 0;
  // New wraps a minute, at most: once this connection's stored ones are in,
  // and while they come. More is ignored until the minute ends.
  static final int FLOOD = 60;
  static final int BACKLOG = 500;
  private volatile long minute = 0;
  private int count = 0;
  private int stored = 0;
  // Asked again once already for this flood: not again until a connection
  // goes a minute with nothing ignored.
  private volatile boolean retried = false;
  // Wraps ignored for a flood: subscribed again to have them.
  private volatile boolean missed = false;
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
        if (event.optInt("kind") != 1059 || !tagged(event)) return;
        String key = Sealed.key(event);
        if (listener.known(key) || flooding()) return;
        listener.onWrap(this, key, event, firstRun && !everCaughtUp);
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

  // More new wraps a minute than anyone writes: the rest are ignored until
  // the minute ends, so a relay flooding us can't keep the phone awake. It
  // isn't dropped: any other relay of the person's still carries what's real.
  // Stored and live ones are counted apart, in a minute no reconnect starts
  // again. Live ones ignored are asked for once more after the minute
  // (`missed`), as the relay won't send them again by itself; ignored
  // stored ones aren't, or a relay holding more than we take would have us
  // asking again and again.
  private boolean flooding() {
    long now = SystemClock.elapsedRealtime();
    if (minute == 0 || now - minute > 60_000) {
      // A minute with nothing ignored, or a gap since the last: that flood
      // is over, and the next one may be asked for again.
      if (!ignoring || now - minute > 120_000) retried = false;
      minute = now;
      count = 0;
      stored = 0;
      ignoring = false;
    }
    if (caughtUp ? ++count <= FLOOD : ++stored <= BACKLOG) return false;
    if (!ignoring) Log.i(TAG, url + " sent too many in a minute, the rest ignored");
    ignoring = true;
    if (caughtUp && !retried) missed = true;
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
    // Some were ignored in a flood, and the minute is over: subscribed
    // again, since `since` brings them back and what's known is skipped.
    if (open != null && missed && SystemClock.elapsedRealtime() - minute > 60_000) {
      Log.i(TAG, url + ": asking again for what was ignored");
      missed = false;
      retried = true;
      open.close();
      return;
    }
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

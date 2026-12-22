package bare.foreground.service.android;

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
  volatile long pinged = 0;
  volatile long ponged = 0;
  private int attempt = 0;
  private boolean caughtUp = false;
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
        socket = WebSocket.open(url, CONNECT_TIMEOUT);
        attempt = 0;
        subscribe();
        socket.read(
            new WebSocket.Listener() {
              @Override
              public void onText(String text) {
                handle(text);
              }

              @Override
              public void onPong() {
                ponged = System.currentTimeMillis();
              }
            });
      } catch (Throwable e) {
        if (!stopped) Log.i(TAG, url + ": " + e.getMessage());
      }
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
    try {
      JSONArray message = new JSONArray(text);
      String type = message.getString(0);
      if ("EVENT".equals(type)) {
        JSONObject event = message.getJSONObject(2);
        if (event.optInt("kind") != 1059 || !tagged(event)) return;
        String id = event.getString("id");
        listener.onWrap(this, id, firstRun && !caughtUp);
      } else if ("EOSE".equals(type)) {
        caughtUp = true;
      } else if ("CLOSED".equals(type)) {
        String why = message.optString(2, "");
        Log.i(TAG, url + " closed the subscription: " + why);
        if (why.startsWith("auth-required") || why.startsWith("restricted")) refused = true;
        WebSocket open = socket;
        if (open != null) open.close();
      }
    } catch (Throwable e) {
      // Not something we asked for.
    }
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

  // Whether it still answers: a ping now, checked by `stale` a little later.
  void ping() {
    WebSocket open = socket;
    if (open == null) {
      retryNow();
      return;
    }
    pinged = System.currentTimeMillis();
    try {
      open.ping();
    } catch (IOException e) {
      open.close();
    }
  }

  // Closed if the last ping got no pong, so it connects again at once.
  void dropIfStale() {
    WebSocket open = socket;
    if (open != null && pinged > 0 && ponged < pinged) {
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

package bare.capabilities.android;

import android.app.Application;
import android.content.Context;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONObject;

// Between the service Boldly binds and the app's JS: each call goes to JS as
// an event and waits here for its answer. While the app's code isn't running
// in this process (Android started it only for the bind), every call is
// away, and the caller says so.
public class CapabilitiesBridge {
  // Set while the app's code runs and listens.
  static volatile boolean alive = false;

  private static final Map<String, Capabilities.Reply> waiting = new ConcurrentHashMap<>();
  private static final AtomicLong next = new AtomicLong();

  static native void nativeOnEvent(String type, String json);

  // --- From the app ---

  public static void init(Application app) {
    alive = true;
  }

  // The app's code stopped: what it was asked goes unanswered, so it's away.
  public static void stop() {
    alive = false;
    for (String id : waiting.keySet()) away(id);
  }

  public static void answer(Context context, String id, String json) {
    Capabilities.Reply reply = waiting.remove(id);
    if (reply != null) reply.result(json);
  }

  public static void fail(Context context, String id, String code, String text) {
    Capabilities.Reply reply = waiting.remove(id);
    if (reply != null) reply.error(code, text);
  }

  // Tells every caller watching `event` that it happened.
  public static void news(Context context, String event) {
    CapabilitiesService service = CapabilitiesService.current;
    if (service != null) service.tell(event);
  }

  // --- From the service ---

  static void call(String caller, String verb, String params, Capabilities.Reply reply) {
    if (!alive) {
      reply.error("away", "the app isn't running");
      return;
    }
    String id = Long.toString(next.incrementAndGet());
    String json;
    try {
      json =
          new JSONObject()
              .put("id", id)
              .put("caller", caller)
              .put("verb", verb)
              .put("params", new JSONObject(params))
              .toString();
    } catch (Exception e) {
      reply.error("failed", "params are not a JSON object");
      return;
    }
    waiting.put(id, reply);
    if (!alive) {
      // Stopped since: nobody will take it.
      away(id);
      return;
    }
    try {
      nativeOnEvent("call", json);
    } catch (Throwable e) {
      // The natives aren't registered: the app's code isn't here after all.
      away(id);
    }
  }

  private static void away(String id) {
    Capabilities.Reply reply = waiting.remove(id);
    if (reply != null) reply.error("away", "the app stopped");
  }
}

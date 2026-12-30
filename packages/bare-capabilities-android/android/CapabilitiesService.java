package bare.capabilities.android;

// What Boldly binds. Declared in the app's manifest with the action
// casa.cassidy.boldly.CAPABILITIES and its capabilities file as meta-data;
// every call goes to the app's JS through CapabilitiesBridge.
public class CapabilitiesService extends Capabilities {
  // The one bound now, for news from the app.
  static volatile CapabilitiesService current;

  @Override
  public void onCreate() {
    super.onCreate();
    current = this;
  }

  @Override
  public void onDestroy() {
    if (current == this) current = null;
    super.onDestroy();
  }

  @Override
  protected void call(String caller, String verb, String params, Reply reply) {
    CapabilitiesBridge.call(caller, verb, params, reply);
  }

  void tell(String event) {
    news(event);
  }
}

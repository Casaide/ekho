#include <assert.h>
#include <atomic>
#include <mutex>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string>

// Read on Java threads, released on the JS thread when it goes.
static std::atomic<js_threadsafe_function_t *> event_tsfn{NULL};
// Held while calling or releasing it: events come from other threads, also
// while the app is being torn down.
static std::mutex event_lock;
static jclass bridge_class_ref = NULL;

// An event from Java on its way to JS: both strings kept as UTF-16, so emoji
// survive (JNI's UTF-8 is modified UTF-8).
struct event_t {
  std::u16string type;
  std::u16string json;
};

static inline java_vm_t
get_jvm() {
  return java_vm_t::get_created().value();
}

static inline java_object_t<"android/app/Application">
get_application(JNIEnv *env) {
  auto cls = java_class_t<"android/app/ActivityThread">(env);
  auto current_app = cls.get_static_method<java_object_t<"android/app/Application">()>("currentApplication");
  return java_object_t<"android/app/Application">(env, current_app());
}

// FindClass uses the system class loader from non-main threads and won't find
// app DEX classes. Load via the app class loader instead.
static jclass
load_app_class(JNIEnv *jni, const char *name) {
  auto app = get_application(jni);

  jclass context_cls = jni->FindClass("android/content/Context");
  jmethodID get_cl = jni->GetMethodID(context_cls, "getClassLoader", "()Ljava/lang/ClassLoader;");
  jni->DeleteLocalRef(context_cls);

  jobject cl = jni->CallObjectMethod((jobject) app, get_cl);

  jclass cl_cls = jni->FindClass("java/lang/ClassLoader");
  jmethodID load_class = jni->GetMethodID(cl_cls, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;");
  jni->DeleteLocalRef(cl_cls);

  jstring jname = jni->NewStringUTF(name);
  jclass result = (jclass) jni->CallObjectMethod(cl, load_class, jname);
  jni->DeleteLocalRef(jname);
  jni->DeleteLocalRef(cl);
  if (jni->ExceptionCheck()) {
    jni->ExceptionClear();
    return NULL;
  }

  return result;
}

static jstring
to_jstring(js_env_t *env, JNIEnv *jni, js_value_t *value) {
  int err;

  size_t len;
  err = js_get_value_string_utf16le(env, value, NULL, 0, &len);
  assert(err == 0);

  utf16_t *str = (utf16_t *) malloc((len + 1) * sizeof(utf16_t));
  err = js_get_value_string_utf16le(env, value, str, len + 1, &len);
  assert(err == 0);

  jstring result = jni->NewString((const jchar *) str, (jsize) len);
  free(str);

  return result;
}

static std::u16string
from_jstring(JNIEnv *jni, jstring value) {
  if (value == NULL) return std::u16string();
  const jchar *chars = jni->GetStringChars(value, NULL);
  std::u16string result((const char16_t *) chars, jni->GetStringLength(value));
  jni->ReleaseStringChars(value, chars);
  return result;
}

static js_value_t *
to_js(js_env_t *env, const std::u16string &value) {
  js_value_t *result;
  int err = js_create_string_utf16le(env, (const utf16_t *) value.data(), value.size(), &result);
  assert(err == 0);
  return result;
}

static void
event_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  event_t *event = (event_t *) data;
  if (fn != NULL) {
    js_value_t *argv[2] = {to_js(env, event->type), to_js(env, event->json)};

    js_value_t *global;
    js_get_global(env, &global);

    js_value_t *result;
    js_call_function(env, global, fn, 2, argv, &result);
  }
  delete event;
}

static void
on_event_jni(JNIEnv *jni, jclass, jstring type, jstring json) {
  event_t *event = new event_t{from_jstring(jni, type), from_jstring(jni, json)};
  std::lock_guard<std::mutex> lock(event_lock);
  js_threadsafe_function_t *tsfn = event_tsfn.load();
  if (tsfn == NULL) {
    delete event;
    return;
  }
  if (js_call_threadsafe_function(tsfn, event, js_threadsafe_function_nonblocking) != 0) {
    delete event;
  }
}

#define WITH_JNI \
  auto jvm = get_jvm(); \
  auto maybe_env = jvm.get_env(); \
  auto guard = maybe_env.has_value() ? std::move(*maybe_env) : jvm.attach_current_thread(); \
  JNIEnv *jni = guard;

// A Java exception, cleared and thrown in JS instead: left pending, the next
// JNI call would abort the process.
static bool
rethrow(js_env_t *env, JNIEnv *jni) {
  jthrowable e = jni->ExceptionOccurred();
  if (e == NULL) return false;
  jni->ExceptionClear();

  jclass cls = jni->FindClass("java/lang/Throwable");
  jmethodID to_string = jni->GetMethodID(cls, "toString", "()Ljava/lang/String;");
  jstring message = (jstring) jni->CallObjectMethod(e, to_string);
  // toString itself failing must not leave one pending either.
  if (jni->ExceptionCheck()) {
    jni->ExceptionClear();
    message = NULL;
  }
  if (message == NULL) {
    js_throw_error(env, NULL, "push: a Java error");
  } else {
    const char *utf = jni->GetStringUTFChars(message, NULL);
    js_throw_error(env, NULL, utf);
    jni->ReleaseStringUTFChars(message, utf);
    jni->DeleteLocalRef(message);
  }
  jni->DeleteLocalRef(cls);
  jni->DeleteLocalRef(e);
  return true;
}

// The bridge class didn't load: every call says so in JS, rather than
// calling into Java with nothing.
static bool
missing(js_env_t *env) {
  if (bridge_class_ref != NULL) return false;
  js_throw_error(env, NULL, "push: the Java side is missing");
  return true;
}

static js_value_t *
undefined(js_env_t *env) {
  js_value_t *result;
  int err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

// A static method of the bridge taking the application first, then `argc`
// strings from JS, returning a string (`returns`) or nothing.
static js_value_t *
call(js_env_t *env, js_callback_info_t *info, const char *name, const char *sig, size_t argc, bool returns) {
  int err;

  js_value_t *argv[4];
  size_t given = argc;
  err = js_get_callback_info(env, info, &given, argv, NULL, NULL);
  assert(err == 0);

  if (missing(env)) return NULL;
  for (size_t i = 0; i < argc; i++) {
    js_value_type_t type;
    if (i >= given || js_typeof(env, argv[i], &type) != 0 || type != js_string) {
      js_throw_error(env, NULL, "push: expected a string");
      return NULL;
    }
  }

  WITH_JNI

  auto app = get_application(jni);
  jstring args[4] = {NULL, NULL, NULL, NULL};
  for (size_t i = 0; i < argc; i++) args[i] = to_jstring(env, jni, argv[i]);

  jvalue values[5];
  values[0].l = (jobject) app;
  for (size_t i = 0; i < 4; i++) values[i + 1].l = args[i];

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, name, sig);
  if (method == NULL) {
    for (size_t i = 0; i < argc; i++) jni->DeleteLocalRef(args[i]);
    rethrow(env, jni);
    return NULL;
  }
  jstring out = NULL;
  if (returns) {
    out = (jstring) jni->CallStaticObjectMethodA(bridge_class_ref, method, values);
  } else {
    jni->CallStaticVoidMethodA(bridge_class_ref, method, values);
  }
  for (size_t i = 0; i < argc; i++) jni->DeleteLocalRef(args[i]);
  if (rethrow(env, jni)) return NULL;

  if (!returns) return undefined(env);
  js_value_t *result = to_js(env, from_jstring(jni, out));
  jni->DeleteLocalRef(out);
  return result;
}

// The JS environment is going: wake-ups are shown from Java again, and the
// callback into JS is released.
static void
teardown(void *data) {
  WITH_JNI

  if (bridge_class_ref != NULL) {
    jmethodID stop = jni->GetStaticMethodID(bridge_class_ref, "stop", "()V");
    if (stop != NULL) jni->CallStaticVoidMethod(bridge_class_ref, stop);
    jni->ExceptionClear();
  }

  std::lock_guard<std::mutex> lock(event_lock);
  js_threadsafe_function_t *tsfn = event_tsfn.exchange(NULL);
  if (tsfn != NULL) js_release_threadsafe_function(tsfn, js_threadsafe_function_release);
}

// init(onevent)
static js_value_t *
bare_unifiedpush_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (event_tsfn != NULL) return undefined(env);
  if (missing(env)) return NULL;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  js_threadsafe_function_t *tsfn;
  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, event_cb, &tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, tsfn);
  assert(err == 0);
  event_tsfn.store(tsfn);

  err = js_add_teardown_callback(env, teardown, NULL);
  assert(err == 0);

  WITH_JNI

  auto app = get_application(jni);
  jmethodID init = jni->GetStaticMethodID(bridge_class_ref, "init", "(Landroid/app/Application;)V");
  if (init != NULL) jni->CallStaticVoidMethod(bridge_class_ref, init, (jobject) app);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_unifiedpush_android_distributors(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "distributors", "(Landroid/content/Context;)Ljava/lang/String;", 0, true);
}

// register(distributor, vapid, about)
static js_value_t *
bare_unifiedpush_android_register(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "register", "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V", 3, false);
}

static js_value_t *
bare_unifiedpush_android_unregister(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "unregister", "(Landroid/content/Context;)V", 0, false);
}

static js_value_t *
bare_unifiedpush_android_state(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "state", "(Landroid/content/Context;)Ljava/lang/String;", 0, true);
}

// setConversations(json)
static js_value_t *
bare_unifiedpush_android_set_conversations(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "setConversations", "(Landroid/content/Context;Ljava/lang/String;)V", 1, false);
}

// addSender(id, distributor, vapid, about)
static js_value_t *
bare_unifiedpush_android_add_sender(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "addSender", "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V", 4, false);
}

// removeSender(id)
static js_value_t *
bare_unifiedpush_android_remove_sender(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "removeSender", "(Landroid/content/Context;Ljava/lang/String;)V", 1, false);
}

static js_value_t *
bare_unifiedpush_android_senders(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "senders", "(Landroid/content/Context;)Ljava/lang/String;", 0, true);
}

// setOpener(json)
static js_value_t *
bare_unifiedpush_android_set_opener(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "setOpener", "(Landroid/content/Context;Ljava/lang/String;)V", 1, false);
}

static js_value_t *
bare_unifiedpush_android_waiting(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "waiting", "(Landroid/content/Context;)Ljava/lang/String;", 0, true);
}

// taken(names)
static js_value_t *
bare_unifiedpush_android_taken(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "taken", "(Landroid/content/Context;Ljava/lang/String;)V", 1, false);
}

// setOnScreen(on)
static js_value_t *
bare_unifiedpush_android_set_on_screen(js_env_t *env, js_callback_info_t *info) {
  return call(env, info, "setOnScreen", "(Landroid/content/Context;Ljava/lang/String;)V", 1, false);
}

static js_value_t *
bare_unifiedpush_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    // Not found, or natives that won't register: the calls say so in JS,
    // with nothing left pending.
    jclass bridge_class = load_app_class(jni, "bare.unifiedpush.android.PushBridge");
    if (bridge_class != NULL) {
      JNINativeMethod native_methods[] = {
        {"nativeOnEvent", "(Ljava/lang/String;Ljava/lang/String;)V", (void *) on_event_jni},
      };
      if (jni->RegisterNatives(bridge_class, native_methods, 1) == 0) {
        bridge_class_ref = (jclass) jni->NewGlobalRef(bridge_class);
      }
      jni->ExceptionClear();
      jni->DeleteLocalRef(bridge_class);
    }
  }

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("init", bare_unifiedpush_android_init)
  V("distributors", bare_unifiedpush_android_distributors)
  V("register", bare_unifiedpush_android_register)
  V("unregister", bare_unifiedpush_android_unregister)
  V("state", bare_unifiedpush_android_state)
  V("setConversations", bare_unifiedpush_android_set_conversations)
  V("addSender", bare_unifiedpush_android_add_sender)
  V("removeSender", bare_unifiedpush_android_remove_sender)
  V("senders", bare_unifiedpush_android_senders)
  V("setOpener", bare_unifiedpush_android_set_opener)
  V("waiting", bare_unifiedpush_android_waiting)
  V("taken", bare_unifiedpush_android_taken)
  V("setOnScreen", bare_unifiedpush_android_set_on_screen)
#undef V

  return exports;
}

BARE_MODULE(bare_unifiedpush_android, bare_unifiedpush_android_exports)

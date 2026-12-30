#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static jclass bridge_class_ref = NULL;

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

  return result;
}

// A JS string as a Java one, through UTF-16: NewStringUTF wants modified
// UTF-8, which emoji are not.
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

#define WITH_JNI \
  auto jvm = get_jvm(); \
  auto maybe_env = jvm.get_env(); \
  auto guard = maybe_env.has_value() ? std::move(*maybe_env) : jvm.attach_current_thread(); \
  JNIEnv *jni = guard;

// A Java exception, cleared and thrown in JS instead: left pending, the next
// JNI call would abort the process.
static void
rethrow(js_env_t *env, JNIEnv *jni) {
  jthrowable e = jni->ExceptionOccurred();
  if (e == NULL) return;
  jni->ExceptionClear();

  jclass cls = jni->FindClass("java/lang/Throwable");
  jmethodID to_string = jni->GetMethodID(cls, "toString", "()Ljava/lang/String;");
  jstring message = (jstring) jni->CallObjectMethod(e, to_string);
  const char *utf = jni->GetStringUTFChars(message, NULL);
  js_throw_error(env, NULL, utf);
  jni->ReleaseStringUTFChars(message, utf);
  jni->DeleteLocalRef(message);
  jni->DeleteLocalRef(cls);
  jni->DeleteLocalRef(e);
}

static js_value_t *
undefined(js_env_t *env) {
  js_value_t *result;
  int err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

// start(channelName, title, body, awake, stopped)
static js_value_t *
bare_foreground_service_android_start(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 5;
  js_value_t *argv[5];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  bool awake;
  err = js_get_value_bool(env, argv[3], &awake);
  assert(err == 0);

  js_value_type_t type;
  err = js_typeof(env, argv[4], &type);
  assert(err == 0);

  WITH_JNI

  jstring channel = to_jstring(env, jni, argv[0]);
  jstring title = to_jstring(env, jni, argv[1]);
  jstring body = to_jstring(env, jni, argv[2]);
  jstring stopped = type == js_string ? to_jstring(env, jni, argv[4]) : NULL;
  jmethodID start = jni->GetStaticMethodID(bridge_class_ref, "start", "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;ZLjava/lang/String;)V");
  jni->CallStaticVoidMethod(bridge_class_ref, start, channel, title, body, (jboolean) awake, stopped);
  jni->DeleteLocalRef(channel);
  jni->DeleteLocalRef(title);
  jni->DeleteLocalRef(body);
  if (stopped != NULL) jni->DeleteLocalRef(stopped);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_foreground_service_android_stop(js_env_t *env, js_callback_info_t *info) {
  WITH_JNI

  jmethodID stop = jni->GetStaticMethodID(bridge_class_ref, "stop", "()V");
  jni->CallStaticVoidMethod(bridge_class_ref, stop);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_foreground_service_android_background(js_env_t *env, js_callback_info_t *info) {
  WITH_JNI

  jmethodID background = jni->GetStaticMethodID(bridge_class_ref, "background", "()V");
  jni->CallStaticVoidMethod(bridge_class_ref, background);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_foreground_service_android_unrestricted(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID unrestricted = jni->GetStaticMethodID(bridge_class_ref, "unrestricted", "()Z");
  jboolean value = jni->CallStaticBooleanMethod(bridge_class_ref, unrestricted);
  rethrow(env, jni);

  js_value_t *result;
  err = js_get_boolean(env, value, &result);
  assert(err == 0);

  return result;
}

static js_value_t *
bare_foreground_service_android_ask_unrestricted(js_env_t *env, js_callback_info_t *info) {
  WITH_JNI

  jmethodID ask = jni->GetStaticMethodID(bridge_class_ref, "askUnrestricted", "()V");
  jni->CallStaticVoidMethod(bridge_class_ref, ask);
  rethrow(env, jni);

  return undefined(env);
}

// check(minutes)
static js_value_t *
bare_foreground_service_android_check(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t minutes = 0;
  if (argc < 1 || js_get_value_int32(env, argv[0], &minutes) != 0) {
    js_throw_error(env, NULL, "check: expected a number of minutes");
    return NULL;
  }

  WITH_JNI

  jmethodID check = jni->GetStaticMethodID(bridge_class_ref, "check", "(I)V");
  if (check != NULL) jni->CallStaticVoidMethod(bridge_class_ref, check, (jint) minutes);
  rethrow(env, jni);

  return undefined(env);
}

// bars(dark): light icons in the phone's own bars, or dark ones
static js_value_t *
bare_foreground_service_android_bars(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  bool dark = false;
  if (argc < 1 || js_get_value_bool(env, argv[0], &dark) != 0) {
    js_throw_error(env, NULL, "bars: expected a boolean");
    return NULL;
  }

  WITH_JNI

  jmethodID bars = jni->GetStaticMethodID(bridge_class_ref, "bars", "(Z)V");
  if (bars != NULL) jni->CallStaticVoidMethod(bridge_class_ref, bars, (jboolean) dark);
  rethrow(env, jni);

  return undefined(env);
}

// lastStop(): the JSON the bridge keeps, or ""
static js_value_t *
bare_foreground_service_android_last_stop(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID last = jni->GetStaticMethodID(bridge_class_ref, "lastStop", "()Ljava/lang/String;");
  jstring out = NULL;
  if (last != NULL) out = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, last);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  const char *utf = out == NULL ? NULL : jni->GetStringUTFChars(out, NULL);
  const char *chars = utf == NULL ? "" : utf;
  js_value_t *result;
  err = js_create_string_utf8(env, (const utf8_t *) chars, strlen(chars), &result);
  assert(err == 0);
  if (utf != NULL) jni->ReleaseStringUTFChars(out, utf);
  if (out != NULL) jni->DeleteLocalRef(out);

  return result;
}

// exits(): why the app's processes ended, as a JSON array
static js_value_t *
bare_foreground_service_android_exits(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID last = jni->GetStaticMethodID(bridge_class_ref, "exits", "()Ljava/lang/String;");
  jstring out = NULL;
  if (last != NULL) out = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, last);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  const char *utf = out == NULL ? NULL : jni->GetStringUTFChars(out, NULL);
  const char *chars = utf == NULL ? "" : utf;
  js_value_t *result;
  err = js_create_string_utf8(env, (const utf8_t *) chars, strlen(chars), &result);
  assert(err == 0);
  if (utf != NULL) jni->ReleaseStringUTFChars(out, utf);
  if (out != NULL) jni->DeleteLocalRef(out);

  return result;
}

// listen(json, bind): the listener's config (lib/listening.ts in ekho), or "" for off
static js_value_t *
bare_foreground_service_android_listen(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  js_value_type_t type;
  bool bind = false;
  if (argc < 2 || js_typeof(env, argv[0], &type) != 0 || type != js_string ||
      js_get_value_bool(env, argv[1], &bind) != 0) {
    js_throw_error(env, NULL, "listen: expected a string and a boolean");
    return NULL;
  }

  WITH_JNI

  jstring json = to_jstring(env, jni, argv[0]);
  jmethodID listen = jni->GetStaticMethodID(bridge_class_ref, "listen", "(Ljava/lang/String;Z)V");
  if (listen != NULL) jni->CallStaticVoidMethod(bridge_class_ref, listen, json, (jboolean) bind);
  jni->DeleteLocalRef(json);
  rethrow(env, jni);

  return undefined(env);
}

// listenWrite(json): the listener's config written for it to read, without
// starting or binding it, so it's allowed off screen; "" for off.
static js_value_t *
bare_foreground_service_android_listen_write(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  js_value_type_t type;
  if (argc < 1 || js_typeof(env, argv[0], &type) != 0 || type != js_string) {
    js_throw_error(env, NULL, "listenWrite: expected a string");
    return NULL;
  }

  WITH_JNI

  jstring json = to_jstring(env, jni, argv[0]);
  jmethodID write = jni->GetStaticMethodID(bridge_class_ref, "listenWrite", "(Ljava/lang/String;)V");
  if (write != NULL) jni->CallStaticVoidMethod(bridge_class_ref, write, json);
  jni->DeleteLocalRef(json);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_foreground_service_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    jclass bridge_class = load_app_class(jni, "bare.foreground.service.android.ServiceBridge");
    bridge_class_ref = (jclass) jni->NewGlobalRef(bridge_class);
    jni->DeleteLocalRef(bridge_class);

    auto app = get_application(jni);
    jmethodID init = jni->GetStaticMethodID(bridge_class_ref, "init", "(Landroid/app/Application;)V");
    jni->CallStaticVoidMethod(bridge_class_ref, init, (jobject) app);
  }

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("start", bare_foreground_service_android_start)
  V("stop", bare_foreground_service_android_stop)
  V("background", bare_foreground_service_android_background)
  V("unrestricted", bare_foreground_service_android_unrestricted)
  V("askUnrestricted", bare_foreground_service_android_ask_unrestricted)
  V("bars", bare_foreground_service_android_bars)
  V("check", bare_foreground_service_android_check)
  V("lastStop", bare_foreground_service_android_last_stop)
  V("exits", bare_foreground_service_android_exits)
  V("listen", bare_foreground_service_android_listen)
  V("listenWrite", bare_foreground_service_android_listen_write)
#undef V

  return exports;
}

BARE_MODULE(bare_foreground_service_android, bare_foreground_service_android_exports)

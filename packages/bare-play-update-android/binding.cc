#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <utf.h>

static jclass bridge_class_ref = NULL;
static js_threadsafe_function_t *state_tsfn = NULL;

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

// A Java string's bytes as real UTF-8: JNI's own is a variant that writes
// an emoji as two halves. Freed by the caller.
static char *
to_utf8(JNIEnv *jni, jstring str) {
  if (str == NULL) return strdup("");
  jclass cls = jni->FindClass("java/lang/String");
  jmethodID get_bytes = jni->GetMethodID(cls, "getBytes", "(Ljava/lang/String;)[B");
  jstring charset = jni->NewStringUTF("UTF-8");
  jbyteArray bytes = (jbyteArray) jni->CallObjectMethod(str, get_bytes, charset);
  jsize len = jni->GetArrayLength(bytes);
  char *result = (char *) malloc(len + 1);
  jni->GetByteArrayRegion(bytes, 0, len, (jbyte *) result);
  result[len] = 0;
  jni->DeleteLocalRef(bytes);
  jni->DeleteLocalRef(charset);
  jni->DeleteLocalRef(cls);
  return result;
}

// How an update stands, from Java's main thread to the JS one.
struct state_t {
  int32_t state;
  int32_t code;
  int32_t percent;
};

static void
state_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  state_t *state = (state_t *) data;
  if (fn == NULL) {
    free(state);
    return;
  }

  int err;
  js_value_t *argv[3];
  err = js_create_int32(env, state->state, &argv[0]);
  assert(err == 0);
  err = js_create_int32(env, state->code, &argv[1]);
  assert(err == 0);
  err = js_create_int32(env, state->percent, &argv[2]);
  assert(err == 0);
  free(state);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 3, argv, &result);
}

static void
on_state_jni(JNIEnv *jni, jclass, jint state, jint code, jint percent) {
  if (state_tsfn == NULL) return;
  state_t *told = (state_t *) malloc(sizeof(state_t));
  told->state = state;
  told->code = code;
  told->percent = percent;
  if (js_call_threadsafe_function(state_tsfn, told, js_threadsafe_function_nonblocking) != 0) {
    free(told);
  }
}

// init(onstate)
static js_value_t *
bare_play_update_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (state_tsfn != NULL) return undefined(env);

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, state_cb, &state_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, state_tsfn);
  assert(err == 0);

  return undefined(env);
}

// installer()
static js_value_t *
bare_play_update_android_installer(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID installer = jni->GetStaticMethodID(bridge_class_ref, "installer", "()Ljava/lang/String;");
  jstring name = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, installer);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  js_value_t *result;
  if (name == NULL) {
    err = js_get_null(env, &result);
    assert(err == 0);
    return result;
  }
  char *utf8 = to_utf8(jni, name);
  jni->DeleteLocalRef(name);
  err = js_create_string_utf8(env, (const utf8_t *) utf8, strlen(utf8), &result);
  assert(err == 0);
  free(utf8);
  return result;
}

// Call one of the bridge's methods that takes and gives nothing.
static js_value_t *
call(js_env_t *env, const char *method) {
  WITH_JNI

  jmethodID id = jni->GetStaticMethodID(bridge_class_ref, method, "()V");
  jni->CallStaticVoidMethod(bridge_class_ref, id);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_play_update_android_check(js_env_t *env, js_callback_info_t *info) {
  return call(env, "check");
}

static js_value_t *
bare_play_update_android_start(js_env_t *env, js_callback_info_t *info) {
  return call(env, "start");
}

static js_value_t *
bare_play_update_android_finish(js_env_t *env, js_callback_info_t *info) {
  return call(env, "finish");
}

static js_value_t *
bare_play_update_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    jclass bridge_class = load_app_class(jni, "bare.play.update.android.UpdateBridge");
    // Its classes missing from the app: a JS error, not an abort.
    if (jni->ExceptionCheck() || bridge_class == NULL) {
      rethrow(env, jni);
      return NULL;
    }

    JNINativeMethod native_methods[] = {
      {"nativeOnState", "(III)V", (void *) on_state_jni},
    };
    jni->RegisterNatives(bridge_class, native_methods, 1);

    bridge_class_ref = (jclass) jni->NewGlobalRef(bridge_class);
    jni->DeleteLocalRef(bridge_class);

    auto app = get_application(jni);
    jmethodID init = jni->GetStaticMethodID(bridge_class_ref, "init", "(Landroid/app/Application;)V");
    jni->CallStaticVoidMethod(bridge_class_ref, init, (jobject) app);
    if (jni->ExceptionCheck()) {
      rethrow(env, jni);
      return NULL;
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

  V("init", bare_play_update_android_init)
  V("installer", bare_play_update_android_installer)
  V("check", bare_play_update_android_check)
  V("start", bare_play_update_android_start)
  V("finish", bare_play_update_android_finish)
#undef V

  return exports;
}

BARE_MODULE(bare_play_update_android, bare_play_update_android_exports)

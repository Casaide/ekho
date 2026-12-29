#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>

static js_threadsafe_function_t *done_tsfn = NULL;
static js_threadsafe_function_t *event_tsfn = NULL;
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

// What was asked for by a number is done, or couldn't be.
static void
done_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  if (fn == NULL) return;

  intptr_t packed = (intptr_t) data;
  js_value_t *argv[2];
  js_create_int32(env, (int32_t) (packed >> 1), &argv[0]);
  js_get_boolean(env, (packed & 1) != 0, &argv[1]);

  js_value_t *global;
  js_get_global(env, &global);

  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

static void
event_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  if (fn == NULL) return;

  js_value_t *argv[1];
  js_create_int32(env, (int32_t) (intptr_t) data, &argv[0]);

  js_value_t *global;
  js_get_global(env, &global);

  js_value_t *result;
  js_call_function(env, global, fn, 1, argv, &result);
}

static void
on_done_jni(JNIEnv *, jclass, jint id, jboolean done) {
  intptr_t packed = ((intptr_t) id << 1) | (done ? 1 : 0);
  js_call_threadsafe_function(done_tsfn, (void *) packed, js_threadsafe_function_nonblocking);
}

static void
on_event_jni(JNIEnv *, jclass, jint event) {
  js_call_threadsafe_function(event_tsfn, (void *) (intptr_t) event, js_threadsafe_function_nonblocking);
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

// init(ondone, onevent)
static js_value_t *
bare_voice_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (done_tsfn != NULL) return undefined(env);

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, done_cb, &done_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, done_tsfn);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[1], 0, 1, NULL, NULL, NULL, event_cb, &event_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, event_tsfn);
  assert(err == 0);

  WITH_JNI

  auto app = get_application(jni);
  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "init", "(Landroid/app/Application;)V");
  jni->CallStaticVoidMethod(bridge_class_ref, method, (jobject) app);
  rethrow(env, jni);

  return undefined(env);
}

// record(id, file)
static js_value_t *
bare_voice_android_record(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  WITH_JNI

  jstring file = to_jstring(env, jni, argv[1]);
  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "record", "(ILjava/lang/String;)V");
  jni->CallStaticVoidMethod(bridge_class_ref, method, (jint) id, file);
  jni->DeleteLocalRef(file);
  rethrow(env, jni);

  return undefined(env);
}

// finish(id): the recording.
static js_value_t *
bare_voice_android_finish(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  WITH_JNI

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "finish", "(I)V");
  jni->CallStaticVoidMethod(bridge_class_ref, method, (jint) id);
  rethrow(env, jni);

  return undefined(env);
}

// play(id, file, at, speed)
static js_value_t *
bare_voice_android_play(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 4;
  js_value_t *argv[4];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  int32_t at;
  err = js_get_value_int32(env, argv[2], &at);
  assert(err == 0);

  double speed;
  err = js_get_value_double(env, argv[3], &speed);
  assert(err == 0);

  WITH_JNI

  jstring file = to_jstring(env, jni, argv[1]);
  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "play", "(ILjava/lang/String;IF)V");
  jni->CallStaticVoidMethod(bridge_class_ref, method, (jint) id, file, (jint) at, (jfloat) speed);
  jni->DeleteLocalRef(file);
  rethrow(env, jni);

  return undefined(env);
}

// halt(): what plays.
static js_value_t *
bare_voice_android_halt(js_env_t *env, js_callback_info_t *info) {
  WITH_JNI

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "halt", "()V");
  jni->CallStaticVoidMethod(bridge_class_ref, method);
  rethrow(env, jni);

  return undefined(env);
}

// setSpeed(speed)
static js_value_t *
bare_voice_android_set_speed(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  double speed;
  err = js_get_value_double(env, argv[0], &speed);
  assert(err == 0);

  WITH_JNI

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "setSpeed", "(F)V");
  jni->CallStaticVoidMethod(bridge_class_ref, method, (jfloat) speed);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_voice_android_level(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "level", "()F");
  jfloat value = jni->CallStaticFloatMethod(bridge_class_ref, method);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return undefined(env);
  }

  js_value_t *result;
  err = js_create_double(env, (double) value, &result);
  assert(err == 0);
  return result;
}

static js_value_t *
bare_voice_android_at(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID method = jni->GetStaticMethodID(bridge_class_ref, "at", "()I");
  jint value = jni->CallStaticIntMethod(bridge_class_ref, method);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return undefined(env);
  }

  js_value_t *result;
  err = js_create_int32(env, (int32_t) value, &result);
  assert(err == 0);
  return result;
}

static js_value_t *
bare_voice_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    jclass bridge_class = load_app_class(jni, "bare.voice.android.VoiceBridge");

    JNINativeMethod native_methods[] = {
      {"nativeOnDone", "(IZ)V", (void *) on_done_jni},
      {"nativeOnEvent", "(I)V", (void *) on_event_jni},
    };
    jni->RegisterNatives(bridge_class, native_methods, 2);

    bridge_class_ref = (jclass) jni->NewGlobalRef(bridge_class);
    jni->DeleteLocalRef(bridge_class);
  }

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("init", bare_voice_android_init)
  V("record", bare_voice_android_record)
  V("finish", bare_voice_android_finish)
  V("play", bare_voice_android_play)
  V("halt", bare_voice_android_halt)
  V("setSpeed", bare_voice_android_set_speed)
  V("level", bare_voice_android_level)
  V("at", bare_voice_android_at)
#undef V

  return exports;
}

BARE_MODULE(bare_voice_android, bare_voice_android_exports)

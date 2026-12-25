#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "registry.h"

static jclass bridge_class_ref = NULL;
static js_threadsafe_function_t *done_tsfn = NULL;
static jclass view_class_ref = NULL;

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


// How asking went, from a Java thread to the JS one.
struct done_t {
  int32_t id;
  uint8_t *data;
  size_t len;
  // What went wrong, or NULL.
  char *problem;
};

// It may be a key: not left in memory that's given back.
static void
wipe(void *data, size_t len) {
  volatile uint8_t *bytes = (volatile uint8_t *) data;
  while (len--) *bytes++ = 0;
}

static void
free_done(done_t *done) {
  if (done->data != NULL) wipe(done->data, done->len);
  free(done->data);
  free(done->problem);
  free(done);
}

static void
done_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  done_t *done = (done_t *) data;
  if (fn == NULL) {
    free_done(done);
    return;
  }

  int err;
  js_value_t *argv[3];
  err = js_create_int32(env, done->id, &argv[0]);
  assert(err == 0);
  if (done->data == NULL) {
    err = js_get_null(env, &argv[1]);
    assert(err == 0);
  } else {
    void *bytes;
    err = js_create_arraybuffer(env, done->len, &bytes, &argv[1]);
    assert(err == 0);
    memcpy(bytes, done->data, done->len);
  }
  if (done->problem == NULL) {
    err = js_get_null(env, &argv[2]);
  } else {
    err = js_create_string_utf8(env, (const utf8_t *) done->problem, (size_t) -1, &argv[2]);
  }
  assert(err == 0);
  free_done(done);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 3, argv, &result);
}

static void
on_done_jni(JNIEnv *jni, jclass, jint id, jbyteArray data, jstring problem) {
  if (done_tsfn == NULL) return;
  done_t *done = (done_t *) calloc(1, sizeof(done_t));
  done->id = (int32_t) id;
  if (data != NULL) {
    done->len = (size_t) jni->GetArrayLength(data);
    done->data = (uint8_t *) malloc(done->len);
    jni->GetByteArrayRegion(data, 0, (jsize) done->len, (jbyte *) done->data);
  }
  if (problem != NULL) {
    const char *utf = jni->GetStringUTFChars(problem, NULL);
    if (utf != NULL) {
      done->problem = strdup(utf);
      jni->ReleaseStringUTFChars(problem, utf);
    }
  }
  int err = js_call_threadsafe_function(done_tsfn, done, js_threadsafe_function_nonblocking);
  if (err != 0) free_done(done);
}

// init(ondone)
static js_value_t *
bare_secret_lock_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (done_tsfn != NULL) return undefined(env);

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, done_cb, &done_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, done_tsfn);
  assert(err == 0);

  return undefined(env);
}

// ready(): whether the phone has a screen lock.
static js_value_t *
bare_secret_lock_android_ready(js_env_t *env, js_callback_info_t *info) {
  WITH_JNI

  jmethodID ready = jni->GetStaticMethodID(bridge_class_ref, "ready", "()Z");
  jboolean on = jni->CallStaticBooleanMethod(bridge_class_ref, ready);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  js_value_t *result;
  int err = js_get_boolean(env, on, &result);
  assert(err == 0);
  return result;
}

// A string, as Java has it.
static jstring
string_arg(js_env_t *env, JNIEnv *jni, js_value_t *value) {
  size_t len;
  int err = js_get_value_string_utf16le(env, value, NULL, 0, &len);
  assert(err == 0);
  utf16_t *chars = (utf16_t *) malloc((len + 1) * sizeof(utf16_t));
  err = js_get_value_string_utf16le(env, value, chars, len + 1, NULL);
  assert(err == 0);
  jstring result = jni->NewString((const jchar *) chars, (jsize) len);
  free(chars);
  return result;
}

// run(id, seal, name, data, title)
static js_value_t *
bare_secret_lock_android_run(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 5;
  js_value_t *argv[5];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);
  bool seal;
  err = js_get_value_bool(env, argv[1], &seal);
  assert(err == 0);
  void *bytes;
  size_t len;
  err = js_get_typedarray_info(env, argv[3], NULL, &bytes, &len, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring name = string_arg(env, jni, argv[2]);
  jstring title = string_arg(env, jni, argv[4]);
  jbyteArray data = jni->NewByteArray((jsize) len);
  jni->SetByteArrayRegion(data, 0, (jsize) len, (const jbyte *) bytes);

  jmethodID run = jni->GetStaticMethodID(
    bridge_class_ref, "run", "(IZLjava/lang/String;[BLjava/lang/String;)V"
  );
  jni->CallStaticVoidMethod(bridge_class_ref, run, (jint) id, (jboolean) seal, name, data, title);
  jni->DeleteLocalRef(name);
  jni->DeleteLocalRef(title);
  jni->DeleteLocalRef(data);
  rethrow(env, jni);

  return undefined(env);
}

// has(name): whether the phone still has that key.
static js_value_t *
bare_secret_lock_android_has(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring name = string_arg(env, jni, argv[0]);
  jmethodID has = jni->GetStaticMethodID(bridge_class_ref, "has", "(Ljava/lang/String;)Z");
  jboolean on = jni->CallStaticBooleanMethod(bridge_class_ref, has, name);
  jni->DeleteLocalRef(name);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  js_value_t *result;
  err = js_get_boolean(env, on, &result);
  assert(err == 0);
  return result;
}

// forget(name)
static js_value_t *
bare_secret_lock_android_forget(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring name = string_arg(env, jni, argv[0]);
  jmethodID forget = jni->GetStaticMethodID(bridge_class_ref, "forget", "(Ljava/lang/String;)V");
  jni->CallStaticVoidMethod(bridge_class_ref, forget, name);
  jni->DeleteLocalRef(name);
  rethrow(env, jni);

  return undefined(env);
}

// copy(words, ms)
static js_value_t *
bare_secret_lock_android_copy(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t ms;
  err = js_get_value_int32(env, argv[1], &ms);
  assert(err == 0);

  WITH_JNI

  jstring words = string_arg(env, jni, argv[0]);
  jmethodID copy = jni->GetStaticMethodID(bridge_class_ref, "copy", "(Ljava/lang/String;I)V");
  jni->CallStaticVoidMethod(bridge_class_ref, copy, words, (jint) ms);
  jni->DeleteLocalRef(words);
  rethrow(env, jni);

  return undefined(env);
}

// hide(view, on)
static js_value_t *
bare_secret_lock_android_hide(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  bare_jni_registry_t *registry;
  err = js_get_callback_info(env, info, &argc, argv, NULL, (void **) &registry);
  assert(err == 0);

  jobject view;
  err = bare_jni_read_type(env, registry, argv[0], "view", view_class_ref, &view);
  if (err < 0) return NULL;

  bool on;
  err = js_get_value_bool(env, argv[1], &on);
  assert(err == 0);

  JNIEnv *jni = bare_jni_env();
  jmethodID hide = jni->GetStaticMethodID(bridge_class_ref, "hide", "(Landroid/view/View;Z)V");
  jni->CallStaticVoidMethod(bridge_class_ref, hide, view, (jboolean) on);
  rethrow(env, jni);

  return undefined(env);
}

static js_value_t *
bare_secret_lock_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    bare_jni_attach(jni);

    jclass bridge_class = load_app_class(jni, "bare.secret.lock.android.LockBridge");
    // Its classes missing from the app: a JS error, not an abort.
    if (jni->ExceptionCheck() || bridge_class == NULL) {
      rethrow(env, jni);
      return NULL;
    }

    JNINativeMethod native_methods[] = {
      {"nativeOnDone", "(I[BLjava/lang/String;)V", (void *) on_done_jni},
    };
    jni->RegisterNatives(bridge_class, native_methods, 1);

    bridge_class_ref = (jclass) jni->NewGlobalRef(bridge_class);
    jni->DeleteLocalRef(bridge_class);

    jclass view_class = jni->FindClass("android/view/View");
    view_class_ref = (jclass) jni->NewGlobalRef(view_class);
    jni->DeleteLocalRef(view_class);

    auto app = get_application(jni);
    jmethodID init = jni->GetStaticMethodID(bridge_class_ref, "init", "(Landroid/app/Application;)V");
    jni->CallStaticVoidMethod(bridge_class_ref, init, (jobject) app);
    if (jni->ExceptionCheck()) {
      rethrow(env, jni);
      return NULL;
    }
  }

  bare_jni_registry_t *registry = bare_jni_registry_create(env, exports);

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, registry, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("claim", bare_jni_claim)
  V("wrapper", bare_jni_wrapper)
  V("handle", bare_jni_handle)
  V("adopt", bare_jni_adopt)
  V("registrySize", bare_jni_registry_size)

  V("init", bare_secret_lock_android_init)
  V("ready", bare_secret_lock_android_ready)
  V("run", bare_secret_lock_android_run)
  V("has", bare_secret_lock_android_has)
  V("forget", bare_secret_lock_android_forget)
  V("copy", bare_secret_lock_android_copy)
  V("hide", bare_secret_lock_android_hide)
#undef V

  return exports;
}

BARE_MODULE(bare_secret_lock_android, bare_secret_lock_android_exports)

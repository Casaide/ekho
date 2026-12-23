#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static jclass bridge_class_ref = NULL;
static js_threadsafe_function_t *picked_tsfn = NULL;
static js_threadsafe_function_t *shrunk_tsfn = NULL;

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


// What came back from the picker, from a Java thread to the JS one.
struct picked_t {
  uint8_t *data;
  size_t len;
  bool none;
  // What went wrong, or NULL.
  char *problem;
};

static void
free_picked(picked_t *picked) {
  free(picked->data);
  free(picked->problem);
  free(picked);
}

static void
picked_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  picked_t *picked = (picked_t *) data;
  if (fn == NULL) {
    free_picked(picked);
    return;
  }

  int err;
  js_value_t *argv[2];
  if (picked->none) {
    err = js_get_null(env, &argv[0]);
    assert(err == 0);
  } else {
    void *bytes;
    err = js_create_arraybuffer(env, picked->len, &bytes, &argv[0]);
    assert(err == 0);
    memcpy(bytes, picked->data, picked->len);
  }
  if (picked->problem == NULL) {
    err = js_get_null(env, &argv[1]);
  } else {
    err = js_create_string_utf8(env, (const utf8_t *) picked->problem, (size_t) -1, &argv[1]);
  }
  assert(err == 0);
  free_picked(picked);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

static void
on_picked_jni(JNIEnv *jni, jclass, jbyteArray jpeg, jstring problem) {
  if (picked_tsfn == NULL) return;
  picked_t *picked = (picked_t *) malloc(sizeof(picked_t));
  picked->data = NULL;
  picked->len = 0;
  picked->none = jpeg == NULL;
  picked->problem = NULL;
  if (jpeg != NULL) {
    picked->len = (size_t) jni->GetArrayLength(jpeg);
    picked->data = (uint8_t *) malloc(picked->len);
    jni->GetByteArrayRegion(jpeg, 0, (jsize) picked->len, (jbyte *) picked->data);
  }
  if (problem != NULL) {
    const char *utf = jni->GetStringUTFChars(problem, NULL);
    if (utf != NULL) {
      picked->problem = strdup(utf);
      jni->ReleaseStringUTFChars(problem, utf);
    }
  }
  int err = js_call_threadsafe_function(picked_tsfn, picked, js_threadsafe_function_nonblocking);
  if (err != 0) free_picked(picked);
}

// How making a small copy went, from a Java thread to the JS one.
struct shrunk_t {
  int32_t id;
  // What went wrong, or NULL.
  char *problem;
};

static void
free_shrunk(shrunk_t *shrunk) {
  free(shrunk->problem);
  free(shrunk);
}

static void
shrunk_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  shrunk_t *shrunk = (shrunk_t *) data;
  if (fn == NULL) {
    free_shrunk(shrunk);
    return;
  }

  int err;
  js_value_t *argv[2];
  err = js_create_int32(env, shrunk->id, &argv[0]);
  assert(err == 0);
  if (shrunk->problem == NULL) {
    err = js_get_null(env, &argv[1]);
  } else {
    err = js_create_string_utf8(env, (const utf8_t *) shrunk->problem, (size_t) -1, &argv[1]);
  }
  assert(err == 0);
  free_shrunk(shrunk);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

static void
on_shrunk_jni(JNIEnv *jni, jclass, jint id, jstring problem) {
  if (shrunk_tsfn == NULL) return;
  shrunk_t *shrunk = (shrunk_t *) malloc(sizeof(shrunk_t));
  shrunk->id = (int32_t) id;
  shrunk->problem = NULL;
  if (problem != NULL) {
    const char *utf = jni->GetStringUTFChars(problem, NULL);
    if (utf != NULL) {
      shrunk->problem = strdup(utf);
      jni->ReleaseStringUTFChars(problem, utf);
    }
  }
  int err = js_call_threadsafe_function(shrunk_tsfn, shrunk, js_threadsafe_function_nonblocking);
  if (err != 0) free_shrunk(shrunk);
}

// init(onpicked, onshrunk)
static js_value_t *
bare_pick_image_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (picked_tsfn != NULL) return undefined(env);

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, picked_cb, &picked_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, picked_tsfn);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[1], 0, 1, NULL, NULL, NULL, shrunk_cb, &shrunk_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, shrunk_tsfn);
  assert(err == 0);

  return undefined(env);
}

// pick(size, max)
static js_value_t *
bare_pick_image_android_pick(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t size, max;
  err = js_get_value_int32(env, argv[0], &size);
  assert(err == 0);
  err = js_get_value_int32(env, argv[1], &max);
  assert(err == 0);

  WITH_JNI

  jmethodID pick = jni->GetStaticMethodID(bridge_class_ref, "pick", "(II)V");
  jni->CallStaticVoidMethod(bridge_class_ref, pick, (jint) size, (jint) max);
  rethrow(env, jni);

  return undefined(env);
}

// A path or an address, as Java has it.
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

// shrink(id, from, to, size, max)
static js_value_t *
bare_pick_image_android_shrink(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 5;
  js_value_t *argv[5];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id, size, max;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);
  err = js_get_value_int32(env, argv[3], &size);
  assert(err == 0);
  err = js_get_value_int32(env, argv[4], &max);
  assert(err == 0);

  WITH_JNI

  jstring from = string_arg(env, jni, argv[1]);
  jstring to = string_arg(env, jni, argv[2]);
  jmethodID shrink = jni->GetStaticMethodID(
    bridge_class_ref, "shrink", "(ILjava/lang/String;Ljava/lang/String;II)V"
  );
  jni->CallStaticVoidMethod(bridge_class_ref, shrink, (jint) id, from, to, (jint) size, (jint) max);
  jni->DeleteLocalRef(from);
  jni->DeleteLocalRef(to);
  rethrow(env, jni);

  return undefined(env);
}

// crop(picture, x, y, side, size, max): the JPEG, or null.
static js_value_t *
bare_pick_image_android_crop(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 6;
  js_value_t *argv[6];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  void *data;
  size_t len;
  err = js_get_typedarray_info(env, argv[0], NULL, &data, &len, NULL, NULL);
  assert(err == 0);

  int32_t n[5];
  for (int i = 0; i < 5; i++) {
    err = js_get_value_int32(env, argv[i + 1], &n[i]);
    assert(err == 0);
  }

  WITH_JNI

  jbyteArray picture = jni->NewByteArray((jsize) len);
  jni->SetByteArrayRegion(picture, 0, (jsize) len, (const jbyte *) data);

  jmethodID crop = jni->GetStaticMethodID(bridge_class_ref, "crop", "([BIIIII)[B");
  jbyteArray jpeg = (jbyteArray) jni->CallStaticObjectMethod(
    bridge_class_ref, crop, picture, (jint) n[0], (jint) n[1], (jint) n[2], (jint) n[3], (jint) n[4]
  );
  jni->DeleteLocalRef(picture);

  js_value_t *result;
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }
  if (jpeg == NULL) {
    err = js_get_null(env, &result);
    assert(err == 0);
    return result;
  }

  jsize size = jni->GetArrayLength(jpeg);
  void *bytes;
  err = js_create_arraybuffer(env, (size_t) size, &bytes, &result);
  assert(err == 0);
  jni->GetByteArrayRegion(jpeg, 0, size, (jbyte *) bytes);
  jni->DeleteLocalRef(jpeg);

  return result;
}

static js_value_t *
bare_pick_image_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    jclass bridge_class = load_app_class(jni, "bare.pick.image.android.PickBridge");
    // Its classes missing from the app: a JS error, not an abort.
    if (jni->ExceptionCheck() || bridge_class == NULL) {
      rethrow(env, jni);
      return NULL;
    }

    JNINativeMethod native_methods[] = {
      {"nativeOnPicked", "([BLjava/lang/String;)V", (void *) on_picked_jni},
      {"nativeOnShrunk", "(ILjava/lang/String;)V", (void *) on_shrunk_jni},
    };
    jni->RegisterNatives(bridge_class, native_methods, 2);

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

  V("init", bare_pick_image_android_init)
  V("pick", bare_pick_image_android_pick)
  V("crop", bare_pick_image_android_crop)
  V("shrink", bare_pick_image_android_shrink)
#undef V

  return exports;
}

BARE_MODULE(bare_pick_image_android, bare_pick_image_android_exports)

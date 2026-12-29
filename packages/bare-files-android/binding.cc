#include <assert.h>
#include <bare.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <utf.h>

static jclass bridge_class_ref = NULL;
static js_threadsafe_function_t *picked_tsfn = NULL;
static js_threadsafe_function_t *shared_tsfn = NULL;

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
  // Which pick it answers.
  int32_t id;
  int32_t fd;
  char *name;
  int64_t size;
};

static void
picked_free(picked_t *picked) {
  free(picked->name);
  free(picked);
}

static void
picked_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  picked_t *picked = (picked_t *) data;
  if (fn == NULL) {
    if (picked->fd >= 0) close(picked->fd);
    picked_free(picked);
    return;
  }

  int err;
  js_value_t *argv[4];
  err = js_create_int32(env, picked->id, &argv[0]);
  assert(err == 0);
  err = js_create_int32(env, picked->fd, &argv[1]);
  assert(err == 0);
  err = js_create_string_utf8(env, (const utf8_t *) picked->name, strlen(picked->name), &argv[2]);
  assert(err == 0);
  err = js_create_int64(env, picked->size, &argv[3]);
  assert(err == 0);
  picked_free(picked);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 4, argv, &result);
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

// The other way: a JS string as a Java one.
static jstring
to_java(js_env_t *env, JNIEnv *jni, js_value_t *value) {
  int err;
  size_t len;
  err = js_get_value_string_utf8(env, value, NULL, 0, &len);
  assert(err == 0);
  utf8_t *str = (utf8_t *) malloc(len + 1);
  err = js_get_value_string_utf8(env, value, str, len + 1, &len);
  assert(err == 0);

  jbyteArray bytes = jni->NewByteArray((jsize) len);
  jni->SetByteArrayRegion(bytes, 0, (jsize) len, (const jbyte *) str);
  free(str);
  jclass cls = jni->FindClass("java/lang/String");
  jmethodID init = jni->GetMethodID(cls, "<init>", "([BLjava/lang/String;)V");
  jstring charset = jni->NewStringUTF("UTF-8");
  jstring result = (jstring) jni->NewObject(cls, init, bytes, charset);
  jni->DeleteLocalRef(bytes);
  jni->DeleteLocalRef(charset);
  jni->DeleteLocalRef(cls);
  return result;
}

static void
on_picked_jni(JNIEnv *jni, jclass, jint id, jint fd, jstring name, jlong size) {
  if (picked_tsfn == NULL) {
    if (fd >= 0) close(fd);
    return;
  }
  picked_t *picked = (picked_t *) malloc(sizeof(picked_t));
  picked->id = id;
  picked->fd = fd;
  picked->name = to_utf8(jni, name);
  picked->size = size;
  if (js_call_threadsafe_function(picked_tsfn, picked, js_threadsafe_function_nonblocking) != 0) {
    if (fd >= 0) close(fd);
    picked_free(picked);
  }
}

static void
shared_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  if (fn == NULL) return;
  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 0, NULL, &result);
}

static void
on_shared_jni(JNIEnv *jni, jclass) {
  if (shared_tsfn == NULL) return;
  js_call_threadsafe_function(shared_tsfn, NULL, js_threadsafe_function_nonblocking);
}

// onshared(fn): called when something is shared, for `shared` to give.
static js_value_t *
bare_files_android_onshared(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (shared_tsfn != NULL) return undefined(env);

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, shared_cb, &shared_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, shared_tsfn);
  assert(err == 0);

  return undefined(env);
}

// init(onpicked)
static js_value_t *
bare_files_android_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (picked_tsfn != NULL) return undefined(env);

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, picked_cb, &picked_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, picked_tsfn);
  assert(err == 0);

  return undefined(env);
}

// Call one of the bridge's methods that asks the user for something, by the
// number its answer comes back with.
static js_value_t *
with_id(js_env_t *env, js_callback_info_t *info, const char *method) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  WITH_JNI

  jmethodID ask = jni->GetStaticMethodID(bridge_class_ref, method, "(I)V");
  jni->CallStaticVoidMethod(bridge_class_ref, ask, (jint) id);
  rethrow(env, jni);

  return undefined(env);
}

// pick(id)
static js_value_t *
bare_files_android_pick(js_env_t *env, js_callback_info_t *info) {
  return with_id(env, info, "pick");
}

// photos(id)
static js_value_t *
bare_files_android_photos(js_env_t *env, js_callback_info_t *info) {
  return with_id(env, info, "photos");
}

// take(id)
static js_value_t *
bare_files_android_take(js_env_t *env, js_callback_info_t *info) {
  return with_id(env, info, "take");
}

// folder(id)
static js_value_t *
bare_files_android_folder(js_env_t *env, js_callback_info_t *info) {
  return with_id(env, info, "folder");
}

// An address one of the bridge's methods gave, freed here, or its exception.
static js_value_t *
address(js_env_t *env, JNIEnv *jni, jstring uri) {
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  char *utf8 = to_utf8(jni, uri);
  jni->DeleteLocalRef(uri);
  js_value_t *result;
  int err = js_create_string_utf8(env, (const utf8_t *) utf8, strlen(utf8), &result);
  assert(err == 0);
  free(utf8);
  return result;
}

// create(name): its address.
static js_value_t *
bare_files_android_create(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring name = to_java(env, jni, argv[0]);
  jmethodID create = jni->GetStaticMethodID(bridge_class_ref, "create", "(Ljava/lang/String;)Ljava/lang/String;");
  jstring uri = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, create, name);
  jni->DeleteLocalRef(name);
  return address(env, jni, uri);
}

// createIn(folder, name): its address.
static js_value_t *
bare_files_android_create_in(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 2;
  js_value_t *argv[2];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring folder = to_java(env, jni, argv[0]);
  jstring name = to_java(env, jni, argv[1]);
  jmethodID create = jni->GetStaticMethodID(bridge_class_ref, "createIn", "(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
  jstring uri = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, create, folder, name);
  jni->DeleteLocalRef(folder);
  jni->DeleteLocalRef(name);
  return address(env, jni, uri);
}

// shared(): what another app shared, as JSON, or null.
static js_value_t *
bare_files_android_shared(js_env_t *env, js_callback_info_t *info) {
  int err;

  WITH_JNI

  jmethodID shared = jni->GetStaticMethodID(bridge_class_ref, "shared", "()Ljava/lang/String;");
  jstring json = (jstring) jni->CallStaticObjectMethod(bridge_class_ref, shared);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  js_value_t *result;
  if (json == NULL) {
    err = js_get_null(env, &result);
    assert(err == 0);
    return result;
  }
  char *utf8 = to_utf8(jni, json);
  jni->DeleteLocalRef(json);
  err = js_create_string_utf8(env, (const utf8_t *) utf8, strlen(utf8), &result);
  assert(err == 0);
  free(utf8);
  return result;
}

// Call one of the bridge's methods that takes an address and gives the file
// open, as a file descriptor.
static js_value_t *
with_fd(js_env_t *env, js_callback_info_t *info, const char *method) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring uri = to_java(env, jni, argv[0]);
  jmethodID open = jni->GetStaticMethodID(bridge_class_ref, method, "(Ljava/lang/String;)I");
  jint fd = jni->CallStaticIntMethod(bridge_class_ref, open, uri);
  jni->DeleteLocalRef(uri);
  if (jni->ExceptionCheck()) {
    rethrow(env, jni);
    return NULL;
  }

  js_value_t *result;
  err = js_create_int32(env, fd, &result);
  assert(err == 0);
  return result;
}

static js_value_t *
bare_files_android_write(js_env_t *env, js_callback_info_t *info) {
  return with_fd(env, info, "write");
}

static js_value_t *
bare_files_android_read(js_env_t *env, js_callback_info_t *info) {
  return with_fd(env, info, "read");
}

// Call one of the bridge's methods that takes an address and gives nothing.
static js_value_t *
with_uri(js_env_t *env, js_callback_info_t *info, const char *method) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  WITH_JNI

  jstring uri = to_java(env, jni, argv[0]);
  jmethodID id = jni->GetStaticMethodID(bridge_class_ref, method, "(Ljava/lang/String;)V");
  jni->CallStaticVoidMethod(bridge_class_ref, id, uri);
  jni->DeleteLocalRef(uri);
  rethrow(env, jni);

  return undefined(env);
}

// close(fd): one picked that nobody waits for.
static js_value_t *
bare_files_android_close(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t fd;
  err = js_get_value_int32(env, argv[0], &fd);
  assert(err == 0);
  close(fd);

  return undefined(env);
}

static js_value_t *
bare_files_android_commit(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "commit");
}

static js_value_t *
bare_files_android_discard(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "discard");
}

static js_value_t *
bare_files_android_remove(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "remove");
}

static js_value_t *
bare_files_android_release(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "release");
}

static js_value_t *
bare_files_android_open(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "open");
}

// offer(chats): the chats in the share menu, as JSON.
static js_value_t *
bare_files_android_offer(js_env_t *env, js_callback_info_t *info) {
  return with_uri(env, info, "offer");
}

static js_value_t *
bare_files_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  {
    WITH_JNI

    jclass bridge_class = load_app_class(jni, "bare.files.android.FilesBridge");
    // Its classes missing from the app: a JS error, not an abort.
    if (jni->ExceptionCheck() || bridge_class == NULL) {
      rethrow(env, jni);
      return NULL;
    }

    JNINativeMethod native_methods[] = {
      {"nativeOnPicked", "(IILjava/lang/String;J)V", (void *) on_picked_jni},
      {"nativeOnShared", "()V", (void *) on_shared_jni},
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

  V("init", bare_files_android_init)
  V("pick", bare_files_android_pick)
  V("photos", bare_files_android_photos)
  V("take", bare_files_android_take)
  V("folder", bare_files_android_folder)
  V("createIn", bare_files_android_create_in)
  V("read", bare_files_android_read)
  V("remove", bare_files_android_remove)
  V("release", bare_files_android_release)
  V("shared", bare_files_android_shared)
  V("onshared", bare_files_android_onshared)
  V("offer", bare_files_android_offer)
  V("create", bare_files_android_create)
  V("write", bare_files_android_write)
  V("commit", bare_files_android_commit)
  V("discard", bare_files_android_discard)
  V("close", bare_files_android_close)
  V("open", bare_files_android_open)
#undef V

  return exports;
}

BARE_MODULE(bare_files_android, bare_files_android_exports)

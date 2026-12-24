#include <assert.h>
#include <bare.h>
#include <jni.h>
#include <jnitl.h>
#include <js.h>
#include <stdint.h>

#include "registry.h"

static jclass view_class_ref = NULL;
static jmethodID get_parent = NULL;
static jmethodID disallow = NULL;

// hold(view, on)
static js_value_t *
bare_hold_touch_android_hold(js_env_t *env, js_callback_info_t *info) {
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

  // Taken off the screen meanwhile, it has no parent and there's nothing to
  // ask.
  jobject parent = jni->CallObjectMethod(view, get_parent);
  if (parent != NULL) {
    jni->CallVoidMethod(parent, disallow, (jboolean) on);
    jni->DeleteLocalRef(parent);
  }
  // Left pending, an exception would abort the process at the next JNI call.
  if (jni->ExceptionCheck()) jni->ExceptionClear();

  js_value_t *result;
  err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

static js_value_t *
bare_hold_touch_android_exports(js_env_t *env, js_value_t *exports) {
  int err;

  auto jvm = java_vm_t::get_created().value();
  auto maybe_env = jvm.get_env();
  auto guard = maybe_env.has_value() ? std::move(*maybe_env) : jvm.attach_current_thread();
  JNIEnv *jni = guard;

  bare_jni_attach(jni);

  jclass view_class = jni->FindClass("android/view/View");
  view_class_ref = (jclass) jni->NewGlobalRef(view_class);
  get_parent = jni->GetMethodID(view_class, "getParent", "()Landroid/view/ViewParent;");
  jni->DeleteLocalRef(view_class);

  jclass parent_class = jni->FindClass("android/view/ViewParent");
  disallow = jni->GetMethodID(parent_class, "requestDisallowInterceptTouchEvent", "(Z)V");
  jni->DeleteLocalRef(parent_class);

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

  V("hold", bare_hold_touch_android_hold)
#undef V

  return exports;
}

BARE_MODULE(bare_hold_touch_android, bare_hold_touch_android_exports)

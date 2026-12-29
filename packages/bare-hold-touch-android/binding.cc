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
static jmethodID get_resources = NULL;
static jmethodID get_metrics = NULL;
static jfieldID density = NULL;
static jclass rect_class_ref = NULL;
static jmethodID rect_init = NULL;
static jclass collections_class_ref = NULL;
static jmethodID singleton_list = NULL;
static jmethodID set_exclusion = NULL;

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

// edge(view, width, height)
static js_value_t *
bare_hold_touch_android_edge(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 3;
  js_value_t *argv[3];

  bare_jni_registry_t *registry;
  err = js_get_callback_info(env, info, &argc, argv, NULL, (void **) &registry);
  assert(err == 0);

  jobject view;
  err = bare_jni_read_type(env, registry, argv[0], "view", view_class_ref, &view);
  if (err < 0) return NULL;

  double width, height;
  err = js_get_value_double(env, argv[1], &width);
  assert(err == 0);
  err = js_get_value_double(env, argv[2], &height);
  assert(err == 0);

  JNIEnv *jni = bare_jni_env();

  if (jni->PushLocalFrame(8) == 0) {
    jobject resources = jni->CallObjectMethod(view, get_resources);
    jobject metrics = jni->CallObjectMethod(resources, get_metrics);
    float scale = jni->GetFloatField(metrics, density);
    jobject rect = jni->NewObject(rect_class_ref, rect_init, 0, 0, (jint) (width * scale), (jint) (height * scale));
    jobject list = jni->CallStaticObjectMethod(collections_class_ref, singleton_list, rect);
    jni->CallVoidMethod(view, set_exclusion, list);
    // Left pending, an exception would abort the process at the next JNI call.
    if (jni->ExceptionCheck()) jni->ExceptionClear();
    jni->PopLocalFrame(NULL);
  } else {
    jni->ExceptionClear();
  }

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
  get_resources = jni->GetMethodID(view_class, "getResources", "()Landroid/content/res/Resources;");
  set_exclusion = jni->GetMethodID(view_class, "setSystemGestureExclusionRects", "(Ljava/util/List;)V");
  jni->DeleteLocalRef(view_class);

  jclass parent_class = jni->FindClass("android/view/ViewParent");
  disallow = jni->GetMethodID(parent_class, "requestDisallowInterceptTouchEvent", "(Z)V");
  jni->DeleteLocalRef(parent_class);

  jclass resources_class = jni->FindClass("android/content/res/Resources");
  get_metrics = jni->GetMethodID(resources_class, "getDisplayMetrics", "()Landroid/util/DisplayMetrics;");
  jni->DeleteLocalRef(resources_class);

  jclass metrics_class = jni->FindClass("android/util/DisplayMetrics");
  density = jni->GetFieldID(metrics_class, "density", "F");
  jni->DeleteLocalRef(metrics_class);

  jclass rect_class = jni->FindClass("android/graphics/Rect");
  rect_class_ref = (jclass) jni->NewGlobalRef(rect_class);
  rect_init = jni->GetMethodID(rect_class, "<init>", "(IIII)V");
  jni->DeleteLocalRef(rect_class);

  jclass collections_class = jni->FindClass("java/util/Collections");
  collections_class_ref = (jclass) jni->NewGlobalRef(collections_class);
  singleton_list = jni->GetStaticMethodID(collections_class, "singletonList", "(Ljava/lang/Object;)Ljava/util/List;");
  jni->DeleteLocalRef(collections_class);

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
  V("edge", bare_hold_touch_android_edge)
#undef V

  return exports;
}

BARE_MODULE(bare_hold_touch_android, bare_hold_touch_android_exports)

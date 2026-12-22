#import <assert.h>
#import <bare.h>
#import <js.h>
#import <stdlib.h>
#import <string.h>
#import <utf.h>

#import <AppKit/AppKit.h>

static js_threadsafe_function_t *picked_tsfn = NULL;

static js_value_t *
undefined(js_env_t *env) {
  js_value_t *result;
  int err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

// Which pick it answers, and the path, our own to free, or NULL when
// cancelled.
typedef struct {
  int32_t id;
  char *path;
} picked_t;

static void
picked_free(picked_t *picked) {
  free(picked->path);
  free(picked);
}

static void
picked_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  picked_t *picked = (picked_t *) data;
  if (fn == NULL) {
    picked_free(picked);
    return;
  }

  int err;
  js_value_t *argv[2];
  err = js_create_int32(env, picked->id, &argv[0]);
  assert(err == 0);
  if (picked->path == NULL) {
    err = js_get_null(env, &argv[1]);
    assert(err == 0);
  } else {
    err = js_create_string_utf8(env, (const utf8_t *) picked->path, strlen(picked->path), &argv[1]);
    assert(err == 0);
  }
  picked_free(picked);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

// init(onpicked)
static js_value_t *
bare_pick_file_darwin_init(js_env_t *env, js_callback_info_t *info) {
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

// pick(id): the file dialog, on the main thread.
static js_value_t *
bare_pick_file_darwin_pick(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  dispatch_async(dispatch_get_main_queue(), ^{
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = YES;
    panel.canChooseDirectories = NO;
    panel.treatsFilePackagesAsDirectories = YES;
    panel.allowsMultipleSelection = NO;
    [panel beginWithCompletionHandler:^(NSModalResponse response) {
      picked_t *picked = calloc(1, sizeof(picked_t));
      picked->id = id;
      if (response == NSModalResponseOK && panel.URL != nil) {
        picked->path = strdup(panel.URL.fileSystemRepresentation);
      }
      if (js_call_threadsafe_function(picked_tsfn, picked, js_threadsafe_function_nonblocking) != 0) {
        picked_free(picked);
      }
    }];
  });

  return undefined(env);
}

static js_value_t *
bare_pick_file_darwin_exports(js_env_t *env, js_value_t *exports) {
  int err;

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("init", bare_pick_file_darwin_init)
  V("pick", bare_pick_file_darwin_pick)
#undef V

  return exports;
}

BARE_MODULE(bare_pick_file_darwin, bare_pick_file_darwin_exports)

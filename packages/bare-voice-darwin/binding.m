#import <assert.h>
#import <bare.h>
#import <js.h>
#import <stdint.h>
#import <stdlib.h>
#import <utf.h>

#import <AVFoundation/AVFoundation.h>

static js_threadsafe_function_t *said_tsfn = NULL;

// What plays, touched on the main thread and asked how far it is from JS's own:
// under `lock`.
static NSObject *lock = nil;
static AVAudioPlayer *player = nil;
// Where the last one was.
static double last = 0;

static js_value_t *
undefined(js_env_t *env) {
  js_value_t *result;
  int err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

static void
said_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  if (fn == NULL) return;

  int err;
  intptr_t packed = (intptr_t) data;
  js_value_t *argv[2];
  err = js_create_int32(env, (int32_t) (packed >> 1), &argv[0]);
  assert(err == 0);
  err = js_get_boolean(env, (packed & 1) != 0, &argv[1]);
  assert(err == 0);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

// Which play it answers, and whether it can be heard; 0 for the end of one.
static void
say(int32_t id, BOOL done) {
  intptr_t packed = ((intptr_t) id << 1) | (done ? 1 : 0);
  js_call_threadsafe_function(said_tsfn, (void *) packed, js_threadsafe_function_nonblocking);
}

@interface BareVoiceEnd : NSObject <AVAudioPlayerDelegate>
@end

@implementation BareVoiceEnd

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)which successfully:(BOOL)successfully {
  @synchronized(lock) {
    if (which != player) return;
    player = nil;
    last = which.duration;
  }
  say(0, YES);
}

@end

static BareVoiceEnd *delegate = nil;

static void
halt(void) {
  @synchronized(lock) {
    if (player == nil) return;
    last = player.currentTime;
    [player stop];
    player = nil;
  }
}

// init(onsaid)
static js_value_t *
bare_voice_darwin_init(js_env_t *env, js_callback_info_t *info) {
  int err;

  if (said_tsfn != NULL) return undefined(env);

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  err = js_create_threadsafe_function(env, argv[0], 0, 1, NULL, NULL, NULL, said_cb, &said_tsfn);
  assert(err == 0);
  err = js_unref_threadsafe_function(env, said_tsfn);
  assert(err == 0);

  return undefined(env);
}

// play(id, file, at, speed): `at` in seconds.
static js_value_t *
bare_voice_darwin_play(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 4;
  js_value_t *argv[4];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  int32_t id;
  err = js_get_value_int32(env, argv[0], &id);
  assert(err == 0);

  size_t len;
  err = js_get_value_string_utf8(env, argv[1], NULL, 0, &len);
  assert(err == 0);
  utf8_t *str = malloc(len + 1);
  err = js_get_value_string_utf8(env, argv[1], str, len + 1, &len);
  assert(err == 0);
  NSString *file = [NSString stringWithUTF8String:(const char *) str];
  free(str);

  double at;
  err = js_get_value_double(env, argv[2], &at);
  assert(err == 0);

  double speed;
  err = js_get_value_double(env, argv[3], &speed);
  assert(err == 0);

  dispatch_async(dispatch_get_main_queue(), ^{
    halt();
    AVAudioPlayer *next = [[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:file]
                                                                 error:nil];
    BOOL plays = NO;
    if (next != nil) {
      next.delegate = delegate;
      next.enableRate = YES;
      next.rate = (float) speed;
      next.currentTime = at;
      plays = [next play];
    }
    @synchronized(lock) {
      last = at;
      if (plays) player = next;
    }
    say(id, plays);
  });

  return undefined(env);
}

// setSpeed(speed)
static js_value_t *
bare_voice_darwin_set_speed(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 1;
  js_value_t *argv[1];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  double speed;
  err = js_get_value_double(env, argv[0], &speed);
  assert(err == 0);

  dispatch_async(dispatch_get_main_queue(), ^{
    @synchronized(lock) {
      player.rate = (float) speed;
    }
  });

  return undefined(env);
}

static js_value_t *
bare_voice_darwin_stop(js_env_t *env, js_callback_info_t *info) {
  dispatch_async(dispatch_get_main_queue(), ^{
    halt();
  });

  return undefined(env);
}

// at(): how far in it is, in seconds.
static js_value_t *
bare_voice_darwin_at(js_env_t *env, js_callback_info_t *info) {
  double at;
  @synchronized(lock) {
    at = player == nil ? last : player.currentTime;
  }

  js_value_t *result;
  int err = js_create_double(env, at, &result);
  assert(err == 0);
  return result;
}

static js_value_t *
bare_voice_darwin_exports(js_env_t *env, js_value_t *exports) {
  int err;

  if (lock == nil) {
    lock = [NSObject new];
    delegate = [BareVoiceEnd new];
  }

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("init", bare_voice_darwin_init)
  V("play", bare_voice_darwin_play)
  V("setSpeed", bare_voice_darwin_set_speed)
  V("stop", bare_voice_darwin_stop)
  V("at", bare_voice_darwin_at)
#undef V

  return exports;
}

BARE_MODULE(bare_voice_darwin, bare_voice_darwin_exports)

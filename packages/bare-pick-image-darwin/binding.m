#import <assert.h>
#import <bare.h>
#import <js.h>
#import <stdlib.h>
#import <string.h>

#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static js_threadsafe_function_t *picked_tsfn = NULL;
static js_threadsafe_function_t *shrunk_tsfn = NULL;

static js_value_t *
undefined(js_env_t *env) {
  js_value_t *result;
  int err = js_get_undefined(env, &result);
  assert(err == 0);
  return result;
}

static void
picked_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  NSData *jpeg = (__bridge_transfer NSData *) data;
  if (fn == NULL) return;

  int err;
  js_value_t *argv[1];
  if (jpeg == nil || [jpeg isKindOfClass:[NSNull class]]) {
    err = js_get_null(env, &argv[0]);
    assert(err == 0);
  } else {
    void *bytes;
    err = js_create_arraybuffer(env, jpeg.length, &bytes, &argv[0]);
    assert(err == 0);
    memcpy(bytes, jpeg.bytes, jpeg.length);
  }

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 1, argv, &result);
}

static void
done(NSData *jpeg) {
  id value = jpeg == nil ? (id) [NSNull null] : jpeg;
  void *data = (__bridge_retained void *) value;
  if (js_call_threadsafe_function(picked_tsfn, data, js_threadsafe_function_nonblocking) != 0) {
    CFRelease(data);
  }
}

// How making a small copy went: { id, problem }, the problem left out when
// there was none.
static void
shrunk_cb(js_env_t *env, js_value_t *fn, void *ctx, void *data) {
  NSDictionary *said = (__bridge_transfer NSDictionary *) data;
  if (fn == NULL) return;

  int err;
  js_value_t *argv[2];
  err = js_create_int32(env, [said[@"id"] intValue], &argv[0]);
  assert(err == 0);
  NSString *problem = said[@"problem"];
  if (problem == nil) {
    err = js_get_null(env, &argv[1]);
  } else {
    err = js_create_string_utf8(env, (const utf8_t *) problem.UTF8String, (size_t) -1, &argv[1]);
  }
  assert(err == 0);

  js_value_t *global;
  js_get_global(env, &global);
  js_value_t *result;
  js_call_function(env, global, fn, 2, argv, &result);
}

static void
shrunk(int id, NSString *problem) {
  NSDictionary *said = problem == nil ? @{@"id" : @(id)} : @{@"id" : @(id), @"problem" : problem};
  void *data = (__bridge_retained void *) said;
  if (js_call_threadsafe_function(shrunk_tsfn, data, js_threadsafe_function_nonblocking) != 0) {
    CFRelease(data);
  }
}

// Whether the picture says it's a size that's safe to read: a few kilobytes
// can say any. A phone's largest photos fit.
static bool
within(CGImageSourceRef source) {
  NSDictionary *about =
    (__bridge_transfer NSDictionary *) CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
  double w = [about[(id) kCGImagePropertyPixelWidth] doubleValue];
  double h = [about[(id) kCGImagePropertyPixelHeight] doubleValue];
  return w > 0 && h > 0 && w * h <= 250e6;
}

// `image` drawn at `w` by `h`, as a JPEG of at most `max` bytes, lowering
// the quality until it fits; nil if it never does. Drawn from pixels, the
// photo's metadata (where and when it was taken) stays behind.
static NSData *
jpeg(CGImageRef image, size_t w, size_t h, int max) {
  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
                                                                  pixelsWide:w
                                                                  pixelsHigh:h
                                                               bitsPerSample:8
                                                             samplesPerPixel:4
                                                                    hasAlpha:YES
                                                                    isPlanar:NO
                                                              colorSpaceName:NSDeviceRGBColorSpace
                                                                 bytesPerRow:0
                                                                bitsPerPixel:0];
  NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
  CGContextRef cg = context.CGContext;
  CGContextSetInterpolationQuality(cg, kCGInterpolationHigh);
  CGContextSetRGBFillColor(cg, 1, 1, 1, 1);
  CGContextFillRect(cg, CGRectMake(0, 0, w, h));
  CGContextDrawImage(cg, CGRectMake(0, 0, w, h), image);
  CGContextFlush(cg);

  for (int quality = 85; quality >= 20; quality -= 10) {
    NSData *data = [rep representationUsingType:NSBitmapImageFileTypeJPEG
                                     properties:@{NSImageCompressionFactor : @(quality / 100.0)}];
    if (data != nil && (int) data.length <= max) return data;
  }
  return nil;
}

// The whole picture, fitted within `size` by `size`, as a JPEG of at most
// `max` bytes; nil if it never fits. Image I/O makes a small copy turned the
// way the camera was held, without decoding the whole photo.
static NSData *
shrink(NSURL *url, int size, int max) {
  CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef) url, NULL);
  if (source == NULL) return nil;
  if (!within(source)) {
    CFRelease(source);
    return nil;
  }
  NSDictionary *opts = @{
    (id) kCGImageSourceCreateThumbnailFromImageAlways : @YES,
    (id) kCGImageSourceCreateThumbnailWithTransform : @YES,
    (id) kCGImageSourceThumbnailMaxPixelSize : @(size)
  };
  CGImageRef thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef) opts);
  CFRelease(source);
  if (thumb == NULL) return nil;

  NSData *data = jpeg(thumb, CGImageGetWidth(thumb), CGImageGetHeight(thumb), max);
  CGImageRelease(thumb);
  return data;
}

// The square at `x`, `y`, `side` pixels across, of a picture `shrink` made,
// at `size` across, as a JPEG of at most `max` bytes; nil if it never fits
// or the picture doesn't decode.
static NSData *
crop(NSData *picture, int x, int y, int side, int size, int max) {
  CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef) picture, NULL);
  if (source == NULL) return nil;
  CGImageRef image = CGImageSourceCreateImageAtIndex(source, 0, NULL);
  CFRelease(source);
  if (image == NULL) return nil;

  CGImageRef square = CGImageCreateWithImageInRect(image, CGRectMake(x, y, side, side));
  CGImageRelease(image);
  if (square == NULL) return nil;

  NSData *data = jpeg(square, size, size, max);
  CGImageRelease(square);
  return data;
}

// init(onpicked, onshrunk)
static js_value_t *
bare_pick_image_darwin_init(js_env_t *env, js_callback_info_t *info) {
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

// pick(size, max): a file dialog for pictures, on the main thread.
static js_value_t *
bare_pick_image_darwin_pick(js_env_t *env, js_callback_info_t *info) {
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

  dispatch_async(dispatch_get_main_queue(), ^{
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = YES;
    panel.canChooseDirectories = NO;
    panel.allowsMultipleSelection = NO;
    panel.allowedContentTypes = @[ UTTypeImage ];
    [panel beginWithCompletionHandler:^(NSModalResponse response) {
      if (response != NSModalResponseOK || panel.URL == nil) {
        done(nil);
        return;
      }
      NSURL *url = panel.URL;
      // Off the main thread: decoding a big photo takes a moment.
      dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        done(shrink(url, size, max));
      });
    }];
  });

  return undefined(env);
}

static NSString *
string_arg(js_env_t *env, js_value_t *value) {
  size_t len;
  int err = js_get_value_string_utf8(env, value, NULL, 0, &len);
  assert(err == 0);
  utf8_t *chars = malloc(len + 1);
  err = js_get_value_string_utf8(env, value, chars, len + 1, NULL);
  assert(err == 0);
  NSString *result = [[NSString alloc] initWithBytes:chars length:len encoding:NSUTF8StringEncoding];
  free(chars);
  return result;
}

// shrink(id, from, to, size, max)
static js_value_t *
bare_pick_image_darwin_shrink(js_env_t *env, js_callback_info_t *info) {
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

  @autoreleasepool {
    NSString *from = string_arg(env, argv[1]);
    NSString *to = string_arg(env, argv[2]);
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      NSData *data = shrink([NSURL fileURLWithPath:from], size, max);
      if (data == nil) shrunk(id, @"it can't be read");
      else if (![data writeToFile:to atomically:YES]) shrunk(id, @"it can't be saved");
      else shrunk(id, nil);
    });
  }

  return undefined(env);
}

// crop(picture, x, y, side, size, max): the JPEG, or null.
static js_value_t *
bare_pick_image_darwin_crop(js_env_t *env, js_callback_info_t *info) {
  int err;

  size_t argc = 6;
  js_value_t *argv[6];
  err = js_get_callback_info(env, info, &argc, argv, NULL, NULL);
  assert(err == 0);

  void *bytes;
  size_t len;
  err = js_get_typedarray_info(env, argv[0], NULL, &bytes, &len, NULL, NULL);
  assert(err == 0);

  int32_t n[5];
  for (int i = 0; i < 5; i++) {
    err = js_get_value_int32(env, argv[i + 1], &n[i]);
    assert(err == 0);
  }

  // On the JS thread, which drains no pool of its own.
  js_value_t *result;
  @autoreleasepool {
    NSData *picture = [NSData dataWithBytesNoCopy:bytes length:len freeWhenDone:NO];
    NSData *data = crop(picture, n[0], n[1], n[2], n[3], n[4]);

    if (data == nil) {
      err = js_get_null(env, &result);
      assert(err == 0);
    } else {
      void *out;
      err = js_create_arraybuffer(env, data.length, &out, &result);
      assert(err == 0);
      memcpy(out, data.bytes, data.length);
    }
  }
  return result;
}

static js_value_t *
bare_pick_image_darwin_exports(js_env_t *env, js_value_t *exports) {
  int err;

#define V(name, fn) \
  { \
    js_value_t *val; \
    err = js_create_function(env, name, -1, fn, NULL, &val); \
    assert(err == 0); \
    err = js_set_named_property(env, exports, name, val); \
    assert(err == 0); \
  }

  V("init", bare_pick_image_darwin_init)
  V("pick", bare_pick_image_darwin_pick)
  V("crop", bare_pick_image_darwin_crop)
  V("shrink", bare_pick_image_darwin_shrink)
#undef V

  return exports;
}

BARE_MODULE(bare_pick_image_darwin, bare_pick_image_darwin_exports)

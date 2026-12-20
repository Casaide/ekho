#import <assert.h>
#import <bare.h>
#import <js.h>
#import <stdlib.h>
#import <string.h>

#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static js_threadsafe_function_t *picked_tsfn = NULL;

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

// The middle square of the picture, `size` across, as a JPEG of at most
// `max` bytes, lowering the quality until it fits; nil if it never does.
// Image I/O makes a small copy turned the way the camera was held, without
// decoding the whole photo; drawn from pixels, the photo's metadata stays
// behind.
static NSData *
shrink(NSURL *url, int size, int max) {
  CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef) url, NULL);
  if (source == NULL) return nil;
  NSDictionary *opts = @{
    (id) kCGImageSourceCreateThumbnailFromImageAlways : @YES,
    (id) kCGImageSourceCreateThumbnailWithTransform : @YES,
    (id) kCGImageSourceThumbnailMaxPixelSize : @(size * 4)
  };
  CGImageRef thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef) opts);
  CFRelease(source);
  if (thumb == NULL) return nil;

  size_t w = CGImageGetWidth(thumb), h = CGImageGetHeight(thumb);
  size_t side = MIN(w, h);
  CGImageRef square = CGImageCreateWithImageInRect(thumb, CGRectMake((w - side) / 2, (h - side) / 2, side, side));
  CGImageRelease(thumb);
  if (square == NULL) return nil;

  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
                                                                  pixelsWide:size
                                                                  pixelsHigh:size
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
  CGContextFillRect(cg, CGRectMake(0, 0, size, size));
  CGContextDrawImage(cg, CGRectMake(0, 0, size, size), square);
  CGContextFlush(cg);
  CGImageRelease(square);

  for (int quality = 85; quality >= 20; quality -= 10) {
    NSData *jpeg = [rep representationUsingType:NSBitmapImageFileTypeJPEG
                                     properties:@{NSImageCompressionFactor : @(quality / 100.0)}];
    if (jpeg != nil && (int) jpeg.length <= max) return jpeg;
  }
  return nil;
}

// init(onpicked)
static js_value_t *
bare_pick_image_darwin_init(js_env_t *env, js_callback_info_t *info) {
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
#undef V

  return exports;
}

BARE_MODULE(bare_pick_image_darwin, bare_pick_image_darwin_exports)

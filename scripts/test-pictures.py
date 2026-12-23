#!/usr/bin/env python3
# Photos as phones take them, all made up, to try the picture picker with
# (scripts/pictures-android.sh): 12 megapixels and several megabytes each.
# Usage: test-pictures.py <folder>. Needs pillow, pillow-heif, numpy, ffmpeg.
import os, struct, subprocess, sys
import numpy as np
import pillow_heif
from PIL import Image

out = sys.argv[1]
W, H = 3024, 4032

def scene(bits=8):
    rng = np.random.default_rng(7)
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    rows = []
    for a, b in ((y, x), (x, y), (1 - y, x)):
        grain = rng.integers(-18, 18, (H, W), dtype=np.int16)
        rows.append(np.clip((a * 150 + b * 80 + 12).astype(np.int16) + grain, 0, 255))
    return np.stack(rows, -1).astype(np.uint8 if bits == 8 else np.uint16)

picture = scene()
image = Image.fromarray(picture)
image.save(out + '/big.jpg', quality=90)
image.save(out + '/big.png', compress_level=1)
pillow_heif.from_pillow(image).save(out + '/photo.heic', quality=80)
pillow_heif.encode(
    'RGB;16', (W, H), (scene(16) << 8).tobytes(), out + '/deep.heic', quality=80
)

# Smooth and small, to tell a size limit from a format one.
Image.fromarray(picture).resize((756, 1008)).save(out + '/small-source.png')
pillow_heif.from_pillow(Image.open(out + '/small-source.png')).save(out + '/small.heic', quality=60)
pillow_heif.from_pillow(Image.open(out + '/small-source.png').resize((W, H))).save(out + '/smooth.heic', quality=60)
os.unlink(out + '/small-source.png')

# A motion photo: the still, then a video in a box of its own.
video = out + '/clip.mp4'
subprocess.run(
    ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1440x1080:rate=30',
     '-t', '2', '-pix_fmt', 'yuv420p', video], check=True)
clip = open(video, 'rb').read()
os.unlink(video)
still = open(out + '/photo.heic', 'rb').read()
with open(out + '/motion.heic', 'wb') as f:
    f.write(still + struct.pack('>I', len(clip) + 8) + b'mpvd' + clip)
with open(out + '/motion.jpg', 'wb') as f:
    f.write(open(out + '/big.jpg', 'rb').read() + clip)

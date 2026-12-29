# Builds lib/relief.bin, what the land is like anywhere: plain, by the sea or
# in mountains, for the picture on a place's card. From the Terrain Tiles on
# AWS (registry.opendata.aws/terrain-tiles), zoom 5; not run by the app or CI:
#
#   get https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/{x}/{y}.png
#   as <folder>/{x}-{y}.png, all 32 by 32
#   python3 scripts/relief.py <folder>
#
# A cell each 0.2 degrees, from the south west: runs of one kind along each
# row, each run its length times three and its kind, as a varint.

import os
import sys

import numpy as np
from PIL import Image

STEP = 0.2
ROWS, COLUMNS = int(180 / STEP), int(360 / STEP)
PLAIN, SEA, HIGH = 0, 1, 2
# Metres between the lowest and highest near by, for mountains.
STEEP = 700

side = 32 * 256
height = np.zeros((side, side), np.float32)
for x in range(32):
    for y in range(32):
        rgb = np.asarray(Image.open(f'{sys.argv[1]}/{x}-{y}.png').convert('RGB')).astype(np.float32)
        height[y * 256 : (y + 1) * 256, x * 256 : (x + 1) * 256] = (
            rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
        )

out = bytearray()


def varint(n):
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)


kinds = np.zeros((ROWS, COLUMNS), np.uint8)
for row in range(ROWS):
    lat = -90 + (row + 0.5) * STEP
    if abs(lat) > 84:
        continue
    y = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * side
    # As far round on the ground everywhere: some 20 km each way.
    reach = max(3, round(20 / (40075 * np.cos(np.radians(lat)) / side)))
    band = height[max(0, int(y) - reach) : int(y) + reach + 1]
    wide = np.concatenate([band[:, -reach:], band, band[:, :reach]], axis=1)
    for column in range(COLUMNS):
        x = int((column + 0.5) * STEP / 360 * side)
        near = wide[:, x : x + 2 * reach + 1]
        wet = np.mean(near < -1.5)
        # Mountains only where they're closer.
        inner = near[reach // 3 : -(reach // 3), reach // 3 : -(reach // 3)]
        land = inner[inner >= 0]
        if wet > 0.06:
            kinds[row, column] = SEA
        elif land.size and land.max() - land.min() > STEEP:
            kinds[row, column] = HIGH
for line in kinds:
    ends = [*np.flatnonzero(np.diff(line)) + 1, COLUMNS]
    start = 0
    for end in ends:
        varint(int(end - start) * 3 + int(line[start]))
        start = end
path = os.path.join(os.path.dirname(__file__), '..', 'lib', 'relief.bin')
with open(path, 'wb') as file:
    file.write(out)
print(len(out), 'bytes')
for name, lat, lon in [
    ('Bansko', 41.84, 23.49), ('Sofia', 42.7, 23.32), ('Plovdiv', 42.14, 24.75), ('Varna', 43.21, 27.91),
    ('Burgas', 42.5, 27.47), ('Ruse', 43.85, 25.97), ('London', 51.5, -0.12), ('Amsterdam', 52.37, 4.9),
    ('Denver', 39.74, -104.99), ('Innsbruck', 47.27, 11.39), ('Vratsa', 43.2, 23.55), ('Zurich', 47.37, 8.54),
    ('Madrid', 40.4, -3.7), ('Kathmandu', 27.7, 85.3), ('Berlin', 52.5, 13.4), ('Tokyo', 35.68, 139.7),
]:
    print(name, ['plain', 'sea', 'high'][kinds[int((lat + 90) / STEP), int((lon + 180) / STEP)]])

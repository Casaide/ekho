# Builds lib/letters.bin: the outlines of the letters cards are lettered in
# (lib/cards/letters.ts). From Google Fonts, each under the SIL Open Font
# License (docs/fonts.md); not run by the app or CI. Needs fonttools:
#
#   python3 scripts/letters.py <a folder with the .ttf files named below>
#
# A face: how many letters, then each letter's code, its width, and its
# outline as contours of points, a tenth of a percent of the letter's size to
# a step. Curves are cut into straight lines here, so the app only fills.

import os
import sys
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FACES = [
    ('sofia.ttf', 800),
    ('bitter.ttf', 800),
    ('playfair.ttf', 800),
    ('oswald.ttf', 600),
    ('alegreya.ttf', None),
    ('ptserif.ttf', None),
    ('caveat.ttf', 700),
    ('commissioner.ttf', 700),
]
LETTERS = [
    *range(0x20, 0x7F), *range(0xA0, 0x180), *range(0x218, 0x21C), *range(0x384, 0x3CF),
    *range(0x400, 0x460), 0x490, 0x491, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026,
]
# Dates and a stamp need few.
FEW = {'caveat.ttf': range(0x20, 0x7F), 'commissioner.ttf': range(0x20, 0x7F)}
UNIT = 1000


class Lines(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.contours = []

    def _moveTo(self, p):
        self.contours.append([p])

    def _lineTo(self, p):
        self.contours[-1].append(p)

    def _curveToOne(self, a, b, c):
        s = self.contours[-1][-1]
        n = 7
        for i in range(1, n + 1):
            t = i / n
            u = 1 - t
            self._lineTo(tuple(u**3 * s[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t**3 * c[k] for k in (0, 1)))

    def _qCurveToOne(self, a, b):
        s = self.contours[-1][-1]
        far = abs(s[0] - 2 * a[0] + b[0]) + abs(s[1] - 2 * a[1] + b[1])
        n = max(1, min(8, round((far / self.per) ** 0.5 / 3)))
        for i in range(1, n + 1):
            t = i / n
            u = 1 - t
            self._lineTo(tuple(u * u * s[k] + 2 * u * t * a[k] + t * t * b[k] for k in (0, 1)))


def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return out


def signed(n):
    return varint(n * 2 if n >= 0 else -n * 2 - 1)


out = bytearray(varint(len(FACES)))
for name, weight in FACES:
    font = TTFont(os.path.join(sys.argv[1], name))
    if weight is not None:
        axes = {a.axisTag: a.defaultValue for a in font['fvar'].axes}
        font = instancer.instantiateVariableFont(font, {**axes, 'wght': weight})
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    per = UNIT / font['head'].unitsPerEm
    has = [c for c in FEW.get(name, LETTERS) if c in cmap]
    part = bytearray(varint(len(has)))
    last = 0
    for code in has:
        glyph = glyphs[cmap[code]]
        pen = Lines(glyphs)
        pen.per = 1 / per
        glyph.draw(pen)
        part += varint(code - last) + varint(round(glyph.width * per)) + varint(len(pen.contours))
        last = code
        x = y = 0
        for contour in pen.contours:
            points = []
            for p in contour:
                q = (round(p[0] * per), round(p[1] * per))
                if not points or points[-1] != q:
                    points.append(q)
            part += varint(len(points))
            for px, py in points:
                part += signed(px - x) + signed(py - y)
                x, y = px, py
    print(name, len(has), len(part))
    out += varint(len(part)) + part
path = os.path.join(os.path.dirname(__file__), '..', 'lib', 'cards', 'letters.bin')
os.makedirs(os.path.dirname(path), exist_ok=True)
open(path, 'wb').write(out)
print(len(out))

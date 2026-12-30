# The app's own font, Commissioner, as Android takes it: one file a weight in
# android/res/font/, with the letters ekho is likeliest to show. Anything else
# comes from the phone's own fonts. Run with the variable font from
# https://github.com/google/fonts/tree/main/ofl/commissioner:
#
#   pip install fonttools && python3 scripts/app-font.py Commissioner.ttf
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

LETTERS = [
    *range(0x20, 0x7F), *range(0xA0, 0x250), *range(0x2B0, 0x300), *range(0x300, 0x370),
    *range(0x370, 0x400), *range(0x400, 0x530), *range(0x1E00, 0x1F00), *range(0x2010, 0x2040),
    *range(0x2070, 0x20D0), *range(0x2100, 0x2200), 0x2212, 0x2248, 0x2260, 0x2264, 0x2265,
]

for name, weight in {'regular': 400, 'medium': 500, 'semibold': 600, 'bold': 700}.items():
    font = TTFont(sys.argv[1])
    font = instancer.instantiateVariableFont(
        font, {'wght': weight, 'slnt': 0, 'FLAR': 0, 'VOLM': 0}
    )
    options = subset.Options(layout_features=['kern', 'liga', 'mark', 'mkmk', 'ccmp', 'locl'])
    cut = subset.Subsetter(options)
    cut.populate(unicodes=LETTERS)
    cut.subset(font)
    font.save('android/res/font/commissioner_' + name + '.ttf')

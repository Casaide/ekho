# Fonts

ekho draws with these fonts, all under the [SIL Open Font License 1.1](fonts/OFL.txt).

| Where                           | Font                       | Copyright                                                                                  |
| ------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| The app's own words, on Android | Commissioner               | 2019 The Commissioner Project Authors, https://github.com/kosbarts/Commissioner            |
| ekho's name, and titles         | PT Serif                   | 2010 ParaType Ltd., http://www.paratype.com/public                                         |
| Names on cards                  | Playfair Display           | 2017 The Playfair Display Project Authors, https://github.com/clauseggers/Playfair-Display |
| Names on cards                  | Alegreya Sans SC           | 2013 The Alegreya Sans Project Authors, https://github.com/huertatipografica/Alegreya-Sans |
| Names on cards                  | Bitter                     | 2011 The Bitter Project Authors, https://github.com/solmatas/BitterPro                     |
| Names on cards                  | Oswald                     | 2016 The Oswald Project Authors, https://github.com/googlefonts/OswaldFont                 |
| Names on cards                  | Sofia Sans Extra Condensed | 2019 The Sofia Sans Project Authors, https://github.com/lettersoup/Sofia-Sans              |
| Dates written on cards          | Caveat                     | 2014 The Caveat Project Authors, https://github.com/googlefonts/caveat                     |

The names on cards are drawn by ekho from the fonts' outlines, in
`lib/cards/letters.bin`: `scripts/letters.py` makes it. Commissioner is in
`android/res/font/`, a file a weight: `scripts/app-font.py` makes those.

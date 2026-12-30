import theme, { apply, solid } from '../theme.ts'
import type { Paper } from '../cards/traits.ts'

const { colors } = theme

// Send, across, and what's round it under and beside the words.
const DISC = 40
const AROUND = 9

// Names in the app's own words that have capitals of their own.
const NAMES: Record<string, string> = {
  irc: 'IRC',
  lora: 'LoRa',
  usb: 'USB',
  tls: 'TLS',
  nostr: 'Nostr',
  bluetooth: 'Bluetooth',
  'wi-fi': 'Wi-Fi',
  bitchat: 'Bitchat',
  meshtastic: 'Meshtastic',
  meshcore: 'MeshCore'
}
// These begin with a small letter wherever they are.
const SMALL = /^(ekho|ntfy)\b/

// An address first, such as a server's.
const ADDRESS = /^[\w-]+[.:/]\S/

// `turn on irc` as `Turn on IRC`: the first letter of each sentence, and names. Not one inside
// an address or a channel's name, and nothing in `exact`: people's names, and what they wrote.
export function sentence(words: string, exact: string[] = []): string {
  const kept: [number, number][] = []
  for (const part of exact) {
    if (part === '') continue
    for (let at = words.indexOf(part); at !== -1; at = words.indexOf(part, at + part.length)) {
      kept.push([at, at + part.length])
    }
  }
  const isKept = (at: number) => kept.some(([from, to]) => at >= from && at < to)
  const capital = (all: string, before: string, letter: string, at: number) =>
    isKept(at + before.length) ? all : before + letter.toUpperCase()

  // Every change keeps the length, so where each part is stays true.
  const named = words.replace(
    /(?<![\w#@!./-])(?:wi-fi|[a-z]+)(?![\w#@/-]|\.\w)/g,
    (word, at: number) => (Object.hasOwn(NAMES, word) && !isKept(at) ? NAMES[word] : word)
  )
  const small = SMALL.test(named) || ADDRESS.test(named)
  const first = small ? named : named.replace(/^([^\p{L}\p{N}#@!/]*)(\p{Ll})/u, capital)
  return first.replace(/([.?] )(?!ekho\b|ntfy\b)(\p{Ll})/gu, capital)
}

// The look every screen is drawn in: flat, in ink on the page's own ground,
// soft at the corners, with a tone of the page for what holds words. The colour
// is the cards' (lib/cards/). Screens and components ask here for sizes and
// styles rather than writing them inline; the colours come from the theme, so
// read them when building.
const style = {
  space: { edge: 18, row: 12, gap: 12, tight: 6 },
  size: { title: 24, heading: 19, name: 17, body: 16, small: 14, tiny: 13, input: 17 },

  // Soft, as a card worn in a pocket.
  corner: { panel: 14, button: 12 },

  // Words of the app's own, never anyone's, as sentences. `exact`: names and
  // words of other people in them, as they are.
  say: sentence,

  // Over a group of things.
  label(words: string, exact: boolean | string[] = false) {
    return {
      words: exact === true ? words : sentence(words, exact || []),
      style: { color: colors.text, fontSize: 15, fontWeight: '600', marginTop: 20 }
    }
  },

  // A heading on a screen of groups, louder than anything in them, and what's
  // said under it.
  section(words: string) {
    return {
      words: sentence(words),
      title: { color: colors.text, fontSize: 19, fontWeight: '600' },
      hint: { color: colors.muted, fontSize: 14 }
    }
  },

  // What holds a group of rows, and the line between two of them.
  group: {
    box: () => ({}) as object,
    divider: () => ({ height: 1, backgroundColor: colors.line })
  },

  // A message in a conversation. Theirs are words on the page, beside their
  // picture; ours are in a soft shape, in our card's colour, against the right,
  // so it's plain at once whose is whose. Every line starts at the left: words
  // set against the right are hard to read once they wrap.
  message: {
    size: 16,
    line: 22,
    // The most a letter takes across.
    letter: 10,
    inside: 13,
    box(selected: boolean, mine: boolean): object {
      if (!mine) {
        // Room round the words for when it's tapped and shows, taken back outside
        // it so they stay in line with everything else.
        return {
          gap: 4,
          paddingVertical: 7,
          paddingHorizontal: 9,
          marginVertical: -3,
          marginHorizontal: -9,
          borderRadius: 14,
          backgroundColor: selected ? colors.well : undefined
        }
      }
      return {
        gap: 4,
        paddingVertical: 8,
        paddingHorizontal: this.inside,
        borderRadius: 18,
        backgroundColor: selected ? colors.line : colors.mine
      }
    }
  },

  // How it goes and who can read it, under the top of a chat once asked for.
  told() {
    return {
      box: {
        flexDirection: 'row',
        gap: 12,
        marginHorizontal: 12,
        marginTop: 10,
        marginBottom: 2,
        paddingLeft: 14,
        paddingRight: 6,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: colors.tint
      },
      path: { color: colors.text, fontSize: 15, fontWeight: '600' },
      how: { color: colors.muted, fontSize: 14 },
      words: { color: colors.soft, fontSize: 14, lineHeight: 20 },
      close: {
        width: 32,
        height: 32,
        marginTop: -5,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ scale: 0.6 }],
        cursor: 'pointer'
      }
    }
  },

  // One reaction to pick, in a row of them.
  reaction() {
    return {
      color: colors.text,
      fontSize: 22,
      flex: 1,
      height: 46,
      alignItems: 'center',
      justifyContent: 'center'
    }
  },

  // A screen's title.
  title(size = 21) {
    return { color: colors.text, fontSize: size, fontWeight: '600' }
  },

  // Under a top bar with no landscape in it.
  horizon() {
    return { height: 1, backgroundColor: colors.faint }
  },

  // One chat in the list: a card flush with the edge, its name, and the last
  // words in grey. One with something new is a little heavier, with a count.
  row(unread: boolean) {
    return {
      box: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: 14,
        paddingRight: 16,
        paddingVertical: 7
      },
      name: { color: colors.text, fontSize: 17, fontWeight: unread ? '600' : '500' },
      preview: { color: unread ? colors.text : colors.muted, fontSize: 14 },
      time: { color: unread ? colors.on : colors.muted, fontSize: 13 },
      count: { color: colors.ground, fontSize: 13, fontWeight: '600' },
      badge: {
        minWidth: 20,
        height: 20,
        borderRadius: 10,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.on
      }
    }
  },

  // A field to search with: a line to write on, not a box.
  search() {
    return {
      box: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        height: 54,
        paddingHorizontal: 18
      },
      line: { height: 1, backgroundColor: colors.text },
      hint: { color: colors.muted, fontSize: 17 },
      field: { color: colors.text, fontSize: 17, padding: 0 },
      cancel: { color: colors.text, fontSize: 16, paddingHorizontal: 16, paddingVertical: 16 }
    }
  },

  // The one thing a screen asks you to do: solid, as wide as the page, in the
  // colours of the card it's about.
  action(paper: Paper = theme.current.paper) {
    const [box, words] = solid(paper, theme.current.night)
    return {
      box: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 18,
        paddingVertical: 15,
        marginHorizontal: 14,
        marginVertical: 8,
        borderRadius: 16,
        backgroundColor: box,
        cursor: 'pointer'
      },
      label: { color: words, fontSize: 17, fontWeight: '600' }
    }
  },

  // Something said about the app, between two lines.
  panel() {
    return {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 14,
      backgroundColor: colors.ground,
      padding: 16
    }
  },

  // A menu that opens upwards from the row along the bottom, over the
  // conversation, `above` clear of what's under it.
  menu: {
    over(above: number) {
      return {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: above,
        padding: 8,
        justifyContent: 'flex-end',
        alignItems: 'flex-start'
      }
    },
    panel() {
      return {
        width: 290,
        // Into whatever room is left, as in a short window: a list gives way.
        flexShrink: 1,
        paddingVertical: 6,
        backgroundColor: colors.ground,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 18,
        overflow: 'hidden'
      }
    },
    // A long list, as tall as so many of its rows, scrolling past a few.
    list(rows: number) {
      return { height: Math.min(rows * 50, 350), flexShrink: 1 }
    },
    // Over what a row opened: the way back, its name, and a line under them.
    head() {
      return {
        box: {
          height: 42,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          cursor: 'pointer'
        },
        line: { height: 1, marginBottom: 6, backgroundColor: colors.line },
        label: { color: colors.soft, fontSize: 15, flex: 1 }
      }
    },
    // What's said there, and what to do about it.
    note() {
      return { paddingHorizontal: 16, paddingVertical: 8, flexShrink: 0 }
    },
    action() {
      return { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10 }
    },
    words() {
      return { color: colors.soft, fontSize: 15, lineHeight: 21 }
    },
    // `shut`: it can't be done here, and a tap says why.
    row(chosen: boolean, shut = false) {
      return {
        box: {
          height: 46,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          cursor: 'pointer'
        },
        icon: chosen ? colors.accent : shut ? colors.muted : colors.soft,
        label: {
          color: chosen ? colors.accent : shut ? colors.muted : colors.text,
          fontSize: 16,
          flex: 1
        },
        now: { color: chosen ? colors.accent : colors.muted, fontSize: shut ? 14 : 16 }
      }
    }
  },

  // What could complete the word being typed: a list as wide as the message
  // box, no taller than the conversation, scrolling past a few.
  offers: {
    over(above: number) {
      return {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: above,
        justifyContent: 'flex-end',
        paddingHorizontal: 8,
        paddingTop: 8,
        paddingBottom: 8
      }
    },
    panel(rows: number) {
      return {
        height: Math.min(rows, 5.5) * 48 + 14,
        flexShrink: 1,
        maxWidth: 420,
        paddingVertical: 6,
        backgroundColor: colors.ground,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 18,
        overflow: 'hidden'
      }
    },
    row(lit: boolean) {
      return {
        box: {
          height: 48,
          paddingHorizontal: 12,
          gap: 12,
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: lit ? colors.well : colors.ground,
          cursor: 'pointer'
        },
        label: { color: colors.text, fontSize: 17, flexShrink: 1 },
        about: { color: colors.soft, fontSize: 15, flex: 1 }
      }
    }
  },

  // Names mentioned, drawn over the message box's text on a desktop: as the
  // text is, in the colour they have once sent, hiding what's under them.
  marks: {
    layer() {
      return { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none' }
    },
    over() {
      const word = { fontSize: 17, flexShrink: 0 }
      return {
        row: {
          position: 'absolute',
          left: 8,
          top: 0,
          // A little above the middle, as the field has it.
          bottom: 2,
          flexDirection: 'row',
          alignItems: 'center'
        },
        before: { ...word, opacity: 0 },
        name: {
          ...word,
          color: colors.text,
          backgroundColor: colors.ground,
          // Over the last of the letter under it, wherever pixels round to.
          marginLeft: -1,
          paddingLeft: 1
        }
      }
    }
  },

  // Where something changes in a chat, such as the way it goes: a few words and
  // a thin line across.
  change() {
    return {
      box: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
      // However much is said, some of the line shows.
      line: { flex: 1, minWidth: 24, height: 1, backgroundColor: colors.line },
      words: { color: colors.soft, fontSize: 14, fontWeight: '600', flexShrink: 1 }
    }
  },

  // The message area: a rounded box at the bottom of the page, with the
  // options, the text and send, what it answers above it, and under it how
  // much of the limit is used.
  composer: {
    // Room over it, so a message above is never cut by its edge.
    frame() {
      return { paddingTop: 10 }
    },
    // Send, and what goes over it in a taller box, or `beside` it in one that
    // stays a line.
    end(beside: boolean) {
      return beside
        ? { flexDirection: 'row', alignItems: 'flex-end', gap: 8 }
        : { alignSelf: 'stretch', justifyContent: 'flex-end' }
    },
    // The count and the cross: the cross in the box's corner, straight over
    // send.
    corner(on: boolean, beside: boolean) {
      return beside
        ? {
            display: on ? 'flex' : 'none',
            flexDirection: 'row',
            alignItems: 'center',
            height: DISC,
            marginBottom: AROUND
          }
        : { display: on ? 'flex' : 'none', flexGrow: 1, width: DISC, alignItems: 'center' }
    },
    // The cross: small to look at, with room around it for a thumb.
    clear(on: boolean) {
      return {
        display: on ? 'flex' : 'none',
        width: 34,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ scale: 0.7 }],
        cursor: 'pointer'
      }
    },
    count(over: boolean) {
      return { color: over ? colors.failed : colors.muted, fontSize: 13 }
    },
    text(color: string) {
      return { color, fontSize: 17, paddingHorizontal: 18 }
    },
    // The translation that will go out, above the box: marked in IRC's amber,
    // the colour translation has always had here.
    preview() {
      return {
        box: { flexDirection: 'row', gap: 10, paddingTop: 8, paddingBottom: 4 },
        bar: { width: 2, backgroundColor: colors.irc },
        words: { flex: 1, gap: 2 },
        label: { color: colors.irc, fontSize: 13 },
        line: { color: colors.text, fontSize: 17 }
      }
    },
    // The one line; without options the text keeps to the edge's margin. The
    // options and send stay by its end as it grows.
    line(options: boolean) {
      return {
        flexDirection: 'row',
        alignItems: 'flex-end',
        marginHorizontal: 12,
        marginBottom: 8,
        borderRadius: 26,
        overflow: 'hidden',
        backgroundColor: colors.tint,
        paddingLeft: options ? 0 : 10,
        gap: 4
      }
    },
    // The options, at the start of the text's line: darker while one is on.
    options(on: boolean) {
      return {
        box: {
          width: 48,
          height: 58,
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer'
        },
        color: on ? colors.text : colors.soft
      }
    },
    // Something to know about what was just asked for.
    note() {
      return {
        box: { flexDirection: 'row', gap: 12, paddingVertical: 12, cursor: 'pointer' },
        bar: { width: 3, backgroundColor: colors.edge },
        words: { color: colors.text, fontSize: 15, lineHeight: 21, flex: 1 },
        close: {
          width: 18,
          height: 18,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: 0.7 }]
        }
      }
    },
    // Send, as large as the microphone and where that is, with room round it for
    // a thumb.
    send() {
      return { height: DISC + AROUND, paddingRight: 10, cursor: 'pointer' }
    },
    // What's seen of it: filled once there's something to send.
    disc(ready: boolean, color: string) {
      return {
        disc: {
          width: DISC,
          height: DISC,
          borderRadius: DISC / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: ready ? color : undefined
        },
        ink: ready ? colors.ground : colors.muted
      }
    },
    meter(color: string) {
      return {
        // Under the box, clear of its round ends.
        track: {
          flexDirection: 'row',
          height: 2,
          marginTop: -5,
          marginBottom: 3,
          marginHorizontal: 38
        },
        used: { backgroundColor: color }
      }
    }
  },

  // A top bar's drawn icon.
  icon() {
    return { color: colors.text, target: 44 }
  }
}

// By day or by night, by name, on the paper of your own card.
export function wear(name: string | null | undefined, paper?: Paper): void {
  apply(name, paper)
}

export default style

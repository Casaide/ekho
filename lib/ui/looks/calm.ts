import theme from '../../theme.ts'
import signal from './signal.ts'

const { colors } = theme

// Names in the app's own words that have capitals of their own.
const NAMES: Record<string, string> = {
  irc: 'IRC',
  lora: 'LoRa',
  usb: 'USB',
  tls: 'TLS',
  nostr: 'Nostr',
  bluetooth: 'Bluetooth',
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
  const named = words.replace(/(?<![\w#@!./-])[a-z]+(?![\w#@/-]|\.\w)/g, (word, at: number) =>
    Object.hasOwn(NAMES, word) && !isKept(at) ? NAMES[word] : word
  )
  const small = SMALL.test(named) || ADDRESS.test(named)
  const first = small ? named : named.replace(/^([^\p{L}\p{N}#@!/]*)(\p{Ll})/u, capital)
  return first.replace(/([.?] )(?!ekho\b|ntfy\b)(\p{Ll})/gu, capital)
}

// Colours for people in a channel you haven't saved, so they're told apart at
// a glance: paler than any that means something. Contacts have the accent, so
// a colour near it gives way to another.
const SAGE = '#A3CBAA'
const TEAL = '#93C9C5'
const MAUVE = '#CDB0D3'
const CLAY = '#DDB3A8'
const SAND = '#D2C6A2'
const OLIVE = '#B9C48F'
const SKY = '#A9C4D6'
const HEATHER = '#B4BADC'
const SOFT = [SAGE, TEAL, MAUVE, CLAY, SAND, OLIVE]
const TONES: Record<string, string[]> = {
  phosphor: [HEATHER, SKY, MAUVE, CLAY, SAND, OLIVE],
  purple: [SAGE, TEAL, SKY, CLAY, SAND, OLIVE],
  pink: [SAGE, TEAL, HEATHER, SKY, SAND, OLIVE]
}

// Calm: for people used to other messengers. The system's font, words written
// as sentences, messages in bubbles with the time under them, faces in circles,
// signals as soft bars, and nothing glowing. What it doesn't say is as in Signal.
export default {
  ...signal,
  name: 'calm',

  corner: { panel: 14, button: 20 },

  say: sentence,
  path: () => '',
  label(words: string, exact: boolean | string[] = false) {
    return {
      words: exact === true ? words : sentence(words, exact || []),
      style: { color: colors.soft, fontSize: 13, fontWeight: 'bold', marginTop: 14 }
    }
  },

  section(words: string) {
    const look = signal.section(words)
    return { ...look, words: sentence(words), title: { ...look.title, fontSize: 18 } }
  },

  group: {
    box: () => ({ paddingHorizontal: 16, borderRadius: 18, backgroundColor: colors.panel }),
    divider: () => ({ height: 1, backgroundColor: colors.line })
  },

  message: {
    tones: () => TONES[theme.current.theme.name] ?? SOFT,
    under: true,
    size: 16,
    line: 22,
    letter: 10,
    align: () => 'left',
    fits: true,
    quiet: true,
    inset: 0,
    box(mine: boolean, selected: boolean, failed: boolean): object {
      const ground = mine ? colors.mine : colors.theirs
      return {
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 18,
        maxWidth: '100%',
        alignSelf: mine ? 'flex-end' : 'flex-start',
        borderWidth: 1,
        borderColor: failed ? colors.failed : selected ? colors.accent : ground,
        backgroundColor: ground
      }
    },
    bar: () => null
  },

  reaction() {
    const look = signal.reaction()
    return { ...look, borderRadius: 23, borderColor: colors.theirs, backgroundColor: colors.theirs }
  },

  title(size = 24) {
    return {
      prompt: { color: colors.accent, fontSize: size, fontWeight: 'bold' },
      name: { color: colors.text, fontSize: size, fontWeight: 'bold' }
    }
  },

  // A plain line, so the bar ends somewhere.
  horizon() {
    return { height: 1, backgroundColor: colors.line, opacity: 1, shadowOpacity: 0 }
  },

  avatar(size: number) {
    const look = signal.avatar(size)
    const box = { ...look.box, borderRadius: size / 2, borderColor: colors.well }
    return { box, bars: true }
  },

  row(unread: boolean) {
    const look = signal.row(unread)
    return {
      ...look,
      bar: { ...look.bar, display: 'none' },
      name: { color: colors.text, fontSize: 16, fontWeight: 'bold' },
      preview: { color: unread ? colors.text : colors.muted, fontSize: 14 },
      time: { color: unread ? colors.accent : colors.muted, fontSize: 12 },
      count: { color: colors.ground, fontSize: 12, fontWeight: 'bold' },
      badge: {
        minWidth: 20,
        height: 20,
        paddingHorizontal: 6,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.accent
      },
      divider: { height: 0 }
    }
  },

  // A field to tap, as in other apps.
  search() {
    const look = signal.search()
    return {
      ...look,
      box: {
        ...look.box,
        height: 44,
        marginTop: 12,
        paddingHorizontal: 16,
        borderRadius: 22,
        backgroundColor: colors.panel
      },
      line: { ...look.line, height: 6, backgroundColor: colors.ground },
      slash: { ...look.slash, display: 'none' },
      hint: { color: colors.hint, fontSize: 15 },
      field: { ...look.field, fontSize: 15 },
      // Its middle level with the field's.
      cancel: { ...look.cancel, fontSize: 15, paddingVertical: 12, marginTop: 12 }
    }
  },

  panel() {
    return {
      ...signal.panel(),
      backgroundColor: colors.panel,
      borderColor: colors.line,
      borderRadius: 18
    }
  },

  menu: {
    ...signal.menu,
    panel(wide = false) {
      return { ...signal.menu.panel(wide), backgroundColor: colors.panel, borderRadius: 14 }
    }
  },

  offers: {
    ...signal.offers,
    panel(rows: number) {
      return { ...signal.offers.panel(rows), borderRadius: 14 }
    }
  },

  composer: {
    ...signal.composer,
    send(ready: boolean, color: string, word = 'send') {
      const look = signal.composer.send(ready, color)
      return {
        word: sentence(word),
        box: { ...look.box, borderRadius: 20 },
        label: { ...look.label, fontSize: 14, letterSpacing: 0 }
      }
    }
  }
} satisfies typeof signal

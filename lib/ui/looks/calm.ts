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
  bitchat: 'Bitchat'
}
// These begin with a small letter wherever they are.
const SMALL = /^(ekho|ntfy)\b/

// `turn on irc` as `Turn on IRC`: the first letter of each sentence, and names. Not one inside
// an address or a channel's name.
export function sentence(words: string): string {
  const named = words.replace(/(?<![\w#@!./-])[a-z]+(?![\w#@/-]|\.\w)/g, (word) =>
    Object.hasOwn(NAMES, word) ? NAMES[word] : word
  )
  const first = SMALL.test(named) ? named : named.replace(/^([^\p{L}\p{N}#@!/]*)(\p{Ll})/u, capital)
  return first.replace(/([.?] )(?!ekho\b|ntfy\b)(\p{Ll})/gu, capital)
}

function capital(_: string, before: string, letter: string): string {
  return before + letter.toUpperCase()
}

// Calm: for people used to other messengers. The system's font, words written
// as sentences, messages in bubbles with the time under them, faces in circles
// with a letter, and nothing glowing. What it doesn't say is as in Signal.
export default {
  ...signal,
  name: 'calm',

  corner: { panel: 14, button: 20 },

  say: sentence,
  path: () => '',
  label(words: string, exact = false) {
    return {
      words: exact ? words : sentence(words),
      style: { color: colors.soft, fontSize: 13, fontWeight: 'bold', marginTop: 14 }
    }
  },

  message: {
    under: true,
    size: 16,
    line: 22,
    letter: 9,
    align: () => 'left',
    fits: true,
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
    return { box, letter: true }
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
      field: { ...look.field, fontSize: 15 }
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
    panel(rows: number) {
      return { ...signal.menu.panel(rows), backgroundColor: colors.panel, borderRadius: 14 }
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
    send(ready: boolean, color: string) {
      const look = signal.composer.send(ready, color)
      return {
        word: 'Send',
        box: { ...look.box, borderRadius: 20 },
        label: { ...look.label, fontSize: 14, letterSpacing: 0 }
      }
    }
  }
} satisfies typeof signal

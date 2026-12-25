import theme from '../../theme.ts'

const { colors } = theme

// Signal: ekho's look. The logo's dot and fading arcs mark what's live,
// the accent lights only what needs you (unread, focus, send), boxes keep a
// thin border and a tinted ground. Only sizes, spacing and how each piece is
// drawn live here; colours come from the theme, read when a screen builds.
// Another look is another module of this shape, chosen in `../style.ts`.

const glow = (color: string, radius: number) =>
  theme.current.look.glow
    ? {
        shadowColor: color,
        shadowOpacity: 0.9,
        shadowRadius: radius,
        shadowOffset: { width: 0, height: 0 }
      }
    : { shadowOpacity: 0 }

export default {
  name: 'signal',

  space: { edge: 18, row: 12, gap: 12, tight: 6 },
  size: { title: 22, heading: 18, name: 14, body: 14, small: 12, tiny: 11, input: 15 },

  // How round the corners are: of a panel or a card, and of a button.
  corner: { panel: 6, button: 4 },

  // Words of the app's own, never anyone's: as written, all in small letters.
  say: (words: string, _exact: string[] = []) => words,
  // Where a screen is, before its name: `~/settings/`.
  path: (words: string) => words,
  // Over a group of things: `// your devices`.
  label(words: string, _exact: boolean | string[] = false) {
    return {
      words: '// ' + words,
      style: { color: colors.muted, fontSize: 11, fontWeight: 'normal', marginTop: 10 }
    }
  },

  // A heading on a screen of groups, louder than anything in them, and what's
  // said under it.
  section(words: string) {
    return {
      words: '// ' + words,
      title: { color: colors.text, fontSize: 15, fontWeight: 'bold' },
      hint: { color: colors.muted, fontSize: 12 }
    }
  },

  // What holds a group of rows, and the line between two of them.
  group: {
    box: () => ({}) as object,
    divider: () => ({ height: 1, backgroundColor: colors.faint })
  },

  // A message in a conversation.
  message: {
    // The colours people you haven't saved go by in a channel: none.
    tones: (): string[] => [],
    // Its time and how it went over it, where a name isn't there already.
    under: false,
    size: 14,
    line: 20,
    // The most a letter takes across.
    letter: 8.4,
    // Ours are set against the right.
    align: (mine: boolean) => (mine ? 'right' : 'left'),
    // As wide as its words, or as a message gets.
    fits: false,
    // Only what's needed to read a channel: a name once over what someone says
    // in one go, and the rest in the details.
    quiet: false,
    // What it answers and its reactions, in from its sides.
    inset: 12,
    box(_mine: boolean, selected: boolean, _failed: boolean): object {
      return {
        gap: 6,
        padding: 6,
        borderRadius: 6,
        backgroundColor: selected ? colors.panel : colors.ground
      }
    },
    // The bar beside it, in whose it is.
    bar(mine: boolean, failed: boolean): object | null {
      return {
        width: 2,
        backgroundColor: failed ? colors.failed : mine ? colors.accent : colors.edge
      }
    }
  },

  // One reaction to pick, in a row of them.
  reaction() {
    return {
      color: colors.text,
      fontSize: 20,
      flex: 1,
      height: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.edge,
      borderRadius: 6,
      backgroundColor: colors.well
    }
  },

  // A screen's title, `~/chats`: the prompt in the accent.
  title(size = 22) {
    return {
      prompt: { color: colors.accent, fontSize: size, fontWeight: 'bold' },
      name: { color: colors.text, fontSize: size, fontWeight: 'bold' }
    }
  },

  // Under a top bar: a lit hairline, so the bar reads as a horizon.
  horizon() {
    return { height: 1, backgroundColor: colors.accent, opacity: 0.4, ...glow(colors.accent, 8) }
  },

  // A signal or a picture in a rounded square: a thin border, a tinted ground.
  avatar(size: number) {
    return {
      box: {
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        borderWidth: 1,
        borderColor: colors.edge,
        backgroundColor: colors.well,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden'
      },
      // Someone without a picture: their signal in lit cells, or as soft bars.
      bars: false
    }
  },

  // One chat in the list. Unread: a lit bar on its left edge, its name in
  // the accent; otherwise plain, a divider under it.
  row(unread: boolean) {
    return {
      box: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
      bar: {
        position: 'absolute',
        left: 0,
        top: 14,
        bottom: 14,
        width: 3,
        borderRadius: 2,
        backgroundColor: colors.accent,
        display: unread ? 'flex' : 'none',
        ...glow(colors.accent, 6)
      },
      name: { color: unread ? colors.accent : colors.text, fontSize: 14, fontWeight: 'bold' },
      preview: { color: colors.soft, fontSize: 12 },
      time: { color: colors.muted, fontSize: 11 },
      count: { color: colors.accent, fontSize: 12, fontWeight: 'bold' },
      // Behind how many are unread; the logo's arcs beside it where there's none.
      badge: null as object | null,
      // On the corner of a face: someone online, a room live.
      here: {
        position: 'absolute',
        right: -3,
        bottom: -3,
        width: 13,
        height: 13,
        borderRadius: 7,
        borderWidth: 2,
        borderColor: colors.ground,
        backgroundColor: colors.accent,
        ...glow(colors.accent, 6)
      },
      divider: { height: 1, backgroundColor: colors.line, marginLeft: 18 } as object
    }
  },

  // Search before it's tapped: a line to write on, not a box.
  search() {
    return {
      // A full row's height with room above it, so it never sits squeezed
      // under the header.
      box: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, marginTop: 6 },
      // Painted borders are all round, so the line is a view of its own.
      line: { height: 1, backgroundColor: colors.line },
      slash: { color: colors.accent, fontSize: 15, fontWeight: 'bold' },
      hint: { color: colors.hint, fontSize: 14 },
      field: { fontFamily: theme.current.look.font, color: colors.text, fontSize: 14, padding: 0 },
      cancel: {
        color: colors.soft,
        fontSize: 14,
        paddingHorizontal: 8,
        paddingVertical: 14,
        marginTop: 6
      }
    }
  },

  // The one thing a screen asks you to do, plain to see: a lit panel in
  // the accent, not a block of colour.
  action() {
    return {
      box: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.accent,
        backgroundColor: colors.well,
        cursor: 'pointer',
        ...glow(colors.accent, 10)
      },
      label: { color: colors.accent, fontSize: 14, fontWeight: 'bold', flex: 1 }
    }
  },

  // A panel that says something about the app: how messages go out.
  panel() {
    return {
      backgroundColor: colors.well,
      borderWidth: 1,
      borderColor: colors.edge,
      borderRadius: 12,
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
    // `wide`: things to do side by side, across a phone's screen.
    panel(wide = false) {
      return {
        width: wide ? 420 : 320,
        maxWidth: '100%',
        // Into whatever room is left, as in a short window: a list gives way.
        flexShrink: 1,
        paddingVertical: 6,
        backgroundColor: colors.well,
        borderWidth: 1,
        borderColor: colors.edge
      }
    },
    // A long list, as tall as so many of its rows, scrolling past a few.
    list(rows: number) {
      return { height: Math.min(rows * 46, 322), flexShrink: 1 }
    },
    // What's done most, and the rest beside it.
    does() {
      return {
        row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 2 },
        main: {
          flex: 1.7,
          height: 46,
          paddingHorizontal: 4,
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 14
        }
      }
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
        label: { color: colors.soft, fontSize: 13, flex: 1 }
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
      return { color: colors.soft, fontSize: 13, lineHeight: 19 }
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
          fontSize: 14,
          flex: 1
        },
        now: { color: chosen ? colors.accent : colors.muted, fontSize: shut ? 12 : 14 }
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
        backgroundColor: colors.panel,
        borderWidth: 1,
        borderColor: colors.edge,
        borderRadius: 6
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
          backgroundColor: lit ? colors.well : colors.panel,
          cursor: 'pointer'
        },
        label: { color: colors.text, fontSize: 15, flexShrink: 1 },
        about: { color: colors.soft, fontSize: 13, flex: 1 }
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
      const word = { fontSize: 15, flexShrink: 0 }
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
          color: colors.lora,
          backgroundColor: colors.panel,
          // Over the last of the letter under it, wherever pixels round to.
          marginLeft: -1,
          paddingLeft: 1
        }
      }
    }
  },

  // Where things start afresh, as a puzzle reset: a line across the chat.
  change() {
    return {
      box: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
      // However much is said, some of the line shows at each side.
      line: { flex: 1, minWidth: 24, height: 1, backgroundColor: colors.accent, opacity: 0.6 },
      words: { color: colors.accent, fontSize: 12, flexShrink: 1, textAlign: 'center' }
    }
  },

  // Where a conversation is private again, or, the loudest thing in the chat,
  // not private from here on.
  turn(sealed: boolean) {
    const color = sealed ? colors.accent : colors.irc
    const loud = !sealed
    return {
      box: loud ? { marginHorizontal: -16, backgroundColor: colors.warn } : {},
      edge: { height: loud ? 1 : 0, backgroundColor: color },
      row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: loud ? 9 : 0
      },
      dash: { color, fontSize: 10, display: loud ? 'none' : 'flex' },
      words: { color, fontSize: loud ? 12 : 10, fontWeight: loud ? 'bold' : 'normal' }
    }
  },

  // The message area: edge to edge along the bottom, the route on top, the
  // text, a row of tools with send at its right, and how much of the limit
  // is used along the bottom edge.
  composer: {
    frame() {
      return { backgroundColor: colors.panel }
    },
    // Along its top edge, brighter while you type.
    rule(focused: boolean) {
      return { height: 1, backgroundColor: focused ? colors.edge : colors.line }
    },
    // Send, and what goes over it in a taller box, or `beside` it in one that
    // stays a line.
    end(beside: boolean) {
      return beside
        ? { flexDirection: 'row', alignItems: 'center', gap: 8 }
        : { alignItems: 'flex-end' }
    },
    // The count and the cross.
    corner(on: boolean) {
      return { display: on ? 'flex' : 'none', flexDirection: 'row', alignItems: 'center' }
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
      return { color: over ? colors.failed : colors.muted, fontSize: 11 }
    },
    text(color: string) {
      return { color, fontSize: 15, paddingHorizontal: 18 }
    },
    // The translation that will go out, above the box: marked in IRC's amber,
    // the colour translation has always had here.
    preview() {
      return {
        box: { flexDirection: 'row', gap: 10, paddingTop: 8, paddingBottom: 4 },
        bar: { width: 2, backgroundColor: colors.irc },
        words: { flex: 1, gap: 2 },
        label: { color: colors.irc, fontSize: 11 },
        line: { color: colors.text, fontSize: 15 }
      }
    },
    // The one line; without options the text keeps to the edge's margin. The
    // options and send stay by its end as it grows.
    line(options: boolean) {
      return {
        flexDirection: 'row',
        alignItems: 'flex-end',
        paddingLeft: options ? 0 : 10,
        paddingRight: 10,
        paddingVertical: 8,
        gap: 4
      }
    },
    // The options, at the start of the text's line: lit while one is on.
    options(on: boolean) {
      return {
        box: {
          width: 40,
          height: 40,
          marginLeft: 8,
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer'
        },
        color: on ? colors.irc : colors.soft
      }
    },
    // Who can read what's sent, once asked for: marked in its lock's colour.
    told() {
      return {
        box: { flexDirection: 'row', gap: 12, paddingTop: 12, paddingBottom: 12 },
        path: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: 'bold' },
        words: { color: colors.soft, fontSize: 13, lineHeight: 19 }
      }
    },
    // Something to know about what was just asked for.
    note() {
      const { box, words } = this.told()
      return {
        box: { ...box, cursor: 'pointer' },
        bar: { width: 3, borderRadius: 1.5, backgroundColor: colors.edge },
        words: { ...words, color: colors.text, flex: 1 },
        close: {
          width: 18,
          height: 18,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: 0.7 }]
        }
      }
    },
    send(ready: boolean, color: string, word = 'send') {
      return {
        word: word.toUpperCase(),
        box: {
          height: 40,
          paddingHorizontal: 16,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: ready ? color : colors.faint,
          cursor: 'pointer',
          ...(ready ? glow(color, 10) : { shadowOpacity: 0 })
        },
        label: {
          color: ready ? colors.ground : colors.muted,
          fontSize: 12,
          fontWeight: 'bold',
          letterSpacing: 2
        }
      }
    },
    meter(color: string) {
      return {
        track: { flexDirection: 'row', height: 2, backgroundColor: colors.line },
        used: { backgroundColor: color, ...glow(color, 6) }
      }
    }
  },

  // A top bar's drawn icon.
  icon() {
    return { color: colors.soft, target: 40 }
  }
}

import { breathes, colors, drawn, view, text, press } from './kit.ts'
import style from './style.ts'
import type { Marked } from '../networks.ts'

// Icons drawn from views rather than glyphs, so they look the same on every
// phone: `settings` three sliders, `info` an i in a ring, `attach` a plus (what
// else can go with a message), `clear` a cross, `map` a place's marker, `centre`
// a sight, `people` someone's head and shoulders, `camera`, `file` a page,
// `language` a globe, `react` a smiling face, `reply` an arrow back,
// `copy` two pages, `share` one dot leading to two, `edit` a pencil, `delete` a bin, `message` a bubble, `note` a page with its corner folded,
// `mic` a microphone, `send` an arrow up, `play` and `pause` as on any player,
// `down` an arrow head, `search` a glass, `read` a tick, `unread` a dot. In a bar each sits in the
// same square target, so it keeps its shape from screen to screen.
export type Kind =
  | 'settings'
  | 'info'
  | 'attach'
  | 'clear'
  | 'pin'
  | 'map'
  | 'centre'
  | 'people'
  | 'camera'
  | 'mic'
  | 'send'
  | 'play'
  | 'pause'
  | 'photos'
  | 'file'
  | 'language'
  | 'message'
  | 'note'
  | 'search'
  | 'read'
  | 'unread'
  | 'react'
  | 'reply'
  | 'copy'
  | 'share'
  | 'edit'
  | 'delete'
  | 'down'

// What a room can wait for before anything comes or goes in it.
export type Waited = 'radio' | 'irc' | 'internet'

// It, small and breathing, by the room's name: said by nothing else.
export function coming(what: Waited, color: string = colors.soft): any {
  if (what !== 'radio') {
    const mark = view({ alignSelf: 'center' }, [drawn(what, 15, color)])
    mark.icon = what
    return breathes(mark)
  }
  const mark = view({ width: 9, height: 16, alignSelf: 'center' }, [
    view({ position: 'absolute', left: 6, top: 0, width: 1.5, height: 7, backgroundColor: color }),
    view({
      position: 'absolute',
      left: 0,
      top: 5,
      width: 9,
      height: 11,
      borderRadius: 2,
      borderWidth: 1.5,
      borderColor: color
    })
  ])
  mark.icon = 'radio'
  return breathes(mark)
}

// The network someone is on, small enough to go after a name: Meshtastic a
// node linked to two others, MeshCore a ring round its core, Bitchat a speech
// bubble, Nostr its letter.
export function networkMark(network: Marked, color: string = colors.soft): any {
  const at = (style: object) => view({ position: 'absolute', ...style })
  const box = { width: 13, height: 13, alignSelf: 'center' }
  let node
  if (network === 'meshtastic') {
    const dot = (left: number, top: number) =>
      at({ left, top, width: 5, height: 5, borderRadius: 2.5, backgroundColor: color })
    const line = (left: number, turn: number) =>
      at({
        left,
        top: 5.75,
        width: 9,
        height: 1.5,
        backgroundColor: color,
        transform: [{ rotate: turn + 'deg' }]
      })
    node = view(box, [line(0, -63), line(4, 63), dot(4, 0), dot(0, 8), dot(8, 8)])
  } else if (network === 'meshcore') {
    const ring = { ...box, borderRadius: 6.5, borderWidth: 1.5, borderColor: color }
    node = view({ ...ring, alignItems: 'center', justifyContent: 'center' }, [
      view({ width: 5, height: 5, borderRadius: 2.5, backgroundColor: color })
    ])
  } else if (network === 'bitchat') {
    node = view(box, [
      at({
        left: 0,
        top: 1,
        width: 13,
        height: 10,
        borderWidth: 1.5,
        borderColor: color,
        borderTopLeftRadius: 5,
        borderTopRightRadius: 5,
        borderBottomRightRadius: 5,
        borderBottomLeftRadius: 0
      })
    ])
  } else {
    const upright = (left: number) =>
      at({ left, top: 1.5, width: 2, height: 10, backgroundColor: color })
    node = view(box, [
      upright(1.5),
      upright(9.5),
      at({
        left: 0.5,
        top: 5.5,
        width: 12,
        height: 2,
        backgroundColor: color,
        transform: [{ rotate: '51deg' }]
      })
    ])
  }
  node.network = network
  return node
}

// Someone, as wide as `size`: a head over shoulders.
export function person(color: string, size: number): any {
  const head = size / 2
  return view({ width: size, alignItems: 'center', gap: size / 12 }, [
    view({ width: head, height: head, borderRadius: head / 2, backgroundColor: color }),
    view({
      width: size,
      height: size * 0.45,
      borderTopLeftRadius: size * 0.42,
      borderTopRightRadius: size * 0.42,
      backgroundColor: color
    })
  ])
}

// More behind a row, or with `back` the way out of it.
export function chevron(color: string, back = false): any {
  const turn = back ? -45 : 45
  const bar = (top: number, deg: number) =>
    view({
      position: 'absolute',
      left: 0.25,
      top,
      width: 7.5,
      height: 1.5,
      borderRadius: 0.75,
      backgroundColor: color,
      transform: [{ rotate: deg + 'deg' }]
    })
  const node = view({ width: 8, height: 12 }, [bar(2.8, turn), bar(7.7, -turn)])
  node.chevron = back ? 'back' : 'more'
  return node
}

// A pushpin, leaning, `size` across: solid where something is pinned, an
// outline where it can be.
export function pushpin(color: string, size: number, pinned: boolean): any {
  const u = size / 20
  const line = Math.max(1.25, 1.75 * u)
  const at = (style: object) => view({ position: 'absolute', ...style })
  return view({ width: size, height: size, transform: [{ rotate: '35deg' }] }, [
    at({
      left: 4 * u,
      top: 0,
      width: 12 * u,
      height: 2.5 * u,
      borderRadius: 1.25 * u,
      backgroundColor: color
    }),
    at({
      left: 6 * u,
      top: 1 * u,
      width: 8 * u,
      height: 10 * u,
      borderWidth: line,
      borderColor: color,
      ...(pinned ? { backgroundColor: color } : {})
    }),
    at({
      left: 2.5 * u,
      top: 10 * u,
      width: 15 * u,
      height: 2.5 * u,
      borderRadius: 1.25 * u,
      backgroundColor: color
    }),
    at({
      left: 10 * u - line / 2,
      top: 12 * u,
      width: line,
      height: 8 * u,
      borderRadius: line / 2,
      backgroundColor: color
    })
  ])
}

export function glyph(kind: Kind, color = style.icon().color): any {
  if (kind === 'info') {
    return view(
      {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1.5,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center'
      },
      [text('i', { color, fontSize: 14, fontWeight: '600' })]
    )
  }
  if (kind === 'settings') {
    const slider = (at: number) =>
      view({ width: 20, height: 6, justifyContent: 'center' }, [
        view({ height: 1.5, borderRadius: 1, backgroundColor: color }),
        view({
          position: 'absolute',
          left: at,
          top: 0,
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: color
        })
      ])
    return view({ gap: 3 }, [slider(3), slider(11), slider(6)])
  }
  if (kind === 'pin') return pushpin(color, 13, true)
  if (kind === 'unread') {
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      view({ width: 11, height: 11, borderRadius: 5.5, backgroundColor: color })
    ])
  }
  if (kind === 'read') {
    const stroke = (left: number, top: number, width: number, turn: number) =>
      view({
        position: 'absolute',
        left,
        top,
        width,
        height: 2,
        borderRadius: 1,
        backgroundColor: color,
        transform: [{ rotate: turn + 'deg' }]
      })
    return view({ width: 20, height: 20 }, [stroke(1.6, 11.6, 7.5, 45), stroke(5.2, 9.2, 14, -50)])
  }
  // A speech bubble, its tail at the bottom left.
  if (kind === 'message') {
    return view({ width: 20, height: 20 }, [
      view({
        position: 'absolute',
        left: 1.5,
        top: 3,
        width: 17,
        height: 13.5,
        borderWidth: 1.75,
        borderColor: color,
        borderTopLeftRadius: 6.5,
        borderTopRightRadius: 6.5,
        borderBottomRightRadius: 6.5,
        borderBottomLeftRadius: 1
      })
    ])
  }
  // A page of writing, a corner of it folded up.
  if (kind === 'note') {
    const line = (width: number) => view({ width, height: 1.5, backgroundColor: color })
    const fold = { borderWidth: 1.5, borderColor: color }
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      view(
        {
          width: 15,
          height: 17,
          ...fold,
          borderTopLeftRadius: 2.5,
          borderTopRightRadius: 2.5,
          borderBottomLeftRadius: 2.5,
          borderBottomRightRadius: 6,
          paddingLeft: 2.5,
          paddingTop: 3,
          gap: 2.5
        },
        [
          line(7),
          line(7),
          view({
            position: 'absolute',
            right: -1.5,
            bottom: -1.5,
            width: 7,
            height: 7,
            ...fold,
            borderTopLeftRadius: 2,
            borderBottomRightRadius: 6
          })
        ]
      )
    ])
  }
  if (kind === 'search') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    return view({ width: 20, height: 20 }, [
      at({
        left: 2,
        top: 2,
        width: 13,
        height: 13,
        borderRadius: 6.5,
        borderWidth: 1.5,
        borderColor: color
      }),
      at({
        left: 11.5,
        top: 14.5,
        width: 7.5,
        height: 1.75,
        borderRadius: 1,
        backgroundColor: color,
        transform: [{ rotate: '45deg' }]
      })
    ])
  }
  // A marker: a ring with a corner left sharp, turned to point down.
  if (kind === 'map') {
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      view(
        {
          width: 14,
          height: 14,
          borderWidth: 1.5,
          borderColor: color,
          borderTopLeftRadius: 7,
          borderTopRightRadius: 7,
          borderBottomLeftRadius: 7,
          borderBottomRightRadius: 1,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: '45deg' }]
        },
        [view({ width: 4, height: 4, borderRadius: 2, backgroundColor: color })]
      )
    ])
  }
  if (kind === 'people') {
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      person(color, 14)
    ])
  }
  if (kind === 'camera') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    return view({ width: 20, height: 20 }, [
      at({ left: 7, top: 2, width: 6, height: 3, borderRadius: 1, backgroundColor: color }),
      at({
        left: 1,
        top: 4,
        width: 18,
        height: 13,
        borderWidth: 1.5,
        borderColor: color,
        borderRadius: 3
      }),
      at({
        left: 7,
        top: 7.5,
        width: 6,
        height: 6,
        borderWidth: 1.5,
        borderColor: color,
        borderRadius: 3
      })
    ])
  }
  // Its head, the arm it hangs in and its foot.
  if (kind === 'mic') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    return view({ width: 20, height: 20 }, [
      at({ left: 7, top: 1, width: 6, height: 11, borderRadius: 3, backgroundColor: color }),
      view({ position: 'absolute', left: 3.5, top: 8, width: 13, height: 7, overflow: 'hidden' }, [
        at({
          left: 0,
          top: -6,
          width: 13,
          height: 13,
          borderRadius: 6.5,
          borderWidth: 1.75,
          borderColor: color
        })
      ]),
      at({ left: 9.1, top: 14.5, width: 1.8, height: 3.5, backgroundColor: color }),
      at({ left: 6, top: 17.5, width: 8, height: 1.75, borderRadius: 1, backgroundColor: color })
    ])
  }
  if (kind === 'send') {
    const bar = (left: number, top: number, width: number, turn: number) =>
      view({
        position: 'absolute',
        left,
        top,
        width,
        height: 2,
        borderRadius: 1,
        backgroundColor: color,
        transform: [{ rotate: turn + 'deg' }]
      })
    return view({ width: 20, height: 20 }, [
      bar(2.5, 9.5, 15, 90),
      bar(2.6, 5.3, 9.5, -45),
      bar(7.9, 5.3, 9.5, 45)
    ])
  }
  // The right half of a square stood on its corner, drawn out a little.
  if (kind === 'play') {
    return view({ width: 20, height: 20 }, [
      view(
        {
          position: 'absolute',
          left: 8,
          top: 2,
          width: 8,
          height: 16,
          overflow: 'hidden',
          transform: [{ scaleX: 1.5 }]
        },
        [
          view({
            position: 'absolute',
            left: -5.65,
            top: 2.35,
            width: 11.3,
            height: 11.3,
            backgroundColor: color,
            transform: [{ rotate: '45deg' }]
          })
        ]
      )
    ])
  }
  if (kind === 'pause') {
    const bar = (left: number) =>
      view({
        position: 'absolute',
        left,
        top: 3,
        width: 4.5,
        height: 14,
        borderRadius: 1,
        backgroundColor: color
      })
    return view({ width: 20, height: 20 }, [bar(4), bar(11.5)])
  }
  if (kind === 'photos') {
    // A picture in its frame: hills, and the sun over them.
    const at = (style: object) => view({ position: 'absolute', ...style })
    const hill = (left: number, top: number, size: number) =>
      at({
        left,
        top,
        width: size,
        height: size,
        backgroundColor: color,
        transform: [{ rotate: '45deg' }]
      })
    return view({ width: 20, height: 20 }, [
      view(
        {
          position: 'absolute',
          left: 1,
          top: 2,
          width: 18,
          height: 16,
          borderWidth: 1.5,
          borderColor: color,
          borderRadius: 3,
          overflow: 'hidden'
        },
        [
          at({
            left: 9.5,
            top: 2.5,
            width: 3,
            height: 3,
            borderRadius: 1.5,
            backgroundColor: color
          }),
          hill(1.5, 8, 7),
          hill(8, 10, 6)
        ]
      )
    ])
  }
  if (kind === 'file') {
    const line = (width: number) => view({ width, height: 1.5, backgroundColor: color })
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      view(
        {
          width: 14,
          height: 17,
          borderWidth: 1.5,
          borderColor: color,
          borderRadius: 2.5,
          justifyContent: 'center',
          paddingLeft: 2.5,
          gap: 2.5
        },
        [line(6), line(6), line(3.5)]
      )
    ])
  }
  // A globe: its edge, a line of longitude either side and the equator.
  if (kind === 'language') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    const ring = { borderWidth: 1.5, borderColor: color }
    return view({ width: 20, height: 20 }, [
      at({ left: 1.5, top: 1.5, width: 17, height: 17, borderRadius: 8.5, ...ring }),
      at({ left: 6.25, top: 1.5, width: 7.5, height: 17, borderRadius: 3.75, ...ring }),
      at({ left: 2, top: 9.25, width: 16, height: 1.5, backgroundColor: color })
    ])
  }
  // A ring with two eyes, and the lower half of a smaller one for its smile.
  if (kind === 'react') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    const ring = { borderWidth: 1.5, borderColor: color }
    const eye = { top: 6, width: 2, height: 2, borderRadius: 1, backgroundColor: color }
    return view({ width: 18, height: 18 }, [
      at({ left: 0.5, top: 0.5, width: 17, height: 17, borderRadius: 8.5, ...ring }),
      at({ left: 5.5, ...eye }),
      at({ left: 10.5, ...eye }),
      view(
        { position: 'absolute', left: 4.5, top: 9.5, width: 9, height: 4.5, overflow: 'hidden' },
        [at({ left: 0, top: -4.5, width: 9, height: 9, borderRadius: 4.5, ...ring })]
      )
    ])
  }
  // The head of an arrow, pointing down.
  if (kind === 'down') {
    const side = (left: number, deg: number) =>
      view({
        position: 'absolute',
        left,
        top: 8,
        width: 9,
        height: 2,
        borderRadius: 1,
        backgroundColor: color,
        transform: [{ rotate: deg + 'deg' }]
      })
    return view({ width: 18, height: 18 }, [side(1.5, 45), side(7.5, -45)])
  }
  // An arrow to the left, its tail bent down: the corner of a box, the rest cut off.
  if (kind === 'reply') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    const head = (top: number, deg: number) =>
      at({
        left: 0.5,
        top,
        width: 7,
        height: 1.5,
        borderRadius: 0.75,
        backgroundColor: color,
        transform: [{ rotate: deg + 'deg' }]
      })
    const corner = { borderWidth: 1.5, borderColor: color, borderRadius: 5 }
    return view({ width: 18, height: 18 }, [
      head(4.5, -45),
      head(9, 45),
      view({ position: 'absolute', left: 2, top: 6.75, width: 14, height: 8, overflow: 'hidden' }, [
        at({ left: -8, top: 0, width: 22, height: 20, ...corner })
      ])
    ])
  }
  // A page, and as much of the one behind it as shows.
  if (kind === 'copy') {
    const page = { position: 'absolute', borderWidth: 1.5, borderColor: color, borderRadius: 2.5 }
    const behind = (width: number, height: number) =>
      view({ position: 'absolute', left: 1, top: 1, width, height, overflow: 'hidden' }, [
        view({ left: 0, top: 0, width: 11, height: 12, ...page })
      ])
    return view({ width: 18, height: 18 }, [
      behind(11, 2.5),
      behind(3.5, 12),
      view({ left: 5.5, top: 4.5, width: 11.5, height: 12.5, ...page })
    ])
  }
  // One dot leading to two others, as Android draws sharing.
  if (kind === 'share') {
    const at = (style: object) => view({ position: 'absolute', backgroundColor: color, ...style })
    const dot = (left: number, top: number) =>
      at({ left, top, width: 5, height: 5, borderRadius: 2.5 })
    const line = (top: number, deg: number) =>
      at({ left: 4, top, width: 10, height: 1.5, transform: [{ rotate: deg + 'deg' }] })
    return view({ width: 18, height: 18 }, [
      line(5.5, -28),
      line(11, 28),
      dot(1.5, 6.5),
      dot(11.5, 1),
      dot(11.5, 12)
    ])
  }
  // A pencil, leaning, its point at the bottom left.
  if (kind === 'edit') {
    return view({ width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }, [
      view({ width: 18, height: 5.5, flexDirection: 'row', transform: [{ rotate: '-45deg' }] }, [
        view({
          width: 5.5,
          borderWidth: 1.5,
          borderColor: color,
          borderTopLeftRadius: 5,
          borderBottomLeftRadius: 5
        }),
        view({
          flex: 1,
          marginLeft: -1.5,
          borderWidth: 1.5,
          borderColor: color,
          borderTopRightRadius: 1.5,
          borderBottomRightRadius: 1.5
        })
      ])
    ])
  }
  // A bin and its lid.
  if (kind === 'delete') {
    const at = (style: object) => view({ position: 'absolute', ...style })
    const filled = { height: 1.5, borderRadius: 0.75, backgroundColor: color }
    return view({ width: 18, height: 18 }, [
      at({ left: 6.5, top: 1, width: 5, ...filled }),
      at({ left: 2, top: 3.5, width: 14, ...filled }),
      at({
        left: 3.5,
        top: 3.5,
        width: 11,
        height: 13.5,
        borderWidth: 1.5,
        borderColor: color,
        borderBottomLeftRadius: 3,
        borderBottomRightRadius: 3
      }),
      at({ left: 7, top: 7.5, width: 1.25, height: 6, backgroundColor: color }),
      at({ left: 9.75, top: 7.5, width: 1.25, height: 6, backgroundColor: color })
    ])
  }
  if (kind === 'centre') {
    const tick = (style: object) => view({ position: 'absolute', backgroundColor: color, ...style })
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      view({ width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: color }),
      tick({ left: 9.25, top: 0, width: 1.5, height: 4 }),
      tick({ left: 9.25, top: 16, width: 1.5, height: 4 }),
      tick({ left: 0, top: 9.25, width: 4, height: 1.5 }),
      tick({ left: 16, top: 9.25, width: 4, height: 1.5 })
    ])
  }
  // Two strokes crossing: upright for attach, turned a quarter for clear.
  const bar = (turn: number) =>
    view({
      position: 'absolute',
      left: 0,
      top: 6.5,
      width: 15,
      height: 2,
      borderRadius: 1,
      backgroundColor: color,
      transform: [{ rotate: turn + 'deg' }]
    })
  const tilt = kind === 'clear' ? 45 : 0
  return view({ width: 15, height: 15 }, [bar(tilt), bar(tilt + 90)])
}

// The pressable carries its `icon` kind, so it can be found without words.
// `height` is less than its width where it's in a line of text.
export function icon(
  kind: Kind,
  onpress: () => void,
  color?: string,
  target = style.icon().target,
  height = target
): any {
  const node = press(
    view(
      {
        width: target,
        height,
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer'
      },
      [glyph(kind, color)]
    ),
    onpress
  )
  node.icon = kind
  return node
}

const LABELLED = {
  height: 46,
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  cursor: 'pointer'
} as const

// A drawing over its word, for what can be done but isn't the main thing to.
export function labelled(
  kind: Kind,
  word: string,
  onpress: () => void,
  size: object,
  color: string = colors.soft
): any {
  return press(
    view({ ...size, ...LABELLED }, [
      view({ height: 20, justifyContent: 'center' }, [glyph(kind, color)]),
      text(style.say(word), { color, fontSize: 13 })
    ]),
    onpress
  )
}

// How far one of ours got, small enough for the line over it: one tick once it's
// sent, two once they have it.
export function ticks(two: boolean, color: string): any {
  const tick = (x: number) => [stroke(x, 6.2, 4.6, 45), stroke(x + 2.2, 4.8, 8, -52)]
  const stroke = (left: number, top: number, width: number, turn: number) =>
    view({
      position: 'absolute',
      left,
      top,
      width,
      height: 1.5,
      borderRadius: 0.75,
      backgroundColor: color,
      transform: [{ rotate: turn + 'deg' }]
    })
  return view({ width: two ? 16 : 11, height: 11 }, [...tick(0), ...(two ? tick(5) : [])])
}

// The pencil on a picture that a tap changes.
const PENCIL = 32

// `node`, a picture that a tap changes, with a pencil on it to say so.
export function changes(node: any, onpress: () => void): any {
  node.appendChild(
    view(
      {
        position: 'absolute',
        right: 6,
        bottom: 6,
        width: PENCIL,
        height: PENCIL,
        borderRadius: PENCIL / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.panel
      },
      [glyph('edit', colors.text)]
    )
  )
  node.style = { ...node.style, cursor: 'pointer' }
  node.changes = true
  return press(node, onpress)
}

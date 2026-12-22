import { view, text, press } from './kit.ts'
import style from './style.ts'

// Icons drawn from views rather than glyphs, so they look the same on every
// phone: `settings` a gear, `options` three sliders
// (a message's, never the app's), `info` an i in a ring, `attach` a plus,
// `clear` a cross, `map` a place's marker, `centre` a sight, `people`
// someone's head and shoulders. Each sits in the same square target, so a bar keeps its
// shape from screen to screen.
export type Kind =
  'settings' | 'options' | 'info' | 'attach' | 'clear' | 'pin' | 'map' | 'centre' | 'people'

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
      [text('i', { color, fontSize: 12, fontWeight: 'bold' })]
    )
  }
  // A ring with eight teeth, each on a square turned about the middle.
  if (kind === 'settings') {
    const tooth = (turn: number) =>
      view(
        {
          position: 'absolute',
          left: 0,
          top: 0,
          width: 20,
          height: 20,
          alignItems: 'center',
          transform: [{ rotate: turn + 'deg' }]
        },
        [view({ width: 3.5, height: 4, borderRadius: 1, backgroundColor: color })]
      )
    return view({ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }, [
      ...[0, 45, 90, 135, 180, 225, 270, 315].map(tooth),
      view({ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color })
    ])
  }
  if (kind === 'options') {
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
  // A pushpin, leaning: a round head on a short point.
  if (kind === 'pin') {
    return view({ width: 12, height: 12, alignItems: 'center', transform: [{ rotate: '35deg' }] }, [
      view({ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }),
      view({ width: 1.5, height: 5, backgroundColor: color })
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
export function icon(kind: Kind, onpress: () => void, color?: string): any {
  const { target } = style.icon()
  const node = press(
    view(
      {
        width: target,
        height: target,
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

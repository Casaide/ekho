import { view, text, press } from './kit.ts'
import style from './style.ts'

// Icons drawn from views rather than glyphs, so they look the same on every
// phone: `settings` three sliders, `info` an i in a ring, `attach` a plus,
// `clear` a cross. Each sits in the same square target, so a bar keeps its
// shape from screen to screen.
export type Kind = 'settings' | 'info' | 'attach' | 'clear'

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

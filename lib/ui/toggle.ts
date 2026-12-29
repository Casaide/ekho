import { colors, view, press } from './kit.ts'

// A switch, as a phone's settings have: its knob on the right, over your
// card's colour, when on. Only drawn; a tap on it, or on the row it ends, flips it.
export function toggle(on: boolean): any {
  const color = on ? colors.on : colors.muted
  const node = view(
    {
      width: 46,
      height: 26,
      padding: 3,
      borderWidth: 1.5,
      borderColor: color,
      borderRadius: 13,
      flexDirection: 'row',
      justifyContent: on ? 'flex-end' : 'flex-start',
      backgroundColor: on ? color : undefined
    },
    [view({ width: 17, borderRadius: 8.5, backgroundColor: on ? colors.ground : color })]
  )
  node.shows = on
  return node
}

// One on its own, with room around it for a thumb.
export function toggleButton(on: boolean, onpress: () => void): any {
  return press(
    view({ paddingVertical: 10, paddingLeft: 10, cursor: 'pointer' }, [toggle(on)]),
    onpress
  )
}

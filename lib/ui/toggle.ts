import { colors, view, press } from './kit.ts'

// A switch, as a phone's settings have: its knob on the right, over the
// accent, when on. Only drawn; a tap on it, or on the row it ends, flips it.
export function toggle(on: boolean): any {
  const node = view(
    {
      width: 42,
      height: 24,
      borderRadius: 12,
      padding: 3,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: on ? 'flex-end' : 'flex-start',
      backgroundColor: on ? colors.accent : colors.edge
    },
    [
      view({
        width: 18,
        height: 18,
        borderRadius: 9,
        backgroundColor: on ? colors.ground : colors.soft
      })
    ]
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

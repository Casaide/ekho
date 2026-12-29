import { colors, horizon, view } from './kit.ts'

// What the map says at its bottom.
export function panel(children: any[]): any {
  return view(
    {
      backgroundColor: colors.ground
    },
    [
      horizon(),
      view({ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 16, gap: 10 }, children)
    ]
  )
}

export function buttons(children: any[]): any {
  return view({ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 }, children)
}

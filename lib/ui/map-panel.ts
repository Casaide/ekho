import { colors, view } from './kit.ts'

// What the map says at its bottom.
export function panel(children: any[]): any {
  return view(
    {
      padding: 14,
      gap: 8,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.edge,
      borderRadius: 8
    },
    children
  )
}

export function buttons(children: any[]): any {
  return view({ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 }, children)
}

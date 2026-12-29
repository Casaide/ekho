import { colors, view, text, press, restyle } from './kit.ts'
import { glyph } from './icons.ts'

// Back to the latest message, over the corner of a chat scrolled up from it,
// with how many came in below meanwhile.
export default class Down {
  root: any
  count: number

  _count: any
  _badge: any

  constructor(onpress: () => void) {
    this.count = 0
    this._count = text('', { color: colors.ground, fontSize: 12, fontWeight: 'bold' }, 1)
    this._badge = view(
      {
        display: 'none',
        minWidth: 20,
        height: 20,
        paddingHorizontal: 6,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.accent
      },
      [this._count]
    )
    const round = view(
      {
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: colors.edge,
        backgroundColor: colors.panel,
        alignItems: 'center',
        justifyContent: 'center'
      },
      [glyph('down', colors.text)]
    )
    this.root = press(
      view(
        {
          position: 'absolute',
          right: 14,
          bottom: 12,
          display: 'none',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer'
        },
        [this._badge, round]
      ),
      onpress
    )
  }

  show(on: boolean, count = 0): void {
    restyle(this.root, { display: on ? 'flex' : 'none' })
    if (count === this.count) return
    this.count = count
    this._count.text = String(count)
    restyle(this._badge, { display: count > 0 ? 'flex' : 'none' })
  }
}

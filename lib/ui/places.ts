import type Ui from './index.ts'
import { level } from 'anypath/geohash'
import { place } from '../setup.ts'
import { colors, view, text, scroll, input, clear, detach, rule, label, back, link } from './kit.ts'
import { titleBar } from './radio.ts'

// `~/settings/places`: Bitchat's location channels you follow, each a
// geohash cell and a public channel. None is followed for you.
export default class PlacesScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _cell: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._cell = input('+ follow a place: geohash, then a name (sx2ty bansko)')
    this._cell.returnKeyType = 'done'
    this._cell.on('submit', () => this._add())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'places'), rule(), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once, so typing survives a redraw.
    detach(this._cell)
    clear(content)

    content.appendChild(
      text(
        "bitchat's location channels: public chat with everyone in a place, bitchat users too. anyone there can read it. you show as your irc nick, with a key of its own for each place.",
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const places = this.ui.setup.places
    content.appendChild(label('places'))
    if (places.length === 0) {
      content.appendChild(
        text(
          'follow a place by its geohash: 4 letters is a province, 5 a city, 6 a neighbourhood',
          {
            color: colors.muted,
            fontSize: 12,
            lineHeight: 18
          }
        )
      )
    }
    for (const cell of places) {
      // By its name or town, with its code and size after.
      const name = this.ui.messenger.placeName(cell)
      const code = name === '#' + cell ? '' : '#' + cell + ' · '
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(name, { color: colors.geo, fontSize: 12 }),
          text(code + (level(cell) ?? ''), { color: colors.muted, fontSize: 11, flex: 1 }),
          link('unfollow', () => this.ui.actions.unfollowPlace(cell))
        ])
      )
    }
    content.appendChild(this._cell)
    content.appendChild(
      text('town names from GeoNames (geonames.org), CC BY 4.0', {
        color: colors.muted,
        fontSize: 11
      })
    )
  }

  _add(): void {
    // The geohash, then a name for it if one is typed: `sx2ty bansko`.
    const [typed, ...rest] = this._cell.value.trim().split(/\s+/)
    const cell = place(typed ?? '')
    if (cell === null) return
    const name = rest.join(' ')
    this._cell.value = ''
    if (name === '') this.ui.actions.followPlace(cell)
    else this.ui.actions.followPlace(cell, name)
  }
}

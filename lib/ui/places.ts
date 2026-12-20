import type Ui from './index.ts'
import { across } from './room.ts'
import { place } from '../setup.ts'
import { colors, view, text, scroll, input, clear, detach, rule, label, back, link } from './kit.ts'
import { titleBar } from './radio.ts'
import type { Found } from '../towns.ts'

// `~/settings/places`: Bitchat's location channels you follow, each a
// geohash cell and a public channel. None is followed for you.
export default class PlacesScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _cell: any
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._cell = input('+ follow a place: type a town, or a bitchat code (sx2ty)')
    this._cell.returnKeyType = 'done'
    this._cell.on('submit', () => this._add())
    // Towns are looked up once typing pauses.
    this._typing = null
    this._cell.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        this.render()
      }, 250)
    })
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
        'public chats for everyone in an area, the same ones people see in the bitchat app. anyone there can read them. you show as your irc nick with a short tag after it, different in each place, so nobody can tell it is you in two places.',
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const places = this.ui.setup.places
    content.appendChild(label('places'))
    if (places.length === 0) {
      content.appendChild(
        text(
          "type a town to find its place, about 5 km across. or paste a place's code from the bitchat app (#sx2ty): 4 letters covers about 40 km, 5 about 5 km, 6 about 1 km",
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
      const code = name === '#' + cell ? '' : ' · #' + cell + ' in bitchat'
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(name, { color: colors.geo, fontSize: 12 }),
          text(across(cell) + code, { color: colors.muted, fontSize: 11, flex: 1 }),
          link('unfollow', () => this.ui.actions.unfollowPlace(cell))
        ])
      )
    }
    content.appendChild(this._cell)
    for (const town of this._found()) {
      const following = places.includes(town.cell)
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(town.name, { color: colors.text, fontSize: 12 }),
          text(town.where, { color: colors.muted, fontSize: 11, flex: 1 }),
          following
            ? text('following', { color: colors.muted, fontSize: 11 })
            : link('follow', () => this._follow(town.cell))
        ])
      )
    }
    content.appendChild(
      text('town names adapted from geonames.org (cc by 4.0)', {
        color: colors.muted,
        fontSize: 11
      })
    )
  }

  // Towns named like what's typed, when it isn't a code.
  _found(): Found[] {
    const typed = this._cell.value.trim()
    const towns = this.ui.messenger.towns
    if (towns === null || place(typed.split(/\s+/)[0] ?? '') !== null) return []
    return towns.find(typed)
  }

  _follow(cell: string): void {
    this._cell.value = ''
    this.ui.actions.followPlace(cell)
  }

  _add(): void {
    // The geohash, then a name for it if one is typed: `sx2ty bansko`;
    // else the first town found.
    const [typed, ...rest] = this._cell.value.trim().split(/\s+/)
    const cell = place(typed ?? '')
    if (cell === null) {
      const town = this._found()[0]
      if (town !== undefined) this._follow(town.cell)
      return
    }
    const name = rest.join(' ')
    this._cell.value = ''
    if (name === '') this.ui.actions.followPlace(cell)
    else this.ui.actions.followPlace(cell, name)
  }
}

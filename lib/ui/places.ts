import type Ui from './index.ts'
import { across } from './room.ts'
import { place } from '../setup.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  clear,
  label,
  back,
  link,
  button,
  chip,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { titleBar } from './radio.ts'
import type { Found } from '../towns.ts'
import { inPlace, leftRow } from './left.ts'
import style from './style.ts'

// `~/settings/places`: Bitchat's location channels you follow, each a
// geohash cell and a public channel. None is followed for you.
export default class PlacesScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  // What's listed, in order: what you follow, and what you left lately.
  _rows: string[]
  _cell: any
  _typing: ReturnType<typeof setTimeout> | null
  _results: any

  constructor(ui: Ui) {
    this.ui = ui
    this._rows = []
    this._back = back(() => this.ui.back())
    this._cell = input('+ type a town, or a bitchat code')
    this._cell.returnKeyType = 'done'
    this._cell.on('submit', () => this._add())
    // Towns are looked up once typing pauses, under the field, which
    // stays where it is so the keyboard does too.
    this._typing = null
    this._results = view({ gap: 10 })
    this._cell.on('change', () => {
      this._stop()
      this._typing = setTimeout(() => {
        this._typing = null
        this._renderFound()
      }, 250)
    })
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'places'), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    redraw(this._body.content, [this._cell, this._results], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    content.appendChild(
      text(
        style.say(
          'public chats for everyone in an area, the same ones people see in the bitchat app. anyone there can read them. you show as your irc nick with a short tag after it, different in each place, so nobody can tell it is you in two places.'
        ),
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const places = this.ui.setup.places
    const left = new Map(this.ui.messenger.parted().map((one) => [one.id, one]))
    const gone = [...left.keys()].filter((id) => id.startsWith('geo:')).map((id) => id.slice(4))
    this._rows = inPlace(this._rows, [...places, ...gone])
    content.appendChild(label('places'))
    if (this._rows.length === 0) {
      content.appendChild(
        text(
          style.say(
            "type a town to find its place, about 5 km across. or paste a place's code from the bitchat app (#sx2ty): 4 letters covers about 40 km, 5 about 5 km, 6 about 1 km"
          ),
          {
            color: colors.muted,
            fontSize: 12,
            lineHeight: 18
          }
        )
      )
    }
    for (const cell of this._rows) {
      if (!places.includes(cell)) {
        content.appendChild(leftRow(this.ui, left.get('geo:' + cell)!))
        continue
      }
      // By its name or town, with its code and size after.
      const name = this.ui.messenger.placeName(cell)
      const code = name === '#' + cell ? '' : ' · #' + cell + ' in bitchat'
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          view({ flex: 1, gap: 2 }, [
            text(name, { color: colors.geo, fontSize: 13 }),
            text(style.say(across(cell) + code), { color: colors.muted, fontSize: 11 })
          ]),
          link('unfollow', () => this.ui.actions.unfollowPlace(cell))
        ])
      )
    }
    content.appendChild(this._cell)
    content.appendChild(this._results)
    content.appendChild(
      view({ flexDirection: 'row' }, [
        button('look on the map', () => this.ui.open('map'), chip(colors.text))
      ])
    )
    this._renderFound()
    content.appendChild(
      text(style.say('town names adapted from geonames.org (cc by 4.0)'), {
        color: colors.muted,
        fontSize: 11
      })
    )
  }

  // Towns named like what's typed, and the code it could also be: `ruse`
  // is a town and a code, so both are offered, the town first.
  _renderFound(): void {
    clear(this._results)
    const typed = this._cell.value.trim()
    const found = this._found()
    const following = this.ui.setup.places
    for (const town of found) {
      this._results.appendChild(
        row(town.name, town.where, following.includes(town.cell), () => this._followTown(town))
      )
    }
    const code = this._code()
    if (code !== null && found.length > 0) {
      this._results.appendChild(
        row('#' + code, 'as a bitchat code', following.includes(code), () => this._add(true))
      )
    }
    if (code === null && found.length === 0 && typed.length >= 2) {
      this._results.appendChild(
        text(
          style.say(
            'no town called ' +
              typed +
              ". try another spelling, or paste a place's code from the bitchat app",
            [typed]
          ),
          { color: colors.muted, fontSize: 12, lineHeight: 18 }
        )
      )
    }
  }

  // Towns found for what's typed, unless it's clearly a code: a digit, a #
  // or a geohash.org link.
  _found(): Found[] {
    const typed = this._cell.value.trim()
    const towns = this.ui.messenger.towns
    if (towns === null || /\d|^#|geohash\.org/i.test(typed)) return []
    return towns.find(typed)
  }

  // The code typed as the first word, if it is one.
  _code(): string | null {
    return place(this._cell.value.trim().split(/\s+/)[0] ?? '')
  }

  // A town's place, named for the town when the place would otherwise be
  // named for a bigger one: following Banya shouldn't show Razlog.
  _followTown(town: Found): void {
    this._stop()
    this._cell.value = ''
    if (this.ui.messenger.towns?.name(town.cell) === town.name) {
      this.ui.actions.followPlace(town.cell)
    } else {
      this.ui.actions.followPlace(town.cell, town.name)
    }
  }

  _stop(): void {
    if (this._typing !== null) clearTimeout(this._typing)
    this._typing = null
  }

  // Done: the first town found, else the code, then a name for it if one is
  // typed (`sx2ty bansko`). `code` takes the code even when a town matches.
  _add(code = false): void {
    const town = code ? undefined : this._found()[0]
    if (town !== undefined) {
      this._followTown(town)
      return
    }
    const [typed, ...rest] = this._cell.value.trim().split(/\s+/)
    const cell = place(typed ?? '')
    if (cell === null) return
    const name = rest.join(' ')
    this._stop()
    this._cell.value = ''
    if (name === '') this.ui.actions.followPlace(cell)
    else this.ui.actions.followPlace(cell, name)
  }
}

// A town or code to follow, or followed already.
function row(name: string, detail: string, following: boolean, follow: () => void): any {
  return view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
    text(name, { color: colors.text, fontSize: 12 }),
    text(style.say(detail), { color: colors.muted, fontSize: 11, flex: 1 }),
    following
      ? text(style.say('following'), { color: colors.muted, fontSize: 11 })
      : link('follow', follow)
  ])
}

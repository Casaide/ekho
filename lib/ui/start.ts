import native from 'bare-native'
import { center, neighbours } from 'anypath/geohash'
import type Ui from './index.ts'
import { busyLine, lively } from '../busy.ts'
import { lived } from '../map.ts'
import type { Found } from '../towns.ts'
import { PAPERS } from '../cards/traits.ts'
import { roomSeed } from '../sigil.ts'
import {
  avatar,
  clear,
  colors,
  drawn,
  fitOnApple,
  input,
  press,
  text,
  view,
  ruled,
  lettered
} from './kit.ts'
import { chevron } from './icons.ts'
import style from './style.ts'

const { Image, Keyboard } = native

const TALL = 190
// Two degrees across: a town and what's round it.
const CLOSE = 2

// Where an area can be joined, and what's going on in it.
interface Spot {
  cell: string
  name: string
  says: string
  live: boolean
}

// In place of the chats while there are none: people to talk to, with nothing
// but the phone. A town, typed and looked up inside the app, then the nearest
// area someone is talking in. Under it, the people you know already.
export default class Start {
  ui: Ui
  root: any
  town: Found | null

  _field: any
  _found: any
  _map: any
  _land: any
  _spots: any
  _key: string
  _landKey: string
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui
    this.town = null
    this._key = ''
    this._landKey = ''
    this._typing = null
    this._field = input('your town')
    this._field.returnKeyType = 'search'
    this._field.style = { flex: 1, color: colors.text, fontSize: 17, padding: 0 }
    this._field.focusRing = false
    this._field.on('submit', () => this._first())
    this._field.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        if (this.root.destroyed) return
        this._typed()
      }, 200)
    })
    this._found = view({})
    this._land = new Image()
    this._land.style = { position: 'absolute', left: 0, right: 0, top: 0, height: TALL }
    fitOnApple(this._land)
    this._map = press(view({ height: TALL, overflow: 'hidden' }, [this._land]), () =>
      this.ui.open('map')
    )
    this._spots = view({})
    const go = press(
      view(
        {
          width: 54,
          alignSelf: 'stretch',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.solid
        },
        [drawn('direct', 22, colors.onSolid, colors.solid)]
      ),
      () => this._first()
    )
    this.root = view({}, [
      view({ paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, gap: 12 }, [
        lettered(style.say('find people near you'), ui.width < 360 ? 26 : 29, colors.ground),
        view(
          {
            height: 54,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingLeft: 14,
            borderWidth: 1.5,
            borderColor: colors.edge,
            borderRadius: 16,
            overflow: 'hidden',
            backgroundColor: colors.field
          },
          [drawn('find', 20, colors.text, colors.field), this._field, go]
        )
      ]),
      this._found,
      text("Bitchat's servers see your internet address and the areas you look at.", {
        color: colors.muted,
        fontSize: 14,
        paddingHorizontal: 18,
        paddingBottom: 12
      }),
      this._map,
      this._spots,
      others(ui)
    ])
  }

  render(): void {
    this._look()
    this._drawLand()
    this._draw()
  }

  _typed(): void {
    clear(this._found)
    const typed = this._field.value.trim()
    if (typed === this.town?.name) return
    for (const town of this.ui.messenger.towns?.find(typed).slice(0, 5) ?? []) {
      this._found.appendChild(
        press(
          row({}, [
            view({ flex: 1, gap: 2 }, [
              text(town.name, { color: colors.text, fontSize: 17 }),
              text(town.where.replace(' region,', ','), { color: colors.muted, fontSize: 14 })
            ]),
            chevron(colors.muted)
          ]),
          () => this.pick(town)
        )
      )
    }
  }

  _first(): void {
    const town = this.ui.messenger.towns?.find(this._field.value.trim())[0]
    if (town !== undefined) this.pick(town)
  }

  pick(town: Found): void {
    this.town = town
    this.ui.town = town.cell
    this._field.value = town.name
    this._field.blur()
    Keyboard.dismiss()
    clear(this._found)
    this.render()
  }

  // The town's own area and those round it, nearest first, then wider ones.
  _cells(): string[] {
    if (this.town === null) return []
    const { cell } = this.town
    const around = [5, 4, 3].flatMap((n) => [cell.slice(0, n), ...neighbours(cell.slice(0, n))])
    return [...new Set([...around, cell.slice(0, 2)])]
  }

  // Only once a town is given: which areas are asked about says where you are.
  _look(): void {
    if (this.ui.linking.role === 'linked') return
    if (this.town !== null) this.ui.watching?.look(this._cells())
  }

  _all(): Spot[] {
    const { messenger } = this.ui
    const now = messenger.now()
    return this._cells().map((cell) => {
      const busy = messenger.busy(cell)
      const own = cell === this.town!.cell
      return {
        cell,
        name: own ? this.town!.name : messenger.placeName(cell),
        says: busy === null ? '' : busyLine(busy, now),
        live: busy !== null && (busy.here > 0 || lively(busy, now))
      }
    })
  }

  _draw(): void {
    const all = this._all()
    const own = this.town?.cell ?? ''
    // The nearest someone is talking in; with nobody anywhere, the area round
    // the town, as someone there is likelier than in the town alone.
    const best = all.find((spot) => spot.live) ?? all.find(({ cell }) => cell === own.slice(0, 4))
    const rest = all
      .filter((spot) => spot !== best && spot.name !== best?.name)
      .filter(({ cell, live }) => live || own.startsWith(cell))
      .filter(({ cell }) => cell.length > 2)
      .slice(0, 3)
    const key = JSON.stringify([best, rest])
    if (key === this._key) return
    this._key = key
    clear(this._spots)
    if (best === undefined) return
    const look = style.action()
    this._spots.appendChild(
      press(
        view(look.box, [
          view({ flex: 1, gap: 2 }, [
            text(style.say('join ' + best.name, [best.name]), look.label),
            text(style.say(best.says || 'nobody is talking now'), {
              color: colors.onSolid,
              fontSize: 14
            })
          ]),
          drawn('direct', 22, colors.onSolid, colors.solid)
        ]),
        () => this._join(best)
      )
    )
    for (const spot of rest) this._spots.appendChild(this._row(spot))
  }

  _row(spot: Spot): any {
    return press(
      row({ paddingLeft: 0, paddingVertical: 8 }, [
        avatar(roomSeed('geo:' + spot.cell), 52),
        view({ flex: 1, gap: 2 }, [
          text(spot.name, { color: colors.text, fontSize: 17, fontWeight: '500' }, 1),
          text(style.say(spot.says || 'quiet now'), { color: colors.muted, fontSize: 14 }, 1)
        ]),
        text(style.say('join'), { color: colors.text, fontSize: 16, fontWeight: '600' })
      ]),
      () => this._join(spot)
    )
  }

  _join({ cell, name }: Spot): void {
    const { actions, messenger } = this.ui
    const named = messenger.towns?.name(cell) === name
    actions.followPlace(cell, named ? undefined : name)
    const place = messenger.contacts.get('geo:' + cell)
    if (place !== null) this.ui.goTo(place)
  }

  _drawLand(): void {
    const { ui, town } = this
    const size = { width: Math.min(ui.compact ? ui.width : 320, 600), height: TALL }
    const at = town === null ? { lat: 47, lon: 12 } : center(town.cell)
    const look = { ...at, scale: size.width / (town === null ? 44 : CLOSE) }
    const key = JSON.stringify([look, size, colors.land])
    if (key === this._landKey) return
    this._landKey = key
    const { towns } = ui.messenger
    const picture =
      ui.ground?.draw(
        look,
        size,
        { ...colors, town: colors.accent },
        town === null || towns === null ? [] : lived(look, size, towns),
        'start'
      ) ?? null
    this._map.style = { ...this._map.style, display: picture === null ? 'none' : 'flex' }
    if (picture === null) return
    this._land.style = {
      position: 'absolute',
      left: -size.width / 2,
      top: -size.height / 2,
      width: picture.width,
      height: picture.height
    }
    this._land.source = picture.source
  }
}

function row(own: object, children: any[]): any {
  return ruled(
    view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 18,
        paddingVertical: 12,
        cursor: 'pointer',
        ...own
      },
      children
    )
  )
}

// The people you know already: beside you, or on another path.
export function others(ui: Ui): any {
  const [paper, ink] = PAPERS[11]
  const beside = () =>
    press(
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 18,
          paddingVertical: 20,
          backgroundColor: paper,
          cursor: 'pointer'
        },
        [
          view({ flex: 1, gap: 4 }, [
            text(style.say('someone beside you'), { color: ink, fontSize: 18, fontWeight: '600' }),
            text(style.say('swap cards, phone to phone'), { color: ink, fontSize: 15 })
          ]),
          view({ transform: [{ rotate: '-6deg' }] }, [avatar(ui.ownSeed(), 52)]),
          view({ transform: [{ rotate: '7deg' }], marginLeft: -8 }, [avatar('name:heron', 52)])
        ]
      ),
      () => ui.lookNearby()
    )
  return view({}, [
    ...(ui.nearby === null ? [] : [beside()]),
    press(
      row({}, [
        view({ flex: 1, gap: 2 }, [
          text(style.say('ways to reach people'), { color: colors.text, fontSize: 17 }),
          text(style.say('a radio, irc and more'), { color: colors.muted, fontSize: 14 })
        ]),
        chevron(colors.muted)
      ]),
      () => ui.open('settings')
    )
  ])
}

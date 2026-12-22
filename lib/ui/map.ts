import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Spot } from '../where.ts'
import {
  apart,
  cellRect,
  far,
  fit,
  landIn,
  moved,
  overlaps,
  toEarth,
  toScreen,
  townsIn,
  world,
  zoomedAt
} from '../map.ts'
import type { Look, Point, Rect, Size } from '../map.ts'
import { center, encode } from 'anypath/geohash'
import { displayName } from '../contacts.ts'
import { addPerson } from './people.ts'
import {
  colors,
  view,
  text,
  clear,
  back,
  button,
  primary,
  chip,
  drag,
  press,
  heading,
  topBar,
  ago
} from './kit.ts'
import { icon } from './icons.ts'

// A Bitchat city place, the size offered to join: about 5 km across.
const CITY = 5
// A place smaller than this on screen is too small to tap, or see.
const SMALL = 26
// Places offered to join at once, besides those followed.
const OFFERED = 3
// Radios drawn at once, the newest.
const DRAWN = 150
// How near a mark a tap has to be.
const REACH = 26
const GRID = 65
// Room kept at the bottom for the panel there.
const BELOW = 190
// Past this it was a drag, not a tap.
const SLIPPED = 8
const LETTER = 7.3
// Room town names keep around them, so they stay a background.
const SPREAD = 14
// From how close the area in the middle says where you're looking: about a
// province across.
const AREA = 150

interface Mark {
  id: string
  spot: Spot
  x: number
  y: number
}

interface Area {
  cell: string
  name: string
  followed: boolean
  rect: Rect
}

type Picked = { kind: 'radio'; id: string } | { kind: 'place'; cell: string } | null

// `~/map`: the radios heard and where they last said they were, over the
// places (public chats by area) you follow or could join. With neither known
// it starts on the whole world, to zoom in from. The background is land from
// far out, town names and a grid, from inside the app: nothing is fetched,
// so it works with no internet and nobody learns where you look.
export default class MapScreen {
  ui: Ui
  root: any
  picked: Picked
  // Null until it's first drawn, and to start over.
  look: Look | null

  _back: any
  _stage: any
  // The land, from far out: hundreds of strips, drawn again only when what's
  // looked at changes.
  _land: any
  _landKey: string
  _ground: any
  _panel: any
  _size: Size
  // Moved by hand: it no longer follows what comes in.
  _held: boolean
  _marks: Mark[]
  _areas: Area[]

  constructor(ui: Ui) {
    this.ui = ui
    this.picked = null
    this.look = null
    this._size = { width: 390, height: 700 }
    this._held = false
    this._marks = []
    this._areas = []

    this._back = back(() => this.ui.back())
    // As big as the stage, and in a holder that doesn't cut it off: Android
    // cuts each child of a view that hides its overflow to the child's own
    // box, so what's drawn past the ground's edges would be gone, and all of
    // it from a ground with no size.
    this._ground = view({ position: 'absolute', left: 0, top: 0, ...this._size })
    this._land = view({ position: 'absolute', left: 0, top: 0, ...this._size })
    this._landKey = ''
    this._panel = view({ position: 'absolute', left: 12, right: 12, bottom: 12 })
    // Over the map and under the panel: a drag moves it, a tap picks what's
    // nearest.
    const touch = view({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 })
    let by = { x: 0, y: 0 }
    let down = { x: 0, y: 0 }
    touch.on('pointerdown', (e: { x: number; y: number }) => {
      by = { x: 0, y: 0 }
      down = { x: e.x, y: e.y }
    })
    drag(touch, {
      move: (dx, dy) => {
        by = { x: dx, y: dy }
        if (slipped(by)) this._slide(dx, dy)
      },
      end: () => {
        if (slipped(by)) this.move(by.x, by.y)
        else this.tap(down.x, down.y)
      }
    })
    const zoom = (label: string, by: number) =>
      press(
        view(
          {
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.panel,
            borderWidth: 1,
            borderColor: colors.edge,
            borderRadius: 6
          },
          [text(label, { color: colors.text, fontSize: 18 })]
        ),
        () => this.zoom(by)
      )
    this._stage = view({ flex: 1, overflow: 'hidden' }, [
      view({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }, [
        this._land,
        this._ground
      ]),
      touch,
      view({ position: 'absolute', right: 12, top: 12, gap: 8 }, [zoom('+', 2), zoom('−', 0.5)]),
      this._panel
    ])
    this._stage.on('layout', (frame: Size) => {
      const { width, height } = this._size
      if (Math.abs(frame.width - width) < 1 && Math.abs(frame.height - height) < 1) return
      this._size = { width: frame.width, height: frame.height }
      if (!this._held) this.look = null
      this.ui.schedule()
    })
    this.root = view({ flex: 1 }, [
      topBar([
        this._back,
        view({ flex: 1 }, [heading('~/', 'map')]),
        icon('centre', () => this.centre())
      ]),
      this._stage
    ])
  }

  // Where this device's own radio is, if it knows.
  get me(): Spot | null {
    return this.own === null ? null : (this.ui.where.spots.get(this.own) ?? null)
  }

  get own(): string | null {
    return this.ui.presence.self.node ?? this.ui.where.own
  }

  centre(): void {
    this._held = false
    this.look = null
    this.render()
  }

  zoom(by: number): void {
    if (this.look === null) return
    this._held = true
    const { width, height } = this._size
    this.look = zoomedAt(this.look, this._size, width / 2, (height - BELOW) / 2, by)
    this.render()
  }

  move(dx: number, dy: number): void {
    if (this.look === null) return
    this._held = true
    this.look = moved(this.look, this._size, dx, dy)
    this.render()
  }

  // The radio nearest the finger, else the place under it, else nothing.
  tap(x: number, y: number): void {
    let nearest: Mark | null = null
    let best = REACH
    for (const mark of this._marks) {
      const d = Math.hypot(mark.x - x, mark.y - y)
      if (d < best) {
        best = d
        nearest = mark
      }
    }
    // The smallest place there: a street's is inside its city's.
    const area = this._areas
      .filter(({ rect }) => overlaps(rect, { x, y, width: 0, height: 0 }))
      .sort((a, b) => a.rect.width - b.rect.width)[0]
    this.picked =
      nearest !== null
        ? { kind: 'radio', id: nearest.id }
        : area !== undefined
          ? { kind: 'place', cell: area.cell }
          : null
    // From far out there's nothing to pick yet, so it's the way in.
    if (this.picked === null && this.look !== null && !this._pickable(this.look)) {
      this._held = true
      this.look = zoomedAt(this.look, this._size, x, y, 4)
    }
    this.render()
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    const look = (this.look ??= this._first())
    clear(this._ground)
    clear(this._panel)
    this._marks = []
    this._areas = []
    this._slide(0, 0)
    this._grid()
    this._drawLand(look)
    this._draw(look)
    this._panel.appendChild(this._about(look))
  }

  _slide(x: number, y: number): void {
    for (const layer of [this._land, this._ground]) {
      layer.style = { ...layer.style, ...this._size, left: x, top: y }
    }
  }

  // What to look at before anyone moves it: you and the radios and places
  // nearest you, or whatever there is, or the whole world.
  _first(): Look {
    const { me } = this
    const others: Point[] = [
      ...this._radios().map(([, spot]) => spot),
      ...this.ui.setup.places.map((cell) => center(cell))
    ]
    const from = me ?? others[0]
    if (from === undefined) return world(this._size, { below: BELOW })
    const near = others.sort((a, b) => apart(from, a) - apart(from, b)).slice(0, 8)
    return fit([from, ...near], this._size, { below: BELOW })
  }

  // Everyone else's radio, the last placed first.
  _radios(): [string, Spot][] {
    return [...this.ui.where.spots]
      .filter(([id]) => id !== this.own)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, DRAWN)
  }

  _grid(): void {
    const { width, height } = this._size
    // Past the edges, so there's something to drag in.
    const line = (style: object) =>
      this._ground.appendChild(
        view({ position: 'absolute', backgroundColor: colors.faint, ...style })
      )
    for (let x = -width; x < width * 2; x += GRID) {
      line({ left: x, top: -height, width: 1, height: height * 3 })
    }
    for (let y = -height; y < height * 2; y += GRID) {
      line({ left: -width, top: y, width: width * 3, height: 1 })
    }
  }

  _drawLand(look: Look): void {
    const { _size: size } = this
    const key = [look.lat, look.lon, look.scale, size.width, size.height, colors.edge].join()
    if (key === this._landKey) return
    this._landKey = key
    clear(this._land)
    for (const { x, y, width, height } of landIn(look, size)) {
      this._land.appendChild(
        view({
          position: 'absolute',
          left: x,
          top: y,
          width,
          height,
          backgroundColor: colors.edge,
          opacity: 0.6
        })
      )
    }
  }

  _draw(look: Look): void {
    const { ui, _size: size } = this
    const taken: Rect[] = []
    // A name in the middle of `x`, if nothing's written there yet, or all the
    // same with `must`; whether it was. `apart` is the room it wants around.
    const name = (
      x: number,
      y: number,
      value: string,
      color: string,
      bold = false,
      must = false,
      apart = 0
    ) => {
      const width = value.length * LETTER + 4
      const rect = { x: x - width / 2, y, width, height: 16 }
      const room = {
        x: rect.x - apart,
        y: rect.y - apart,
        width: width + apart * 2,
        height: rect.height + apart * 2
      }
      if (!must && taken.some((t) => overlaps(t, room))) return false
      taken.push(rect)
      this._ground.appendChild(
        text(
          value,
          {
            position: 'absolute',
            left: rect.x,
            top: y,
            width,
            textAlign: 'center',
            color,
            fontSize: bold ? 12 : 11,
            fontWeight: bold ? 'bold' : 'normal'
          },
          1
        )
      )
      return true
    }
    const seen = (at: { x: number; y: number }) =>
      at.x > -size.width / 2 &&
      at.x < size.width * 1.5 &&
      at.y > -size.height / 2 &&
      at.y < size.height * 1.5

    const towns = ui.messenger.towns === null ? [] : townsIn(look, size, ui.messenger.towns)
    this._areas = this._places(look, towns).filter(
      ({ rect }) =>
        rect.width >= SMALL &&
        overlaps(rect, {
          x: -size.width / 2,
          y: -size.height / 2,
          width: size.width * 2,
          height: size.height * 2
        })
    )
    for (const area of this._areas) this._ground.appendChild(this._square(area))

    // Marks first, so no name is written over one; then names, whoever is
    // picked before anyone else.
    const { me } = this
    const you = me === null ? null : toScreen(look, size, me)
    if (you !== null) taken.push(around(you))
    this._marks = this._radios()
      .map(([id, spot]) => ({ id, spot, ...toScreen(look, size, spot) }))
      .filter(seen)
    for (const mark of this._marks) taken.push(around(mark))
    // The newest on top.
    for (const mark of [...this._marks].reverse()) this._mark(mark, look)
    if (you !== null) {
      this._ground.appendChild(disc(you, 11, { borderWidth: 1, borderColor: colors.soft }))
      this._ground.appendChild(disc(you, 4.5, { backgroundColor: colors.text }))
      name(you.x, you.y + 13, 'you', colors.text, true, true)
    }
    const order = [...this._marks].sort((a, b) => rank(this, a) - rank(this, b))
    for (const mark of order) {
      const near = mark.spot.about > 0 ? ' · about here' : ''
      const picked = this._isPicked(mark.id)
      name(
        mark.x,
        mark.y - (picked ? 32 : 24),
        this._nameOf(mark.id) + near,
        this._lately(mark.id) ? colors.text : colors.soft,
        true,
        picked
      )
    }
    for (const { rect, name: value, followed } of this._areas) {
      // Along its top, else its bottom; one you're in is always named.
      const x = rect.x + rect.width / 2
      if (name(x, rect.y + 5, value, colors.geo, true)) continue
      name(x, rect.y + rect.height - 21, value, colors.geo, true, followed)
    }
    const named = new Set(this._areas.map((a) => a.name))
    for (const town of towns) {
      if (named.has(town.name)) continue
      const at = toScreen(look, size, town.at)
      if (seen(at)) name(at.x, at.y - 8, town.name, colors.muted, false, false, SPREAD)
    }
  }

  // The places followed, and a few to join: the one you're in, and those of
  // the biggest towns shown.
  _places(look: Look, towns: { name: string; cell: string }[]): Area[] {
    const { messenger, setup } = this.ui
    const { me } = this
    const near = [
      ...(me === null ? [] : [encode(me.lat, me.lon, CITY)]),
      // Where you're looking, so there's always one, however far from a town.
      this._middle(look),
      ...towns.map((t) => t.cell.slice(0, CITY))
    ]
    const within = (cell: string) => setup.places.some((p) => p.startsWith(cell) || cell === p)
    const offered = [...new Set(near)].filter((cell) => !within(cell)).slice(0, OFFERED)
    const picked = this.picked
    if (picked?.kind === 'place' && !within(picked.cell) && !offered.includes(picked.cell)) {
      offered.push(picked.cell)
    }
    const area = (cell: string, followed: boolean) => ({
      cell,
      name: followed ? messenger.placeName(cell) : (messenger.towns?.name(cell) ?? '#' + cell),
      followed,
      // One you're in still shows, and takes a tap, from far out.
      rect: followed ? least(cellRect(look, this._size, cell)) : cellRect(look, this._size, cell)
    })
    return [
      ...setup.places.map((cell) => area(cell, true)),
      ...offered.map((cell) => area(cell, false))
    ]
  }

  _square({ cell, followed, rect }: Area): any {
    const picked = this.picked?.kind === 'place' && this.picked.cell === cell
    return view(
      {
        position: 'absolute',
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        borderRadius: 4,
        borderWidth: picked ? 2 : 1,
        borderColor: colors.geo,
        opacity: picked || followed ? 1 : 0.6
      },
      // Filled once it's yours: you're in it.
      followed || picked
        ? [view({ flex: 1, backgroundColor: colors.geo, opacity: picked ? 0.25 : 0.12 })]
        : []
    )
  }

  _mark(mark: Mark, look: Look): void {
    const lately = this._lately(mark.id)
    const color = lately ? colors.accent : colors.muted
    const reach = (mark.spot.about / 111_320) * look.scale
    if (reach > 10) {
      this._ground.appendChild(disc(mark, reach, { backgroundColor: color, opacity: 0.1 }))
    }
    if (this._isPicked(mark.id)) {
      this._ground.appendChild(disc(mark, 15, { borderWidth: 2, borderColor: colors.accent }))
    }
    this._ground.appendChild(
      view({
        position: 'absolute',
        left: mark.x - 6,
        top: mark.y - 6,
        width: 12,
        height: 12,
        borderRadius: 3,
        borderWidth: 2,
        borderColor: color,
        backgroundColor: lately ? color : colors.ground
      })
    )
  }

  _isPicked(id: string): boolean {
    return this.picked?.kind === 'radio' && this.picked.id === id
  }

  _lately(id: string): boolean {
    return this.ui.messenger.heard.recent(id)
  }

  _contact(id: string): Contact | null {
    return this.ui.messenger.contacts.byNode(id)
  }

  _nameOf(id: string): string {
    const contact = this._contact(id)
    const name = contact === null ? this._called(id) : displayName(contact)
    return name.length > 20 ? name.slice(0, 19) + '…' : name
  }

  // By the name its owner gave it.
  _called(id: string): string {
    return this.ui.presence.nodeName(id) ?? this.ui.where.spots.get(id)?.name ?? id
  }

  // What the panel says: whatever's picked, else what's on the map.
  _about(look: Look): any {
    const { picked } = this
    if (picked?.kind === 'radio') {
      const spot = this.ui.where.spots.get(picked.id)
      if (spot !== undefined) return this._aboutRadio(picked.id, spot)
    }
    if (picked?.kind === 'place') return this._aboutPlace(picked.cell)
    const radios = this._radios()
    if (radios.length === 0) return this._aboutArea(look)

    const lately = radios.filter(([id]) => this._lately(id)).length
    const earlier = radios.length - lately
    const counts = [
      ...(lately > 0 ? [count(lately) + ' heard lately'] : []),
      ...(earlier > 0 ? [(lately > 0 ? String(earlier) : count(earlier)) + ' earlier'] : [])
    ]
    const key = (style: object, words: string) =>
      view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        view({ width: 10, height: 10, borderRadius: 3, ...style }),
        text(words, { color: colors.soft, fontSize: 12, flex: 1 })
      ])
    const area = this._area(look)
    return panel([
      ...(area === null
        ? []
        : [text(area, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1)]),
      key({ backgroundColor: colors.accent }, counts.join(', ')),
      key({ borderWidth: 1, borderColor: colors.geo }, 'public chats · tap one to look in')
    ])
  }

  _aboutRadio(id: string, spot: Spot): any {
    const { heard } = this.ui.messenger
    const { me } = this
    const since = heard.since(id)
    const said = [
      ...(me === null ? [] : [far(apart(me, spot)) + ' away']),
      since === Infinity ? 'not heard lately' : 'heard ' + ago(since)
    ].join(' · ')
    const old = spot.at === 0 ? null : Date.now() - spot.at
    const note =
      (spot.about > 0
        ? 'Somewhere within ' + far(spot.about) + ': they share it roughly.'
        : 'Where their radio last said it was') +
      (spot.about > 0 ? '' : old === null || old < 3_600_000 ? '.' : ', ' + ago(old) + '.')
    const open = (page: 'thread' | 'contact') => {
      const contact = this._contact(id) ?? this._add(id)
      this.ui.select(contact)
      if (page === 'contact') this.ui.open('contact')
    }
    return panel([
      text(this._nameOf(id), { color: colors.lora, fontSize: 16, fontWeight: 'bold' }, 1),
      text(said, { color: colors.text, fontSize: 13 }),
      text(note, { color: colors.soft, fontSize: 12, lineHeight: 17 }),
      buttons([
        button('message', () => open('thread'), primary()),
        button('info', () => open('contact'), chip(colors.text))
      ])
    ])
  }

  _add(id: string): Contact {
    return addPerson(this.ui, {
      name: this._called(id),
      nodes: [{ id, heard: 0 }],
      nicks: []
    })
  }

  _aboutPlace(cell: string): any {
    const { messenger, setup, actions } = this.ui
    const followed = setup.places.includes(cell)
    const name = followed ? messenger.placeName(cell) : (messenger.towns?.name(cell) ?? '#' + cell)
    // Its own chat, or the channel it's linked into.
    const chat = () =>
      messenger.contacts.get('geo:' + cell) ??
      messenger.contacts.all().find((c) => c.places.includes(cell)) ??
      null
    const open = () => {
      const contact = chat()
      if (contact !== null) this.ui.select(contact)
    }
    return panel([
      text(name, { color: colors.geo, fontSize: 16, fontWeight: 'bold' }, 1),
      text('A public chat for everyone in this square.', { color: colors.text, fontSize: 13 }),
      text(
        followed
          ? "You're in it. Anyone can read it."
          : 'Anyone can read it. People on Bitchat are here too.',
        { color: colors.soft, fontSize: 12, lineHeight: 17 }
      ),
      buttons([
        followed
          ? button('open', open, primary())
          : button(
              'join',
              () => {
                actions.followPlace(cell)
                // Linked, the phone does it, and it shows once it has.
                if (chat() === null) this.ui.schedule()
                else open()
              },
              primary()
            )
      ])
    ])
  }

  // Where you're looking, once it's close enough to have a name.
  _area(look: Look): string | null {
    if (look.scale < AREA) return null
    return this.ui.messenger.towns?.name(this._middle(look)) ?? null
  }

  // Close enough for a city's place to be drawn, and tapped; further out a tap
  // zooms in.
  _pickable(look: Look): boolean {
    return cellRect(look, this._size, this._middle(look)).width >= SMALL
  }

  // The place in the middle of what's seen, clear of the panel.
  _middle(look: Look): string {
    const { width, height } = this._size
    const { lat, lon } = toEarth(look, this._size, width / 2, (height - BELOW) / 2)
    return encode(lat, lon, CITY)
  }

  // With no radios to count: where you're looking, and how to get into a
  // public chat there.
  _aboutArea(look: Look): any {
    const { ui } = this
    const name = this._area(look)
    const where = ui.messenger.towns?.where(this._middle(look)) ?? ''
    const connected = ui.messenger.radio !== null || ui.proxied()?.on === true
    return panel([
      text(
        name ?? 'public chats by area',
        { color: colors.text, fontSize: 16, fontWeight: 'bold' },
        1
      ),
      ...(name === null ? [] : [text(where, { color: colors.soft, fontSize: 12 })]),
      text(this._pickable(look) ? 'Tap a square to join its chat.' : 'Tap the map to zoom in.', {
        color: colors.text,
        fontSize: 13
      }),
      buttons([
        button('find a town', () => ui.open('places'), primary()),
        ...(connected || ui.linking.role === 'linked'
          ? []
          : [button('connect radio', () => ui.open('radio'), chip(colors.text))])
      ])
    ])
  }
}

function panel(children: any[]): any {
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

function buttons(children: any[]): any {
  return view({ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 }, children)
}

// A place's square, big enough to see and tap however far out it's seen from.
function least(rect: Rect): Rect {
  const width = Math.max(SMALL, rect.width)
  const height = Math.max(SMALL, rect.height)
  return {
    x: rect.x - (width - rect.width) / 2,
    y: rect.y - (height - rect.height) / 2,
    width,
    height
  }
}

function disc(at: { x: number; y: number }, radius: number, style: object): any {
  return view({
    position: 'absolute',
    left: at.x - radius,
    top: at.y - radius,
    width: radius * 2,
    height: radius * 2,
    borderRadius: radius,
    ...style
  })
}

// Whose name is written first where there isn't room for all.
function rank(map: MapScreen, mark: Mark): number {
  if (map._isPicked(mark.id)) return 0
  if (map._contact(mark.id)?.saved) return 1
  return map._lately(mark.id) ? 2 : 3
}

function around(at: { x: number; y: number }): Rect {
  return { x: at.x - 8, y: at.y - 8, width: 16, height: 16 }
}

function slipped(by: { x: number; y: number }): boolean {
  return Math.abs(by.x) > SLIPPED || Math.abs(by.y) > SLIPPED
}

function count(n: number): string {
  return n + (n === 1 ? ' radio' : ' radios')
}

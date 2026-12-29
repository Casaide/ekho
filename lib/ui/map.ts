import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Spot } from '../where.ts'
import { busyLine, lively } from '../busy.ts'
import {
  apart,
  areasIn,
  carried,
  cellRect,
  countriesIn,
  far,
  fit,
  gridAt,
  grouped,
  holding,
  lived,
  moved,
  overlaps,
  pinched,
  rule,
  toEarth,
  toScreen,
  townsIn,
  world,
  zoomed,
  zoomedAt
} from '../map.ts'
import type { Grid, Look, Point, Rect, Size } from '../map.ts'
import type { Shift } from '../fingers.ts'
import { center, encode, level, neighbours } from 'anypath/geohash'
import native from 'bare-native'
import { displayName } from '../contacts.ts'
import type { Position } from '../position.ts'
import { addPerson } from './people.ts'
import { buttons, panel } from './map-panel.ts'
import Choosing, { sentPosition } from './position.ts'
import {
  colors,
  view,
  text,
  clear,
  back,
  button,
  primary,
  chip,
  pinch,
  press,
  heading,
  topBar,
  scroll,
  fitOnApple,
  ago
} from './kit.ts'
import { glyph, icon, person } from './icons.ts'
import style from './style.ts'

const { Image } = native

// The size of place that names where you're looking: a city's.
const CITY = 5
// A place smaller than this on screen is too small to tap, or see.
const SMALL = 26
// The codes around the one picked are fainter than its own. A letter of one is
// this wide, and a line this tall.
const NEXT = 0.55
const CODE = 5.8
const LINE = 14
// A digit of how many people are in an area, and the small figure before it.
const DIGIT = 7
const FIGURE = 9
// Two radios are told apart down to about this close.
const PART = 60_000
// Radios drawn at once, the newest.
const DRAWN = 150
// How near a mark a tap has to be.
const REACH = 26
// Radios nearer each other than this are drawn as one, with how many.
const CROWD = 32
// How many of those at one spot are listed before the list scrolls, and how
// tall each is.
const LISTED = 5
const LISTING = 40
// Room kept at the bottom for the panel there.
const BELOW = 190
// Closer than this to how it was drawn, the background is drawn again.
const COARSE = 4
// Past this it was a drag, not a tap.
const SLIPPED = 8
// Moved less than this off your radio, it's still your radio that's meant.
const ON = 10
// The mark over the middle while a position is picked, half as wide, at least.
const CROSS = 16
const LETTER = 7.3
// Drawn with this much more at each side than a name is counted as: letters are
// only counted, wide ones take more, and a Mac's field keeps some to itself.
const SPARE = 8
// A country's name is smaller, but spaced out.
const SPACED = 9
// From how close countries are named: further out, only the biggest towns.
const NAMED = 12
// A name nobody gave it: the radio's own number or address.
const RAW = /^!?[0-9a-f]{8}$|^([0-9a-f]{2}:){2,}/i
// Room town names keep around them, so they stay a background.
const SPREAD = 14
// From how close the area in the middle says where you're looking: about a
// province across.
const AREA = 150

type Named = (
  x: number,
  y: number,
  value: string,
  color: string,
  bold?: boolean,
  must?: boolean,
  apart?: number,
  next?: Rect | null
) => boolean

interface Mark {
  id: string
  spot: Spot
  x: number
  y: number
}

interface Crowd {
  x: number
  y: number
  of: Mark[]
}

interface Area {
  cell: string
  town: string | null
  followed: boolean
  rect: Rect
}

type Picked =
  | { kind: 'radio'; id: string }
  // All at one spot, however close you look.
  | { kind: 'radios'; ids: string[] }
  | { kind: 'place'; cell: string }
  | { kind: 'people' }
  // One someone sent, and who.
  | { kind: 'sent'; position: Position; by: string | null }
  | null

// `~/map`: the radios heard and where they last said they were, over the
// places (public chats by area) you follow or could join. With neither known
// it starts on the whole world, to zoom in from. The background is coastlines,
// borders and names from inside the app: nothing is fetched, so it works with
// no internet and nobody learns where you look.
export default class MapScreen {
  ui: Ui
  root: any
  picked: Picked
  // Null until it's first drawn, and to start over.
  look: Look | null
  // Picking a position to send, with what's in the middle.
  choosing: Choosing | null

  // Where it's been moved to while fingers are on it: what's drawn for `look`
  // is carried there whole, and drawn again once they lift.
  _live: Look | null
  // Where it was as a finger last came or went. Null once a button has moved
  // it: those still down let go of it.
  _from: Look | null
  _back: any
  _stage: any
  // Coastlines and borders, a picture drawn again only when what's looked at
  // changes.
  _land: any
  _landAt: { left: number; top: number; width: number; height: number }
  _landKey: string
  // What the background was drawn for.
  _landLook: Look | null
  _ground: any
  _panel: any
  _people: any
  // What the ground says, to draw it again only when that changes.
  _groundKey: string | null
  // How far a round distance is, in the corner.
  _rule: any
  _size: Size
  // Over the middle while a position is picked.
  _cross: any
  // What to start from: a position opened from a chat.
  _aim: Point | null
  // Moved by hand: it no longer follows what comes in.
  _held: boolean
  _crowds: Crowd[]
  // What the panel lists, for a list not to be built again under a finger.
  _panelKey: string | null
  _areas: Area[]
  // Towns named at that scale when last drawn: they stay as it moves.
  _named: Set<string>
  _namedAt: number

  constructor(ui: Ui) {
    this.ui = ui
    this.picked = null
    this.look = null
    this.choosing = null
    this._aim = null
    this._live = null
    this._from = null
    this._size = { width: 390, height: 700 }
    this._held = false
    this._crowds = []
    this._panelKey = null
    this._groundKey = null
    this._areas = []
    this._named = new Set()
    this._namedAt = 0

    this._back = back(() => this.ui.back())
    // As big as the stage, and in a holder that doesn't cut it off: Android
    // cuts each child of a view that hides its overflow to the child's own
    // box, so what's drawn past the ground's edges would be gone, and all of
    // it from a ground with no size.
    this._ground = view({ position: 'absolute', left: 0, top: 0, ...this._size })
    this._land = new Image()
    fitOnApple(this._land)
    this._landAt = { left: 0, top: 0, width: 0, height: 0 }
    this._landKey = ''
    this._landLook = null
    this._panel = view({ position: 'absolute', left: 12, right: 12, bottom: 12 })
    this._rule = view({ position: 'absolute', left: 14, top: 14, gap: 3 })
    // Over the map and under the panel: a finger moves it, two zoom it, a tap
    // picks what's nearest.
    const touch = view({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 })
    let tapped = { x: 0, y: 0 }
    let tap = true
    pinch(touch, {
      down: (x, y) => {
        // One that was never seen to lift left it where it was.
        this._settle()
        tapped = { x, y }
        tap = true
      },
      change: (count) => {
        this._from = this._live ?? this.look
        if (count > 1) tap = false
      },
      move: (shift) => {
        if (tap && !slipped(shift)) return
        tap = false
        if (this._from === null) return
        this._carry(pinched(this._from, this._size, shift.from, shift.to, shift.by))
      },
      end: () => {
        if (tap) this.tap(tapped.x, tapped.y)
        else this._settle()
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
    this._people = view({})
    this._cross = view({ display: 'none' })
    this._stage = view({ flex: 1, overflow: 'hidden' }, [
      view({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }, [
        this._land,
        this._ground,
        this._cross
      ]),
      touch,
      view({ position: 'absolute', right: 12, top: 12, gap: 8 }, [
        zoom('+', 2),
        zoom('−', 0.5),
        this._people
      ]),
      this._rule,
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

  // A position someone sent, from its chat.
  showSent(position: Position, by: string | null): void {
    this.choosing = null
    this.picked = { kind: 'sent', position, by }
    this._lookAt(position)
  }

  // Where a radio is, from a chat.
  showRadio(id: string): void {
    this.choosing = null
    this.picked = { kind: 'radio', id }
    this._lookAt(this.ui.where.spots.get(id) ?? null)
  }

  // For a position to send in a conversation, starting from your radio.
  choose(contact: Contact): void {
    this.picked = null
    this.choosing = new Choosing(this.ui, contact)
    this._lookAt(this.me)
  }

  // Off screen: what a chat opened it for is done with.
  left(): void {
    if (this.choosing === null && this.picked?.kind !== 'sent') return
    this.choosing = null
    this.picked = null
    this._lookAt(null)
  }

  _lookAt(aim: Point | null): void {
    this._live = null
    this._from = null
    this._held = false
    this._aim = aim
    this.look = null
  }

  centre(): void {
    this._aim = this.choosing === null ? null : this.me
    this._live = null
    this._from = null
    this._held = false
    this.look = null
    this.render()
  }

  zoom(by: number): void {
    this._settle()
    this._from = null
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

  // With the fingers, everything as it's drawn: only the background is drawn
  // again, when it would run out or go coarse.
  _carry(look: Look): void {
    this._held = true
    this._live = look
    if (!this._covers(look)) this._drawLand(look)
    this._place(look)
  }

  // They've lifted: drawn for where it is.
  _settle(): void {
    if (this._live === null) return
    this.look = this._live
    this._live = null
    this.render()
  }

  // The radio nearest the finger, or a closer look at the several there, else
  // the place under it, else nothing.
  tap(x: number, y: number): void {
    // Only the middle counts.
    if (this.choosing !== null) return
    // Laid out anew, and not drawn since.
    if (this.look === null) this.render()
    let nearest: Crowd | null = null
    let best = REACH
    for (const crowd of this._crowds) {
      const d = Math.hypot(crowd.x - x, crowd.y - y)
      if (d < best) {
        best = d
        nearest = crowd
      }
    }
    if (nearest !== null && nearest.of.length > 1) return this._split(nearest)
    // Again on the one picked, with others under it: all of them.
    if (nearest !== null && this._isPicked(nearest.of[0].id)) {
      const [{ id }] = nearest.of
      this.picked = null
      this.render()
      const all = this._crowds.find((crowd) => crowd.of.some((mark) => mark.id === id))
      if (all !== undefined && all.of.length > 1) return this._split(all)
    }
    const cell = this._placeAt(x, y)
    this.picked =
      nearest !== null
        ? { kind: 'radio', id: nearest.of[0].id }
        : cell !== null
          ? { kind: 'place', cell }
          : null
    // From far out there's nothing to pick yet, so it's the way in.
    if (this.picked === null && this.look !== null && gridAt(this.look) === null) {
      this._held = true
      this.look = zoomedAt(this.look, this._size, x, y, 4)
    }
    this.render()
  }

  // The place under a finger: the smallest one you're in, when it's no bigger
  // than those of the grid, else the grid's.
  _placeAt(x: number, y: number): string | null {
    const look = this.look!
    const length = gridAt(look)
    const mine = this._areas
      .filter(({ cell, followed }) => followed && cell.length >= (length ?? 0))
      .filter(({ rect }) => overlaps(rect, { x, y, width: 0, height: 0 }))
      .sort((a, b) => b.cell.length - a.cell.length)[0]
    if (mine !== undefined) return mine.cell
    if (length === null) return null
    const { lat, lon } = toEarth(look, this._size, x, y)
    return encode(lat, lon, length)
  }

  // In on them until they come apart; those that never do are listed.
  _split(crowd: Crowd): void {
    const { lat, lon } = toEarth(this.look!, this._size, crowd.x, crowd.y)
    let look = this.look!
    for (let last = 0; look.scale !== last && look.scale < PART;) {
      last = look.scale
      const at = zoomed({ lat, lon, scale: look.scale }, 1.5)
      look = at
      const marks = crowd.of.map((mark) => ({ ...mark, ...toScreen(at, this._size, mark.spot) }))
      if (grouped(marks, CROWD).length === 1) continue
      this._held = true
      this.picked = null
      this.look = moved(at, this._size, 0, -BELOW / 2)
      return this.render()
    }
    this.picked = { kind: 'radios', ids: crowd.of.map((mark) => mark.id) }
    this.render()
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    // Whoever it was for is gone.
    if (this.choosing !== null && this.choosing.contact === null) this.choosing = null
    this.choosing?.check()
    const look = (this.look ??= this._first())
    if (this._live === null) this._drawLand(look)
    this._place(this._live ?? look)
    this._watch(look)
    // Everything over the background, only when it says something else.
    const says = this._says(look)
    if (says !== this._groundKey) {
      this._groundKey = says
      clear(this._ground)
      this._drawRule(look)
      this._crowds = []
      this._areas = []
      this._draw(look)
    }
    this._drawCross(look)
    // A list being scrolled is left alone while it says the same.
    const listed = this._listed()
    if (listed !== null && listed === this._panelKey) return
    this._panelKey = listed
    clear(this._panel)
    this._panel.appendChild(
      this.choosing === null
        ? this._about(look)
        : this.choosing.panel(look.scale < AREA ? null : this._aimed(look), this._mine(look), () =>
            this.render()
          )
    )
  }

  // The point under the cross.
  _aimed(look: Look): Point {
    const { width, height } = this._size
    return toEarth(look, this._size, width / 2, (height - BELOW) / 2)
  }

  // Your radio's place, while that's what the cross is on.
  _mine(look: Look): Spot | null {
    const { me } = this
    if (me === null) return null
    const { width, height } = this._size
    const { x, y } = toScreen(look, this._size, me)
    return Math.hypot(x - width / 2, y - (height - BELOW) / 2) < ON ? me : null
  }

  // Over what would be sent: as wide as the area, when that's rough.
  _drawCross(look: Look): void {
    if (this.choosing === null) {
      this._cross.style = { display: 'none' }
      return
    }
    const { width, height } = this._size
    const { about } = this.choosing.position(this._aimed(look), this._mine(look))
    const reach = Math.max(CROSS, (about / 111_320) * look.scale)
    this._cross.style = {
      display: 'flex',
      position: 'absolute',
      left: width / 2 - reach,
      top: (height - BELOW) / 2 - reach,
      width: reach * 2,
      height: reach * 2,
      borderRadius: reach,
      borderWidth: 2,
      borderColor: colors.accent
    }
  }

  // All that's drawn over the background.
  _says(look: Look): string {
    const { messenger, setup } = this.ui
    return JSON.stringify([
      look,
      this._size,
      this.picked,
      this.me,
      this._radios().map(([id, spot]) => [
        id,
        spot.lat,
        spot.lon,
        spot.about,
        this._nameOf(id),
        this._lately(id),
        this._known(id)
      ]),
      setup.places.map((cell) => [cell, this._townOf(cell)]),
      messenger.towns !== null,
      this._busy(look)
    ])
  }

  // Who's in the areas shown, counted once the user asks for it.
  _watch(look: Look): void {
    const { ui } = this
    clear(this._people)
    if (ui.watching === null || ui.linking.role === 'linked') return
    const on = ui.setup.mapPeople
    this._people.appendChild(
      press(
        view(
          {
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.panel,
            borderWidth: 1,
            borderColor: on ? colors.geo : colors.edge,
            borderRadius: 6
          },
          [glyph('people', on ? colors.geo : colors.text)]
        ),
        () => {
          if (on) return ui.actions.setMapPeople(false)
          this.picked = { kind: 'people' }
          this.render()
        }
      )
    )
    if (!on || !ui.visible) return ui.watching.stop()
    const length = gridAt(look)
    const picked = this.picked?.kind === 'place' ? [this.picked.cell] : []
    ui.watching.look([
      ...new Set([...picked, ...(length === null ? [] : areasIn(look, this._size, length))])
    ])
  }

  // The areas shown with someone in them: how many, and whether they're
  // talking.
  _busy(look: Look): { cell: string; here: number; lively: boolean }[] {
    const { messenger, setup } = this.ui
    const length = gridAt(look)
    const cells = new Set([
      // One bigger than those shown would count in a square that isn't it.
      ...setup.places.filter((cell) => cell.length >= (length ?? 0)),
      ...(length === null || !setup.mapPeople ? [] : areasIn(look, this._size, length))
    ])
    return [...cells].flatMap((cell) => {
      const busy = messenger.busy(cell)
      if (busy === null || busy.here === 0) return []
      return [{ cell, here: busy.here, lively: lively(busy, messenger.now()) }]
    })
  }

  // How many people are in an area, small in the middle of it, or where
  // there's room; nothing where there's none.
  _count(cell: string, here: number, talking: boolean, look: Look, taken: Rect[]): void {
    const rect = cellRect(look, this._size, cell)
    const value = String(here)
    const width = FIGURE + 4 + value.length * DIGIT
    if (rect.width < width + 8 || rect.height < LINE + 4) return
    const x = rect.x + (rect.width - width) / 2
    const spot = [0.5, 0.75, 0.25]
      .map((down) => ({ x, y: rect.y + rect.height * down - LINE / 2, width, height: LINE }))
      .find((spot) => !taken.some((t) => overlaps(t, spot)))
    if (spot === undefined) return
    taken.push(spot)
    const color = talking ? colors.text : colors.muted
    this._ground.appendChild(
      view(
        {
          position: 'absolute',
          left: spot.x,
          top: spot.y,
          height: LINE,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4
        },
        [
          person(color, FIGURE),
          text(value, { color, fontSize: 11, fontWeight: talking ? 'bold' : 'normal' }, 1)
        ]
      )
    )
  }

  // What the list of radios says, when it's shown.
  _listed(): string | null {
    if (this.picked?.kind !== 'radios') return null
    const { ids } = this.picked
    return JSON.stringify([
      colors.text,
      ...ids.map((id) => [id, this._nameOf(id), this._lately(id)])
    ])
  }

  // The background and what's over it, where they go for `look`.
  _place(look: Look): void {
    const land = { ...this._landAt }
    this._land.style = {
      position: 'absolute',
      ...land,
      resizeMode: 'stretch',
      ...carry(this._landLook ?? look, look, this._size, land)
    }
    this._ground.style = {
      position: 'absolute',
      left: 0,
      top: 0,
      ...this._size,
      ...carry(this.look ?? look, look, this._size, { left: 0, top: 0 })
    }
  }

  // Whether the background still fills the screen, finely enough.
  _covers(look: Look): boolean {
    if (this._landLook === null) return false
    const { width, height } = this._size
    const { x, y, across, down } = carried(this._landLook, look, this._size)
    const { _landAt: at } = this
    return (
      down <= COARSE &&
      x + at.left * across <= 0 &&
      y + at.top * down <= 0 &&
      x + (at.left + at.width) * across >= width &&
      y + (at.top + at.height) * down >= height
    )
  }

  // What to look at before anyone moves it: you and the radios and places
  // nearest you, or whatever there is, or the whole world.
  _first(): Look {
    if (this._aim !== null) return fit([this._aim], this._size, { below: BELOW })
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

  _drawLand(look: Look): void {
    const { ui, _size: size } = this
    if (ui.ground === null) return
    // Which areas they are changes once the fingers lift.
    const grid = this._grid(this.look ?? look)
    const key = JSON.stringify([look, size, colors.land, grid])
    if (key === this._landKey) return
    this._landKey = key
    const { towns } = ui.messenger
    const picture = ui.ground.draw(
      look,
      size,
      { ...colors, town: colors.accent, grid: colors.geo },
      towns === null ? [] : lived(look, size, towns),
      grid
    )
    this._land.source = picture?.source ?? null
    this._landLook = look
    if (picture === null) return
    // Half a screen more on every side, to drag in.
    this._landAt = {
      left: -size.width / 2,
      top: -size.height / 2,
      width: picture.width,
      height: picture.height
    }
  }

  _drawRule(look: Look): void {
    const { says, width } = rule(look)
    const side = { width: 1, height: 5, backgroundColor: colors.soft }
    clear(this._rule)
    this._rule.appendChild(text(style.say(says), { color: colors.soft, fontSize: 10 }, 1))
    this._rule.appendChild(
      view({ width, flexDirection: 'row', alignItems: 'flex-end' }, [
        view(side),
        view({ flex: 1, height: 1, backgroundColor: colors.soft }),
        view(side)
      ])
    )
  }

  _draw(look: Look): void {
    const { ui, _size: size } = this
    const taken: Rect[] = []
    // A name in the middle of `x`, if nothing's written there yet, or all the
    // same with `must`; whether it was. `apart` is the room it wants around,
    // from anything but `next`, which it only has to keep off.
    const name = (
      x: number,
      y: number,
      value: string,
      color: string,
      bold = false,
      must = false,
      apart = 0,
      next: Rect | null = null
    ) => {
      const width = value.length * LETTER + 4
      const rect = { x: x - width / 2, y, width, height: 16 }
      const room = {
        x: rect.x - apart,
        y: rect.y - apart,
        width: width + apart * 2,
        height: rect.height + apart * 2
      }
      if (!must && taken.some((t) => overlaps(t, t === next ? rect : room))) return false
      taken.push(rect)
      this._ground.appendChild(
        text(
          value,
          {
            ...centred(rect),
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
    this._areas = this._places(look).filter(
      ({ rect }) =>
        rect.width >= SMALL &&
        overlaps(rect, {
          x: -size.width / 2,
          y: -size.height / 2,
          width: size.width * 2,
          height: size.height * 2
        })
    )
    for (const area of this._areas) this._ground.appendChild(this._square(area, look))

    // Marks first, so no name is written over one; then names, whoever is
    // picked before anyone else.
    const { me } = this
    const you = me === null ? null : toScreen(look, size, me)
    // Where you and the radios are, so a town under one is named beside it.
    const marked: Rect[] = []
    if (you !== null) marked.push(around(you, 8))
    const marks = this._radios().map(([id, spot]) => ({
      id,
      spot,
      ...toScreen(look, size, spot)
    }))
    // Whoever is picked stays apart from the rest, to be seen.
    this._crowds = [
      ...marks.filter((mark) => this._isPicked(mark.id)).map((mark) => ({ ...mark, of: [mark] })),
      ...grouped(
        marks.filter((mark) => !this._isPicked(mark.id)),
        CROWD
      )
    ].filter(seen)
    for (const crowd of this._crowds) marked.push(around(crowd, crowd.of.length > 1 ? 16 : 8))
    taken.push(...marked)
    // You under them, so a count over you can be read; the newest on top.
    if (you !== null) {
      this._ground.appendChild(disc(you, 11, { borderWidth: 1, borderColor: colors.soft }))
      this._ground.appendChild(disc(you, 4.5, { backgroundColor: colors.text }))
    }
    for (const crowd of [...this._crowds].reverse()) {
      if (crowd.of.length > 1) this._ground.appendChild(this._crowd(crowd))
      else this._mark(crowd.of[0], look)
    }
    if (you !== null) {
      name(you.x, you.y + 13, style.say('you'), colors.text, true, true)
    }
    const alone = this._crowds.filter((crowd) => crowd.of.length === 1).map((crowd) => crowd.of[0])
    for (const mark of alone.sort((a, b) => rank(this, a) - rank(this, b))) {
      // One nobody named says nothing until it's tapped.
      if (RAW.test(this._nameOf(mark.id))) continue
      const near = mark.spot.about > 0 ? ' · about here' : ''
      const picked = this._isPicked(mark.id)
      name(
        mark.x,
        mark.y - (picked ? 32 : 24),
        this._nameOf(mark.id) + near,
        this._known(mark.id) ? colors.accent : this._lately(mark.id) ? colors.text : colors.soft,
        true,
        picked
      )
    }
    if (this.picked?.kind === 'sent') {
      const { position } = this.picked
      const at = toScreen(look, size, position)
      this._sent(at, (position.about / 111_320) * look.scale)
    }
    // The code of the one picked comes before any town, those around it after.
    const picked = this.picked?.kind === 'place' ? this.picked.cell : null
    if (picked !== null) this._code(picked, look, taken, true)
    const mine = this._areas.filter((area) => area.followed)
    for (const { rect, cell, town } of mine) {
      const value = town ?? '#' + cell
      if (town === null && cell === picked) continue
      // Over it, else under or beside it; over it anyway if none is free.
      const x = rect.x + rect.width / 2
      const beside = (rect.width + value.length * LETTER) / 2 + 6
      const middle = rect.y + rect.height / 2 - 8
      const spots = [
        [x, rect.y - 18],
        [x, rect.y + rect.height + 2],
        [x + beside, middle],
        [x - beside, middle]
      ]
      if (spots.some(([x, y]) => name(x, y, value, colors.accent, true))) continue
      name(spots[0][0], spots[0][1], value, colors.accent, true, true)
    }
    for (const { cell, here, lively } of this._busy(look)) {
      this._count(cell, here, lively, look, taken)
    }
    // Nor is a town or country named under the scale or the zoom buttons.
    taken.push(
      { x: 0, y: 0, width: 24 + rule(look).width, height: 40 },
      { x: size.width - 62, y: 0, width: 62, height: 172 }
    )
    if (look.scale >= NAMED) {
      for (const country of countriesIn(look, SPACED)) {
        const at = toScreen(look, size, country)
        if (!seen(at)) continue
        const width = (country.name.length + 1) * SPACED
        const rect = { x: at.x - width / 2, y: at.y - 8, width, height: 16 }
        if (taken.some((t) => overlaps(t, rect))) continue
        taken.push(rect)
        this._ground.appendChild(
          text(
            country.name.toUpperCase(),
            {
              ...centred(rect),
              color: colors.muted,
              fontSize: 10,
              fontWeight: 'bold',
              letterSpacing: 2
            },
            1
          )
        )
      }
    }
    const named = new Set(mine.map((a) => a.town))
    // Moved but no closer: those named already come first, so none gives way
    // to one that only just came in.
    const before = this._namedAt === look.scale ? this._named : new Set<string>()
    this._named = new Set()
    this._namedAt = look.scale
    for (const town of [
      ...towns.filter(({ cell }) => before.has(cell)),
      ...towns.filter(({ cell }) => !before.has(cell))
    ]) {
      if (named.has(town.name)) continue
      const at = toScreen(look, size, town.at)
      if (!seen(at) || !this._town(at, town.name, marked, name)) continue
      this._named.add(town.cell)
      // Its dot would be drawn over the mark on it.
      if (marked.some((m) => overlaps(m, around(at, 1.5)))) continue
      this._ground.appendChild(disc(at, 1.5, { backgroundColor: colors.soft }))
    }
    if (picked !== null) {
      for (const cell of this._beside(picked, look)) this._code(cell, look, taken, false)
    }
  }

  // A town's name under its dot, or, where a radio or you are on it, under,
  // over or beside that mark; whether there was room.
  _town(at: { x: number; y: number }, value: string, marked: Rect[], name: Named): boolean {
    const soft = (x: number, y: number, next: Rect | null = null) =>
      name(x, y, value, colors.soft, false, false, SPREAD, next)
    if (soft(at.x, at.y + 3)) return true
    const width = value.length * LETTER + 4
    const own = { x: at.x - width / 2, y: at.y - 2, width, height: 21 }
    const on = marked.find((m) => overlaps(m, own))
    if (on === undefined) return false
    const beside = (on.width + width) / 2 + 6
    const middle = on.y + on.height / 2 - 8
    const x = on.x + on.width / 2
    return [
      [at.x, on.y + on.height + 2],
      [at.x, on.y - 18],
      [x + beside, middle],
      [x - beside, middle]
    ].some(([x, y]) => soft(x, y, on))
  }

  // Those around the one picked, in the same bigger area.
  _beside(cell: string, look: Look): string[] {
    const grid = this._grid(look)
    if (grid === null || grid.length !== cell.length) return []
    return neighbours(cell).filter((near) => near.startsWith(grid.within ?? ''))
  }

  // An area's code inside it, wherever nothing's written yet. The one picked
  // always says its own; the rest are fainter, and only where they fit.
  _code(cell: string, look: Look, taken: Rect[], picked: boolean): void {
    const { width: right, height } = this._size
    const rect = cellRect(look, this._size, cell)
    // The part of it that's seen, clear of the panel.
    const [left, top] = [Math.max(0, rect.x), Math.max(0, rect.y)]
    const across = Math.min(right, rect.x + rect.width) - left
    const down = Math.min(height - BELOW, rect.y + rect.height) - top
    const width = (cell.length + 1) * CODE + 4
    const fits = across >= width && down >= LINE + 4
    if (!fits && (!picked || across <= 0 || down <= 0)) return
    const x = left + (across - width) / 2
    const spots = (
      fits
        ? [top + 3, top + down - LINE - 3, top + (down - LINE) / 2]
        : [Math.min(rect.y, rect.y + (rect.height - SMALL) / 2) - LINE - 2]
    ).map((y) => ({ x, y, width, height: LINE }))
    const at =
      spots.find((spot) => !taken.some((t) => overlaps(t, spot))) ?? (picked ? spots[0] : null)
    if (at === null) return
    taken.push(at)
    this._ground.appendChild(
      text(
        '#' + cell,
        {
          ...centred(at),
          color: this._chatColor(cell),
          opacity: picked ? 1 : NEXT,
          fontSize: 9.5,
          fontWeight: picked ? 'bold' : 'normal'
        },
        1
      )
    )
  }

  // The areas marked off: those in the bigger one that holds the place
  // picked, while it's on screen, else the middle of it.
  _grid(look: Look): Grid | null {
    const length = gridAt(look)
    if (length === null) return null
    const middle = holding(this._middle(look, length), length)
    if (this.picked?.kind !== 'place' || middle === null) return { length, within: middle }
    const { cell } = this.picked
    const shown = overlaps(cellRect(look, this._size, cell), { x: 0, y: 0, ...this._size })
    return {
      length,
      within: shown && cell.length >= middle.length ? holding(cell, length) : middle
    }
  }

  // The places followed, and the one picked: the rest are the grid's.
  _places(look: Look): Area[] {
    const { places } = this.ui.setup
    const { picked } = this
    const area = (cell: string, followed: boolean) => ({
      cell,
      town: this._townOf(cell),
      followed,
      // One you're in still shows, and takes a tap, from far out.
      rect: followed ? least(cellRect(look, this._size, cell)) : cellRect(look, this._size, cell)
    })
    return [
      ...places.map((cell) => area(cell, true)),
      ...(picked?.kind === 'place' && !places.includes(picked.cell)
        ? [area(picked.cell, false)]
        : [])
    ]
  }

  // What it's called, or null when only its code is known.
  _townOf(cell: string): string | null {
    const { messenger, setup } = this.ui
    const name = setup.places.includes(cell)
      ? messenger.placeName(cell)
      : (messenger.towns?.name(cell) ?? null)
    return name === '#' + cell ? null : name
  }

  _square({ cell, followed, rect }: Area, look: Look): any {
    const picked = this.picked?.kind === 'place' && this.picked.cell === cell
    // One of the bigger ones, seen from inside it, would only tint the map.
    const around = cell.length < (gridAt(look) ?? 0)
    // Its sides no further off than a drag can bring in: close up a big one
    // is millions of pixels wide.
    const { width, height } = this._size
    const left = Math.max(rect.x, -2 * width)
    const top = Math.max(rect.y, -2 * height)
    return view(
      {
        position: 'absolute',
        left,
        top,
        width: Math.min(rect.x + rect.width, 3 * width) - left,
        height: Math.min(rect.y + rect.height, 3 * height) - top,
        borderRadius: 4,
        borderWidth: picked ? 2 : 1,
        borderColor: this._chatColor(cell),
        opacity: picked || followed ? 1 : 0.6
      },
      // Filled once it's yours: you're in it.
      (followed || picked) && !around
        ? [view({ flex: 1, backgroundColor: this._chatColor(cell), opacity: picked ? 0.16 : 0.12 })]
        : []
    )
  }

  // One someone sent: a ring round it, or as wide as it's rough.
  _sent(at: { x: number; y: number }, reach: number): void {
    if (reach > 15) {
      this._ground.appendChild(disc(at, reach, { backgroundColor: colors.accent, opacity: 0.14 }))
    }
    this._ground.appendChild(disc(at, 15, { borderWidth: 2, borderColor: colors.accent }))
    this._ground.appendChild(disc(at, 5, { backgroundColor: colors.accent }))
  }

  _mark(mark: Mark, look: Look): void {
    const lately = this._lately(mark.id)
    const color = this._color([mark.id])
    const reach = (mark.spot.about / 111_320) * look.scale
    if (reach > 10) {
      this._ground.appendChild(disc(mark, reach, { backgroundColor: color, opacity: 0.1 }))
    }
    if (this._isPicked(mark.id)) {
      this._ground.appendChild(disc(mark, 15, { borderWidth: 2, borderColor: color }))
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

  // Several too near each other to tell apart: how many, lit if any was
  // heard lately.
  _crowd(crowd: Crowd): any {
    const ids = crowd.of.map((mark) => mark.id)
    const lately = ids.some((id) => this._lately(id))
    const color = this._color(ids)
    const picked = this.picked?.kind === 'radios' && this.picked.ids.includes(ids[0])
    const side = crowd.of.length > 9 ? 32 : 28
    return view(
      {
        position: 'absolute',
        left: crowd.x - side / 2,
        top: crowd.y - side / 2,
        width: side,
        height: side,
        borderRadius: 6,
        borderWidth: picked ? 3 : 1.5,
        borderColor: picked ? colors.text : color,
        backgroundColor: lately ? color : colors.well,
        alignItems: 'center',
        justifyContent: 'center'
      },
      [
        text(
          String(crowd.of.length),
          { color: lately ? colors.ground : colors.soft, fontSize: 13, fontWeight: 'bold' },
          1
        )
      ]
    )
  }

  _isPicked(id: string): boolean {
    return this.picked?.kind === 'radio' && this.picked.id === id
  }

  _lately(id: string): boolean {
    return this.ui.messenger.heard.recent(id)
  }

  // A radio of someone in your contacts.
  _known(id: string): boolean {
    return this._contact(id)?.saved === true
  }

  // Yours are in the main colour, contacts and the chats you're in: a radio
  // of theirs, or several together with one of theirs just heard.
  _color(ids: string[]): string {
    const lately = ids.filter((id) => this._lately(id))
    if ((lately.length > 0 ? lately : ids).some((id) => this._known(id))) return colors.accent
    return lately.length > 0 ? colors.soft : colors.muted
  }

  _chatColor(cell: string): string {
    return this.ui.setup.places.includes(cell) ? colors.accent : colors.geo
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
    if (picked?.kind === 'sent') return sentPosition(this.ui, picked.position, picked.by)
    if (picked?.kind === 'radios') return this._aboutRadios(picked.ids)
    if (picked?.kind === 'place') return this._aboutPlace(picked.cell)
    if (picked?.kind === 'people' && !this.ui.setup.mapPeople) return this._askPeople()
    const radios = this._radios()
    if (radios.length === 0) return this._aboutArea(look)

    const lately = radios.filter(([id]) => this._lately(id)).length
    const earlier = radios.length - lately
    const key = (mark: object, words: string) =>
      view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        view({ width: 10, height: 10, borderRadius: 3, ...mark }),
        text(style.say(words), { color: colors.soft, fontSize: 12, flex: 1 })
      ])
    const area = this._area(look)
    return panel([
      ...(area === null
        ? []
        : [text(area, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1)]),
      ...(lately > 0
        ? [key({ backgroundColor: colors.soft }, count(lately) + ' heard lately')]
        : []),
      ...(earlier > 0
        ? [
            key(
              { borderWidth: 2, borderColor: colors.muted },
              (lately > 0 ? earlier : count(earlier)) + ' heard earlier'
            )
          ]
        : []),
      key({ borderWidth: 1, borderColor: colors.geo }, 'public chats · tap one to look in'),
      ...(this.ui.setup.places.length > 0 || radios.some(([id]) => this._known(id))
        ? [key({ backgroundColor: colors.accent }, "your contacts, and chats you're in")]
        : [])
    ])
  }

  // Radios at one spot: a tap on one says who it is.
  _aboutRadios(ids: string[]): any {
    const list = scroll({}, { height: Math.min(ids.length, LISTED) * LISTING })
    for (const id of ids) {
      list.content.appendChild(
        press(
          view({ height: LISTING, flexDirection: 'row', alignItems: 'center', gap: 10 }, [
            text(
              this._nameOf(id),
              { color: this._lately(id) ? colors.text : colors.soft, fontSize: 13, flex: 1 },
              1
            ),
            text('›', { color: colors.muted, fontSize: 14 })
          ]),
          () => {
            this.picked = { kind: 'radio', id }
            this.render()
          }
        )
      )
    }
    return panel([
      text(style.say(count(ids.length) + ' here'), {
        color: colors.text,
        fontSize: 14,
        fontWeight: 'bold'
      }),
      list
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
      if (page === 'contact') this.ui.showInfo(contact)
      else this.ui.goTo(contact)
    }
    return panel([
      text(
        this._nameOf(id),
        { color: this._known(id) ? colors.accent : colors.text, fontSize: 16, fontWeight: 'bold' },
        1
      ),
      text(style.say(said), { color: colors.text, fontSize: 13 }),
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

  // Counting is asked for first: it's the one thing here that tells anyone
  // where you look.
  _askPeople(): any {
    return panel([
      text(style.say("see who's here"), { color: colors.text, fontSize: 16, fontWeight: 'bold' }),
      text('How many people are in each public chat, and when someone last wrote.', {
        color: colors.text,
        fontSize: 13
      }),
      text('The servers Bitchat uses will see your internet address and the areas you look at.', {
        color: colors.soft,
        fontSize: 12,
        lineHeight: 17
      }),
      buttons([
        button(
          'show people',
          () => {
            this.picked = null
            this.ui.actions.setMapPeople(true)
          },
          primary()
        ),
        button(
          'not now',
          () => {
            this.picked = null
            this.render()
          },
          chip(colors.text)
        )
      ])
    ])
  }

  _aboutPlace(cell: string): any {
    const { messenger, setup, actions } = this.ui
    const followed = setup.places.includes(cell)
    const town = this._townOf(cell)
    const busy = messenger.busy(cell)
    const said = busy === null ? '' : busyLine(busy, messenger.now())
    // Its own chat, or the channel it's linked into.
    const chat = () =>
      messenger.contacts.get('geo:' + cell) ??
      messenger.contacts.all().find((c) => c.places.includes(cell)) ??
      null
    const open = () => {
      const contact = chat()
      if (contact !== null) this.ui.goTo(contact)
    }
    return panel([
      view({ flexDirection: 'row', alignItems: 'baseline', gap: 8 }, [
        ...(town === null
          ? []
          : [
              text(town, { color: colors.text, fontSize: 16, fontWeight: 'bold', flexShrink: 1 }, 1)
            ]),
        text('#' + cell, { color: this._chatColor(cell), fontSize: 14 }, 1),
        view({ flex: 1 }),
        text(style.say(level(cell) ?? ''), { color: colors.muted, fontSize: 12 }, 1)
      ]),
      text(said === '' ? 'A public chat for everyone in this square.' : style.say(said), {
        color: colors.text,
        fontSize: 13
      }),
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

  // The place in the middle of what's seen, clear of the panel.
  _middle(look: Look, length = CITY): string {
    const { width, height } = this._size
    const { lat, lon } = toEarth(look, this._size, width / 2, (height - BELOW) / 2)
    return encode(lat, lon, length)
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
        name ?? style.say('public chats by area'),
        { color: colors.text, fontSize: 16, fontWeight: 'bold' },
        1
      ),
      ...(name === null ? [] : [text(where, { color: colors.soft, fontSize: 12 })]),
      text(gridAt(look) !== null ? 'Tap a square to join its chat.' : 'Tap the map to zoom in.', {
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

// Words in the middle of the room counted for them, and what's drawn over it.
function centred({ x, y, width }: Rect): object {
  return {
    position: 'absolute',
    left: x - SPARE,
    top: y,
    width: width + SPARE * 2,
    textAlign: 'center'
  }
}

function around(at: { x: number; y: number }, by: number): Rect {
  return { x: at.x - by, y: at.y - by, width: by * 2, height: by * 2 }
}

function slipped({ from, to }: Shift): boolean {
  return Math.abs(to.x - from.x) > SLIPPED || Math.abs(to.y - from.y) > SLIPPED
}

// Moves and stretches a view at `left` and `top`, drawn for one look, to
// where it goes in another.
function carry(
  drawn: Look,
  look: Look,
  size: Size,
  { left, top }: { left: number; top: number }
): object {
  const { x, y, across, down } = carried(drawn, look, size)
  return {
    transformOrigin: [0, 0],
    transform: [
      { translateX: x + (across - 1) * left },
      { translateY: y + (down - 1) * top },
      { scaleX: across },
      { scaleY: down }
    ]
  }
}

function count(n: number): string {
  return n + (n === 1 ? ' radio' : ' radios')
}

import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Spot } from '../where.ts'
import { busyLine, lively } from '../busy.ts'
import {
  apart,
  areasIn,
  bearing,
  carried,
  cellRect,
  countriesIn,
  edgesIn,
  far,
  fit,
  gridAt,
  grouped,
  lived,
  moved,
  overlaps,
  pinched,
  rule,
  toEarth,
  toScreen,
  townsIn,
  widthOf,
  world,
  zoomed,
  zoomedAt
} from '../map.ts'
import type { Look, Point, Rect, Size } from '../map.ts'
import type { Shift } from '../fingers.ts'
import { center, encode } from 'anypath/geohash'
import native from 'bare-native'
import { displayName } from '../contacts.ts'
import type { Position } from '../position.ts'
import { addPerson } from './people.ts'
import { roomSeed } from '../sigil.ts'
import { buttons, panel } from './map-panel.ts'
import { named as streetNames, places as smaller } from '../streets.ts'
import type { Somewhere, Spread } from '../streets.ts'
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
  link,
  action,
  avatar,
  cardHeight,
  FACE,
  drawn,
  input,
  list,
  listed,
  pictured,
  pinch,
  pathRow,
  press,
  splits,
  topBar,
  scroll,
  fitOnApple,
  ago
} from './kit.ts'
import { chevron, icon } from './icons.ts'
import style from './style.ts'

const { Image } = native

// The size of place that names where you're looking: a city's.
const CITY = 5
// A place smaller than this on screen is too small to tap, or see.
const SMALL = 26
// Two radios are told apart down to about this close.
const PART = 60_000
// Radios drawn at once, the newest.
const DRAWN = 150
// How near a mark a tap has to be.
const REACH = 26
// Radios nearer each other than this are drawn as one, with how many.
const CROWD = 40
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
// How strong the lines between areas are: there to be found, not to be read.
const EDGES = 0.14
// Drawn with this much more at each side than a name is counted as: letters are
// only counted, wide ones take more, and a Mac's field keeps some to itself.
const SPARE = 20
// A country's name, in spaced capitals.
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
// From how close radios nobody saved have their names.
const NAMES = 2500
// How wide a friend's card is on it.
const CARD = 34
// A bubble over an area with people in it: how tall, with what it points with.
const BUBBLE = 28
const POINT = 7
// One place alone, with enough round it to tell where it is: some 25 km across.
const TOWN = 1600
// Those further off than this don't widen what it opens on, in metres.
const ROUND = 60_000
// Friends in the panel, before one is picked.
const FRIENDS = 2
// The background waits this long, so the page is there first.
const FRAME = 40
// How many towns are offered as one is typed.
const FOUND = 5
// People in a city, and in a big town.
const HUGE = 250_000
const LARGE = 8_000
// From how close streets have their names, how many at once, and how wide a
// letter of one is.
const STREETS = 26_000
const LABELS = 30
const SMALLER = 6.3
// From how close hamlets and quarters are named, and what counts as one.
const VILLAGES = 500
const HAMLETS = 9_000
const HAMLET = 300
// How far from a village's middle still is it, in metres.
const INSIDE = 1500
// How far a street may turn and still be written along.
const STRAIGHT = 0.3

interface Lettering {
  fontSize: number
  fontWeight: string
  // How wide one letter is counted as.
  letter: number
}

const BIG: Lettering = { fontSize: 15, fontWeight: '600', letter: 8.3 }
const MIDDLE: Lettering = { fontSize: 14, fontWeight: '500', letter: 7.8 }
const LITTLE: Lettering = { fontSize: 13, fontWeight: 'normal', letter: LETTER }

// Part of a street, straight enough: its middle, how long, and its slope.
interface Run {
  x: number
  y: number
  long: number
  angle: number
}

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
  // How many are there, where that's counted.
  here: number
  lively: boolean
}

type Picked =
  | { kind: 'radio'; id: string }
  // All at one spot, however close you look.
  | { kind: 'radios'; ids: string[] }
  | { kind: 'place'; cell: string }
  | { kind: 'people' }
  // Whose map it is.
  | { kind: 'credit' }
  // One someone sent, and who.
  | { kind: 'sent'; position: Position; by: string | null }
  | null

// `~/map`: the radios heard and where they last said they were, over the
// places (public chats by area) you follow or could join. It opens on what's
// known of where you are: your radio, those near it, a place you follow, or the
// town you gave. With none of them it asks for one. From far out the
// background is land, water, roads and towns from inside the app; close in it's
// OpenStreetMap's streets, fetched for where you look and kept.
export default class MapScreen {
  ui: Ui
  root: any
  picked: Picked
  // Null until it's first drawn, and to start over.
  look: Look | null
  // Picking a position to send, with what's in the middle.
  choosing: Choosing | null
  _streeted: () => void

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
  // What the ground says, to draw it again only when that changes.
  _groundKey: string | null
  _drawing: ReturnType<typeof setTimeout> | null
  // Where to go: typed over the map, and what that finds.
  _field: any
  _found: any
  // How far a round distance is, in the corner.
  _rule: any
  // Whose map it is, as its licence asks.
  _credit: any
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
  // Where each area's bubble is, to tap.
  _bubbles: { cell: string; called: string; rect: Rect }[]
  // Towns named at that scale when last drawn: they stay as it moves.
  _named: Set<string>
  _namedAt: number
  // Whether it's what's on screen.
  _shown: boolean
  // The streets drawn last, and what's called what on them.
  _streets: Spread[]
  _smaller: Somewhere[]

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
    this._bubbles = []
    this._drawing = null
    this._named = new Set()
    this._namedAt = 0
    this._shown = false
    this._streets = []
    this._smaller = []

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
    this._found = view({ position: 'absolute', left: 0, right: 0, top: 0 })
    // Streets as they come, a few at a time.
    this._streeted = () => this._shown && this._drawLater(this.look)
    this.ui.streets?.on('change', this._streeted)
    this._field = input('find a town or a friend')
    this._field.returnKeyType = 'search'
    this._field.style = { flex: 1, color: colors.text, fontSize: 17, padding: 0 }
    this._field.on('change', () => this._drawFound())
    this._field.on('submit', () => this._finds()[0]?.go())
    this._panel = view({ position: 'absolute', left: 0, right: 0, bottom: 0 })
    this._rule = view({ position: 'absolute', left: 14, top: 14, gap: 3 })
    this._credit = press(
      view({ position: 'absolute', right: 8, top: 8, padding: 6 }, [
        text('© OpenStreetMap', { color: colors.soft, fontSize: 12 }, 1)
      ]),
      () => {
        this.picked = { kind: 'credit' }
        this.render()
      }
    )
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
            backgroundColor: colors.field,
            borderRadius: 14
          },
          [text(label, { color: colors.text, fontSize: 19 })]
        ),
        () => this.zoom(by)
      )
    this._cross = view({ display: 'none' })
    this._stage = view({ flex: 1, overflow: 'hidden' }, [
      view({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }, [
        this._land,
        this._ground,
        this._cross
      ]),
      touch,
      // Fingers do it on a phone.
      ...(Bare.platform === 'android'
        ? []
        : [
            view({ position: 'absolute', right: 12, top: 36, gap: 8 }, [
              zoom('+', 2),
              zoom('−', 0.5)
            ])
          ]),
      this._rule,
      this._credit,
      this._panel,
      this._found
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
        view(
          {
            flex: 1,
            height: 46,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 12,
            borderRadius: 23,
            backgroundColor: colors.tint
          },
          [this._field]
        ),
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
    if (this.choosing !== null) return this._lookAt(this.ui.where.spots.get(id) ?? null)
    this.picked = { kind: 'radio', id }
    this._lookAt(this.ui.where.spots.get(id) ?? null)
  }

  // Round a town, with its public chat to join.
  // Choosing where to send, the map only moves there.
  showTown(cell: string, spot = cell): void {
    if (this.choosing !== null) return this._lookAt(center(spot))
    this.picked = { kind: 'place', cell }
    this.ui.town ??= cell
    this._lookAt(center(spot))
  }

  // For a position to send in a conversation, starting from your radio.
  choose(contact: Contact): void {
    this.picked = null
    this.choosing = new Choosing(this.ui, contact)
    this._lookAt(this.me)
  }

  // Off screen: what a chat opened it for is done with.
  // Built anew, by day or by night.
  close(): void {
    this.ui.streets?.removeListener('change', this._streeted)
    if (this._shown) this.ui.streets?.rest()
  }

  left(): void {
    if (this._shown) this.ui.streets?.rest()
    this._shown = false
    if (this._drawing !== null) clearTimeout(this._drawing)
    this._drawing = null
    if (this._field.value !== '') this._type('')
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
    const bubble = this._bubbles.find(({ rect }) => overlaps(rect, { x, y, width: 0, height: 0 }))
    if (bubble !== undefined) {
      this.picked = { kind: 'place', cell: bubble.cell }
      return this.render()
    }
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

  // The area under a finger, as big as makes sense from this close; null from
  // too far out for any.
  _placeAt(x: number, y: number): string | null {
    const look = this.look!
    const length = gridAt(look)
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
    this._shown = true
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    // Whoever it was for is gone.
    if (this.choosing !== null && this.choosing.contact === null) this.choosing = null
    this.choosing?.check()
    const look = (this.look ??= this._first())
    if (this._live === null) this._drawLater(look)
    this._place(this._live ?? look)
    this._watch(look)
    // Everything over the background, only when it says something else.
    const says = this._says(look)
    if (says !== this._groundKey) {
      this._groundKey = says
      clear(this._ground)
      this._drawRule(look)
      this._crowds = []
      this._bubbles = []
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

  // The page first, with the background it had: a new one takes a moment, and
  // coming back to the map, or to another part of it, must not wait for that.
  _drawLater(look: Look | null): void {
    if (this._drawing !== null || look === null) return
    this.ui.streets?.look(look, this._size)
    // With nothing to draw it, it's never there: asked again, it'd go on for good.
    if (this.ui.ground === null || this._landKey === this._keyOf(look)) return
    this._drawing = setTimeout(() => {
      this._drawing = null
      if (this.root.destroyed || this.look === null || this._live !== null) return
      this._drawLand(this.look)
      this.render()
    }, FRAME)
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
      this.choosing !== null,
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
      this._landKey,
      this._areas(look)
    ])
  }

  // Who's in the areas shown, counted once the user asks for it.
  _watch(look: Look): void {
    const { ui } = this
    if (ui.watching === null || ui.linking.role === 'linked') return
    const on = ui.setup.mapPeople
    if (!on || !ui.visible) return ui.watching.stop()
    const length = gridAt(look)
    const picked = this.picked?.kind === 'place' ? [this.picked.cell] : []
    ui.watching.look([
      ...new Set([...picked, ...(length === null ? [] : areasIn(look, this._size, length))])
    ])
  }

  // The areas to say: those you're in, those with someone in them once that's
  // counted, and the one picked.
  _areas(look: Look): Area[] {
    const { messenger, setup } = this.ui
    const length = gridAt(look)
    const picked = this.picked?.kind === 'place' ? this.picked.cell : null
    const cells = new Set([
      ...(picked === null ? [] : [picked]),
      ...setup.places,
      ...(length === null || !setup.mapPeople ? [] : areasIn(look, this._size, length))
    ])
    const areas = [...cells].flatMap((cell): Area[] => {
      const busy = messenger.busy(cell)
      const here = busy?.here ?? 0
      const followed = setup.places.includes(cell)
      if (here === 0 && !followed && cell !== picked) return []
      const talks = busy !== null && lively(busy, messenger.now())
      return [{ cell, town: this._townOf(cell), followed, here, lively: talks }]
    })
    const worth = (area: Area) =>
      (area.cell === picked ? 2e6 : 0) + (area.followed ? 1e6 : 0) + area.here
    return areas.sort((a, b) => worth(b) - worth(a))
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
    const round = (points: Point[]) => {
      const look = fit(points, this._size, { below: BELOW })
      // One place alone would be so close there's nothing to know it by.
      return look.scale <= TOWN ? look : fit(points, this._size, { below: BELOW, near: TOWN })
    }
    if (this._aim !== null) return round([this._aim])
    const { me } = this
    const others: Point[] = [
      ...this._radios().map(([, spot]) => spot),
      // A region's middle is nowhere near you.
      ...this.ui.setup.places.filter((cell) => cell.length >= CITY - 1).map((cell) => center(cell))
    ]
    const town = this.ui.town
    const from = me ?? (town === null ? others[0] : center(town))
    if (from === undefined) return world(this._size, { below: BELOW })
    const near = others
      .filter((point) => apart(from, point) < ROUND)
      .sort((a, b) => apart(from, a) - apart(from, b))
      .slice(0, 8)
    return round([from, ...near])
  }

  // Everyone else's radio, the last placed first.
  _radios(): [string, Spot][] {
    return [...this.ui.where.spots]
      .filter(([id]) => id !== this.own)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, DRAWN)
  }

  _keyOf(look: Look): string {
    const streets = this.ui.streets?.within(look, this._size) ?? []
    return JSON.stringify([
      look,
      this._size,
      colors.land,
      streets.map(({ z, x, y }) => [z, x, y].join('/'))
    ])
  }

  _drawLand(look: Look): void {
    const { ui, _size: size } = this
    if (ui.ground === null) return
    const key = this._keyOf(look)
    if (key === this._landKey) return
    this._landKey = key
    const { towns } = ui.messenger
    this._streets = ui.streets?.within(look, size) ?? []
    // Further out, the towns inside the app are all there's room for.
    this._smaller = look.scale < VILLAGES ? [] : smaller(this._streets)
    const picture = ui.ground.draw(
      look,
      size,
      { ...colors, town: colors.accent },
      towns === null ? [] : lived(look, size, towns),
      'map',
      this._streets
    )
    this._land.source = picture?.source ?? null
    this._landLook = look
    if (picture === null) return
    pictured()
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
    const credited = this._streets.length > 0
    this._credit.style = { ...this._credit.style, display: credited ? 'flex' : 'none' }
    this._rule.appendChild(text(style.say(says), { color: colors.soft, fontSize: 13 }, 1))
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
      size: Lettering,
      must = false,
      apart = 0,
      next: Rect | null = null
    ) => {
      const width = value.length * size.letter + 4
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
            fontSize: size.fontSize,
            fontWeight: size.fontWeight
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
    const picked = this.picked?.kind === 'place' ? this.picked.cell : null
    const areas = this._areas(look)
    this._drawEdges(look)
    // How far each number reaches, as it's for a village or for half a country.
    for (const { cell, here } of areas) {
      if (here > 0 && cell !== picked) this._ground.appendChild(this._square(cell, look, false))
    }
    if (picked !== null) this._ground.appendChild(this._square(picked, look))

    // Marks first, so no name is written over one; then names, whoever is
    // picked before anyone else.
    const { me } = this
    // Thousands of screens away, nothing is drawn right, not even what's here.
    const own = me === null ? null : toScreen(look, size, me)
    const you = own !== null && seen(own) ? own : null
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
    for (const crowd of this._crowds) marked.push(around(crowd, crowd.of.length > 1 ? 22 : 12))
    taken.push(...marked)
    // You under them, so a count over you can be read; the newest on top.
    if (you !== null) {
      this._ground.appendChild(disc(you, 26, { backgroundColor: faint(colors.text, 0.1) }))
      this._ground.appendChild(disc(you, 7, { backgroundColor: colors.text }))
    }
    for (const crowd of [...this._crowds].reverse()) {
      if (crowd.of.length > 1) this._ground.appendChild(this._crowd(crowd))
      else this._mark(crowd.of[0], look)
    }
    if (you !== null) {
      name(you.x, you.y + 13, style.say('you'), colors.text, BIG, true)
    }
    const alone = this._crowds.filter((crowd) => crowd.of.length === 1).map((crowd) => crowd.of[0])
    for (const mark of alone.sort((a, b) => rank(this, a) - rank(this, b))) {
      // One nobody named says nothing until it's tapped.
      if (RAW.test(this._nameOf(mark.id))) continue
      const chosen = this._isPicked(mark.id)
      const friend = this._known(mark.id)
      if (!friend && !chosen && look.scale < NAMES) continue
      // Under a friend's card; over the dot of anyone else.
      const y = friend ? mark.y + cardHeight(CARD) / 2 + 3 : mark.y - 26
      name(mark.x, y, this._nameOf(mark.id), friend ? colors.text : colors.soft, BIG, chosen)
    }
    if (this.picked?.kind === 'sent') {
      const { position } = this.picked
      const at = toScreen(look, size, position)
      this._sent(at, (position.about / 111_320) * look.scale)
    }
    for (const area of areas) this._bubble(area, look, taken)
    // Nor is a town or country named under the scale or the zoom buttons.
    taken.push(
      { x: 0, y: 0, width: 24 + rule(look).width, height: 40 },
      { x: size.width - 62, y: 0, width: 62, height: 118 }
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
              fontSize: 12,
              fontWeight: '600',
              letterSpacing: 2
            },
            1
          )
        )
      }
    }
    // A chat's own sign says it already.
    const named = new Set(this._bubbles.map(({ called }) => called))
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
      // By how big it is, never by what else is on screen: a name looks the same
      // wherever it's moved to.
      const letters = town.population >= HUGE ? BIG : town.population >= LARGE ? MIDDLE : LITTLE
      const color = letters === LITTLE ? colors.soft : colors.text
      const write = (x: number, y: number, next: Rect | null = null) =>
        name(x, y, town.name, color, letters, false, SPREAD, next)
      if (!seen(at) || !beside(at, town.name.length * letters.letter + 4, marked, write)) continue
      named.add(town.name)
      this._named.add(town.cell)
      // Its dot would be drawn over the mark on it.
      if (marked.some((m) => overlaps(m, around(at, 1.5)))) continue
      this._ground.appendChild(disc(at, 1.5, { backgroundColor: colors.soft }))
    }
    // Villages and quarters, from close enough.
    for (const { name: called, rank, ...point } of this._smaller) {
      if (named.has(called) || (look.scale < HAMLETS && rank >= HAMLET)) continue
      const at = toScreen(look, size, point)
      if (!seen(at) || !name(at.x, at.y - 8, called, colors.soft, LITTLE, false, SPREAD)) continue
      named.add(called)
    }
    if (look.scale >= STREETS) this._nameStreets(look, taken)
  }

  // Along each street, where a straight enough part of it is long enough.
  _nameStreets(look: Look, taken: Rect[]): void {
    const { width: right, height } = this._size
    const best = new Map<string, Run>()
    for (const { name, points } of streetNames(this._streets)) {
      const on = points.map((point) => toScreen(look, this._size, point))
      const run = straightest(on)
      if (run.x < -right / 2 || run.x > right * 1.5) continue
      if (run.y < -height / 2 || run.y > height * 1.5) continue
      if (run.long > (best.get(name)?.long ?? 0)) best.set(name, run)
    }
    let left = LABELS
    for (const [name, { x, y, long, angle }] of [...best].sort((a, b) => b[1].long - a[1].long)) {
      const width = name.length * SMALLER + 4
      if (long < width * 0.9) continue
      const across = Math.abs(Math.cos(angle)) * width + 10
      const down = Math.abs(Math.sin(angle)) * width + 12
      const rect = { x: x - across / 2, y: y - down / 2, width: across, height: down }
      if (taken.some((t) => overlaps(t, rect))) continue
      if (left-- === 0) return
      taken.push(rect)
      this._ground.appendChild(
        text(
          name,
          {
            ...centred({ x: x - width / 2, y: y - 8, width, height: 16 }),
            color: colors.soft,
            fontSize: 12,
            transform: [{ rotate: ((angle * 180) / Math.PI).toFixed(1) + 'deg' }]
          },
          1
        )
      )
    }
  }

  // What it's called, or null when only its code is known.
  _townOf(cell: string): string | null {
    const { messenger, setup } = this.ui
    if (!setup.places.includes(cell) && cell.length >= CITY) {
      // A town in it that's known, else the village there, or by it.
      const town = messenger.towns?.name(cell) ?? null
      if (town !== null && !town.startsWith('near ')) return town
      const near = this._within(cell)
      if (near !== null) return near.name
    }
    const name = setup.places.includes(cell)
      ? messenger.placeName(cell)
      : (messenger.towns?.name(cell) ?? null)
    return name === '#' + cell ? null : name
  }

  // The village an area is in, or has in it; a quarter only for one that small.
  _within(cell: string): Somewhere | null {
    const from = center(cell)
    let best: Somewhere | null = null
    let least = INSIDE
    for (const place of this._smaller) {
      if (cell.length === CITY && place.rank >= HAMLET) continue
      const inside = encode(place.lat, place.lon, cell.length) === cell
      const away = inside ? 0 : apart(from, place)
      if (away < least) [best, least] = [place, away]
    }
    return best
  }

  // The longest streets in an area, for knowing which it is.
  _streetsIn(cell: string): string[] {
    if (cell.length < CITY + 1) return []
    const long = new Map<string, number>()
    for (const { name, points } of streetNames(this._streets)) {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]]
        const middle = encode((a.lat + b.lat) / 2, (a.lon + b.lon) / 2, cell.length)
        if (middle === cell) long.set(name, (long.get(name) ?? 0) + apart(a, b))
      }
    }
    return [...long]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([name]) => name)
  }

  // Faint lines between the areas there are at this zoom, so it's plain how big
  // one is before it's tapped.
  _drawEdges(look: Look): void {
    const length = gridAt(look)
    if (length === null || this.choosing !== null) return
    const { width, height } = this._size
    const { x, y } = edgesIn(look, this._size, length)
    const line = { position: 'absolute', backgroundColor: faint(colors.text, EDGES) }
    for (const left of x) {
      const top = -height / 2
      this._ground.appendChild(
        view({ ...line, left: left - 0.5, top, width: 1, height: height * 2 })
      )
    }
    for (const top of y) {
      const left = -width / 2
      this._ground.appendChild(view({ ...line, left, top: top - 0.5, width: width * 2, height: 1 }))
    }
  }

  // An area's edges: the one picked, lit while it is, or one with people in it.
  _square(cell: string, look: Look, lit = true): any {
    const cut = cellRect(look, this._size, cell)
    // On the lines, where it's one of those marked off.
    const rect = cell.length === gridAt(look) ? cut : least(cut)
    // Its sides no further off than a drag can bring in: close up a big one
    // is millions of pixels wide.
    const { width, height } = this._size
    const left = Math.max(rect.x, -2 * width)
    const top = Math.max(rect.y, -2 * height)
    return view({
      position: 'absolute',
      left,
      top,
      width: Math.min(rect.x + rect.width, 3 * width) - left,
      height: Math.min(rect.y + rect.height, 3 * height) - top,
      borderWidth: lit ? 1.5 : 1,
      borderColor: lit ? colors.text : colors.text + '55',
      backgroundColor: faint(colors.text, lit ? 0.07 : 0.05)
    })
  }

  // A public chat, in a bubble that points at the middle of its area: its name,
  // for one you're in or picked, else how many are there. The chat's sign is on
  // each, so none is taken for a town's name.
  _bubble({ cell, town, followed, here, lively: talks }: Area, look: Look, taken: Rect[]): void {
    const { width: right, height } = this._size
    const { x, y } = toScreen(look, this._size, center(cell))
    if (x < -right / 2 || x > right * 1.5 || y < -height / 2 || y > height * 1.5) return
    const lit = this.picked?.kind === 'place' && this.picked.cell === cell
    const called = followed || lit ? [town ?? '#' + cell] : []
    const words = [...called, ...(here > 0 ? [String(here)] : [])].join('  ')
    const width = Math.min(words.length * LETTER + 40, right - 24)
    const rect = { x: x - width / 2, y: y - BUBBLE - POINT, width, height: BUBBLE }
    if (!followed && !lit && taken.some((t) => overlaps(t, rect))) return
    taken.push(rect)
    this._bubbles.push({ cell, called: called.join(''), rect: { ...rect, height: BUBBLE + POINT } })
    const box = { borderWidth: 1, borderColor: lit ? colors.text : colors.edge }
    const backgroundColor = lit ? colors.text : colors.field
    this._ground.appendChild(
      view({
        position: 'absolute',
        left: x - POINT,
        top: y - POINT * 2 - 2,
        width: POINT * 2,
        height: POINT * 2,
        transform: [{ rotate: '45deg' }],
        ...box,
        backgroundColor
      })
    )
    this._ground.appendChild(
      view(
        {
          position: 'absolute',
          left: rect.x,
          top: rect.y,
          width,
          height: BUBBLE,
          flexDirection: 'row',
          gap: 5,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: BUBBLE / 2,
          ...box,
          backgroundColor
        },
        [
          drawn('messages', 15, lit ? colors.ground : colors.text, backgroundColor),
          text(
            words,
            {
              color: lit ? colors.ground : colors.text,
              fontSize: 14,
              flexShrink: 1,
              fontWeight: followed || talks ? '600' : 'normal'
            },
            1
          )
        ]
      )
    )
  }

  // One someone sent: a ring round it, or as wide as it's rough.
  _sent(at: { x: number; y: number }, reach: number): void {
    if (reach > 15) {
      this._ground.appendChild(disc(at, reach, { backgroundColor: faint(colors.accent, 0.14) }))
    }
    this._ground.appendChild(disc(at, 15, { borderWidth: 2, borderColor: colors.accent }))
    this._ground.appendChild(disc(at, 5, { backgroundColor: colors.accent }))
  }

  // A friend by their card; anyone else's radio is a dot, empty when it wasn't
  // heard lately.
  _mark(mark: Mark, look: Look): void {
    const reach = (mark.spot.about / 111_320) * look.scale
    const contact = this._contact(mark.id)
    const friend = contact?.saved === true
    const halo = Math.max(reach, friend ? 32 : 0)
    if (halo > 10) {
      this._ground.appendChild(disc(mark, halo, { backgroundColor: faint(colors.text, 0.08) }))
    }
    const chosen = this._isPicked(mark.id)
    if (friend) {
      const [width, height] = [CARD + 3, cardHeight(CARD) + 3]
      const edge = chosen ? 3 : 1.5
      this._ground.appendChild(
        view(
          {
            position: 'absolute',
            left: mark.x - width / 2 - (edge - 1.5),
            top: mark.y - height / 2 - (edge - 1.5),
            borderWidth: edge,
            borderRadius: Math.round(CARD * 0.3) + 2,
            borderColor: chosen ? colors.text : colors.field
          },
          [this.ui.face(contact, CARD)]
        )
      )
      return
    }
    if (chosen) {
      this._ground.appendChild(disc(mark, 13, { borderWidth: 2, borderColor: colors.text }))
    }
    this._ground.appendChild(
      disc(mark, 6, {
        borderWidth: 2,
        borderColor: colors.soft,
        backgroundColor: this._lately(mark.id) ? colors.soft : colors.ground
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
    // Its sign tells radios from people talking.
    const side = crowd.of.length > 9 ? 46 : 38
    const ground = lately ? color : colors.ground
    return view(
      {
        position: 'absolute',
        left: crowd.x - side / 2,
        top: crowd.y - 14,
        width: side,
        height: 28,
        flexDirection: 'row',
        gap: 2,
        borderWidth: picked ? 3 : 1.5,
        borderColor: picked ? colors.text : color,
        backgroundColor: ground,
        alignItems: 'center',
        justifyContent: 'center'
      },
      [
        drawn('radio', 14, lately ? colors.ground : colors.soft, ground),
        text(
          String(crowd.of.length),
          { color: lately ? colors.ground : colors.soft, fontSize: 15, fontWeight: '600' },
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
    if (picked?.kind === 'credit') return this._aboutMap()
    if (picked?.kind === 'people' && !this.ui.setup.mapPeople) return this._askPeople()
    return this._aboutArea(look)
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
              { color: this._lately(id) ? colors.text : colors.soft, fontSize: 15, flex: 1 },
              1
            ),
            text('›', { color: colors.muted, fontSize: 16 })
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
        fontSize: 16,
        fontWeight: '600'
      }),
      list
    ])
  }

  _aboutRadio(id: string, spot: Spot): any {
    const open = (page: 'thread' | 'contact') => {
      const contact = this._contact(id) ?? this._add(id)
      if (page === 'contact') this.ui.showInfo(contact)
      else this.ui.goTo(contact)
    }
    return panel([
      this._friend(id, spot, true),
      list([
        splits([
          ['message', () => open('thread')],
          ['info', () => open('contact')]
        ])
      ])
    ])
  }

  // Someone on the map, as in a list: how far, which way and how long ago.
  _friend(id: string, spot: Spot, alone = false): any {
    const contact = this._contact(id)
    const face = contact === null ? avatar(id, FACE) : this.ui.face(contact, FACE)
    const end = alone ? this._closes() : chevron(colors.muted)
    const row = listed(face, this._nameOf(id), this._whereabouts(id, spot), { end })
    if (alone) return list([row])
    return press(row, () => {
      this.picked = { kind: 'radio', id }
      this._lookAt(spot)
      this.render()
    })
  }

  // `7 km north-east, 3m ago`; only roughly where they share it so.
  _whereabouts(id: string, spot: Spot): string {
    const { me } = this
    // As old as what it says of where: heard since, it may have moved.
    const since = spot.at === 0 ? this.ui.messenger.heard.since(id) : Date.now() - spot.at
    const away = me === null ? '' : far(apart(me, spot)) + ' ' + bearing(me, spot)
    const rough = spot.about > 0 ? 'within ' + far(spot.about) : ''
    return style.say([away, rough, ago(since)].filter((words) => words !== '').join(', '))
  }

  _closes(): any {
    return icon('clear', () => {
      this.picked = null
      this.render()
    })
  }

  _add(id: string): Contact {
    return addPerson(this.ui, {
      name: this._called(id),
      nodes: [{ id, heard: 0 }],
      nicks: []
    })
  }

  // Counting is asked for first: it asks servers of all kinds which areas you
  // look at. The streets come from one, said in settings and by its name on the
  // map, with a switch.
  _askPeople(): any {
    return panel([
      text(style.say("see who's here"), { color: colors.text, fontSize: 17, fontWeight: '600' }),
      text('How many people are in each public chat, and when someone last wrote.', {
        color: colors.text,
        fontSize: 15
      }),
      text('The servers Bitchat uses will see your internet address and the areas you look at.', {
        color: colors.soft,
        fontSize: 14,
        lineHeight: 20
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

  // Whose map it is, and who sees where you look.
  _aboutMap(): any {
    const { ui } = this
    const { streets } = ui.setup
    return panel([
      list([
        listed(spotted(), 'OpenStreetMap', style.say('made by people everywhere'), {
          end: this._closes()
        })
      ]),
      pathRow(
        'streets',
        "openfreemap.org's server sees your internet address and the area",
        streets ? 'on' : 'off',
        colors.accent,
        () => ui.actions.setStreets(!streets)
      )
    ])
  }

  _aboutPlace(cell: string): any {
    const { messenger, setup, actions } = this.ui
    const followed = setup.places.includes(cell)
    const town = this._townOf(cell)
    const busy = messenger.busy(cell)
    const said = busy === null ? '' : busyLine(busy, messenger.now())
    const round = this._streetsIn(cell).join(', ')
    // Its own chat, or the channel it's linked into.
    const chat = () =>
      messenger.contacts.get('geo:' + cell) ??
      messenger.contacts.all().find((c) => c.places.includes(cell)) ??
      null
    const open = () => {
      const contact = chat()
      if (contact !== null) this.ui.goTo(contact)
    }
    const join = () => {
      // By the name it has here, where that's more than the app knows by itself.
      actions.followPlace(
        cell,
        town === messenger.towns?.name(cell) ? undefined : (town ?? undefined)
      )
      // Linked, the phone does it, and it shows once it has.
      if (chat() === null) this.ui.schedule()
      else open()
    }
    return panel([
      list([
        listed(
          avatar(roomSeed('geo:' + cell), FACE),
          town ?? '#' + cell,
          said !== ''
            ? style.say(said)
            : round !== ''
              ? round
              : style.say('public chat, ' + far(widthOf(cell)) + ' wide'),
          {
            beside: town === null ? [] : [text('#' + cell, { color: colors.muted, fontSize: 14 })],
            end: this._closes()
          }
        ),
        followed ? action('open chat', open) : action('join', join)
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

  // Nothing picked: your friends on it, and where people are talking. With
  // nowhere to start from, that's asked for.
  _aboutArea(look: Look): any {
    const { ui } = this
    if (look.scale < AREA) {
      return panel([
        text(style.say('where are you?'), { color: colors.text, fontSize: 17, fontWeight: '600' }),
        list([action('find your town', () => this._field.focus())])
      ])
    }
    const { me } = this
    const from = me ?? this._aimed(look)
    const friends = this._radios()
      .filter(([id]) => this._known(id))
      .sort((a, b) => apart(from, a[1]) - apart(from, b[1]))
      .slice(0, FRIENDS)
    const counts = ui.watching !== null && ui.linking.role !== 'linked'
    const on = ui.setup.mapPeople
    const name = this._area(look)
    return panel([
      ...(friends.length > 0
        ? [list(friends.map(([id, spot]) => this._friend(id, spot)))]
        : [
            ...(name === null
              ? []
              : [text(name, { color: colors.text, fontSize: 17, fontWeight: '600' }, 1)]),
            text(style.say('tap anywhere for its public chat'), {
              color: colors.soft,
              fontSize: 15
            })
          ]),
      ...(counts
        ? [
            link(on ? 'hide where people are talking' : 'see where people are talking', () => {
              if (on) return ui.actions.setMapPeople(false)
              this.picked = { kind: 'people' }
              this.render()
            })
          ]
        : [])
    ])
  }

  // Friends and towns by the name typed.
  _finds(): { name: string; about: string; face: any; go: () => void }[] {
    const { messenger } = this.ui
    const typed = this._field.value.trim()
    if (typed.length < 2) return []
    const lower = typed.toLowerCase()
    const friends = this._radios()
      .filter(([id]) => !RAW.test(this._nameOf(id)))
      .filter(([id]) => this._nameOf(id).toLowerCase().includes(lower))
      .slice(0, FOUND)
      .map(([id, spot]) => {
        const contact = this._contact(id)
        return {
          name: this._nameOf(id),
          about: this._whereabouts(id, spot),
          face: contact === null ? avatar(id, FACE) : this.ui.face(contact, FACE),
          go: () => this._went(() => this.showRadio(id))
        }
      })
    const towns = (messenger.towns?.find(typed) ?? []).slice(0, FOUND).map((town) => ({
      name: town.name,
      about: town.where.replace(' region,', ','),
      face: spotted(),
      go: () => this._went(() => this.showTown(town.cell, town.spot))
    }))
    const found = new Set(towns.map(({ name }) => name))
    const villages = this._smaller
      .filter(({ name }) => !found.has(name) && name.toLowerCase().startsWith(lower))
      .slice(0, 2)
      .map(({ name, lat, lon }) => ({
        name,
        about: '',
        face: spotted(),
        go: () => this._went(() => this.showTown(encode(lat, lon, CITY), encode(lat, lon, 7)))
      }))
    return [...friends, ...villages, ...towns].slice(0, FOUND)
  }

  _went(show: () => void): void {
    show()
    this._type('')
    this._field.blur()
    this.render()
  }

  _type(words: string): void {
    this._field.value = words
    this._drawFound()
  }

  _drawFound(): void {
    clear(this._found)
    const finds = this._finds()
    const none = finds.length === 0 && this._field.value.trim().length > 2
    this._found.style = { ...this._found.style, backgroundColor: colors.ground }
    for (const { name, about, face, go } of finds) {
      this._found.appendChild(press(listed(face, name, about), go))
    }
    if (!none) return
    this._found.appendChild(
      text(style.say('no town or friend by that name'), {
        color: colors.muted,
        fontSize: 15,
        padding: 18
      })
    )
  }
}

// In a face's place, for somewhere.
function spotted(): any {
  return view({ width: FACE, height: 44, alignItems: 'center', justifyContent: 'center' }, [
    drawn('map', 22)
  ])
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

// A colour let through by itself, never by `opacity`: Android draws a view that
// has one to a picture of its own first, as big as the view and kept by the
// graphics driver. An area close up is many screens wide, and there are dozens
// of lines, all made again each time the map moves.
function faint(color: string, much: number): string {
  return (
    color +
    Math.round(much * 255)
      .toString(16)
      .padStart(2, '0')
  )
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

// The longest part of a line that hardly turns, sloped to be read from the
// left.
function straightest(on: { x: number; y: number }[]): Run {
  let best: Run = { x: 0, y: 0, long: 0, angle: 0 }
  let from = 0
  let heading = 0
  for (let i = 1; i < on.length; i++) {
    const way = Math.atan2(on[i].y - on[i - 1].y, on[i].x - on[i - 1].x)
    const turned = Math.abs(Math.atan2(Math.sin(way - heading), Math.cos(way - heading)))
    if (i - from === 1 || turned > STRAIGHT) {
      from = i - 1
      heading = way
    }
    const [a, b] = [on[from], on[i]]
    const long = Math.hypot(b.x - a.x, b.y - a.y)
    if (long <= best.long) continue
    const angle = Math.atan((b.y - a.y) / (b.x - a.x))
    best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, long, angle }
  }
  return best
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

// A town's name, `width` wide, under its dot, or, where a radio or you are on
// it, under, over or beside that mark; whether there was room.
function beside(
  at: { x: number; y: number },
  width: number,
  marked: Rect[],
  write: (x: number, y: number, next?: Rect | null) => boolean
): boolean {
  if (write(at.x, at.y + 3)) return true
  const own = { x: at.x - width / 2, y: at.y - 2, width, height: 21 }
  const on = marked.find((m) => overlaps(m, own))
  if (on === undefined) return false
  const off = (on.width + width) / 2 + 6
  const middle = on.y + on.height / 2 - 8
  const x = on.x + on.width / 2
  return (
    write(at.x, on.y + on.height + 2, on) ||
    write(at.x, on.y - 18, on) ||
    write(x + off, middle, on) ||
    write(x - off, middle, on)
  )
}

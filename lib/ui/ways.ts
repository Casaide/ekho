import native from 'bare-native'
import { center } from 'anypath/geohash'
import type Ui from './index.ts'
import type GroundFile from '../ground-file.ts'
import theme from '../theme.ts'
import { mix } from '../cards/colour.ts'
import { PAPERS } from '../cards/traits.ts'
import { lived } from '../map.ts'
import { avatar, cardHeight, colors, fitOnApple, press, text, view } from './kit.ts'
import style from './style.ts'

const { Image } = native

const EDGE = 2.5
const CARD = 54
const MAP = 132
// Two degrees across: where you are and the towns round it.
const CLOSE = 2

// A small card as if held, with a paper edge round it, leaning by `degrees`.
export function held(ui: Ui, seed: string, width: number, degrees: number, own: object = {}): any {
  const picture = seed === ui.ownSeed() ? (ui.profiling?.mine() ?? null) : null
  return view(
    {
      padding: EDGE,
      borderRadius: Math.round(width * 0.3) + EDGE,
      backgroundColor: theme.current.night ? '#C9D2E3' : '#FFFFFF',
      transform: [{ rotate: degrees + 'deg' }],
      ...own
    },
    [avatar(seed, width, { picture })]
  )
}

// The ways to someone new: whoever is round you on the map, someone beside
// you, someone far away, and a group of your own.
export default function ways(ui: Ui, across: number, map = true): any {
  const { night } = theme.current
  const tone = (at: number) =>
    night ? mix(PAPERS[at][0], colors.ground, 0.3) : mix(PAPERS[at][0], '#FFFFFF', 0.62)
  const words = (name: string, about: string) =>
    view({ gap: 2 }, [
      text(style.say(name), { color: colors.text, fontSize: 17, fontWeight: '600' }),
      text(style.say(about), { color: colors.text, fontSize: 14, lineHeight: 18, opacity: 0.85 })
    ])
  const box = (at: number, own: object, children: any[], go: () => void) =>
    press(
      view(
        {
          borderRadius: 22,
          padding: 14,
          backgroundColor: tone(at),
          overflow: 'hidden',
          cursor: 'pointer',
          ...own
        },
        children
      ),
      go
    )
  const tall = { flex: 1, gap: 14, justifyContent: 'space-between' }
  const cards = (children: any[]) =>
    view(
      {
        height: cardHeight(CARD) + 12,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 4
      },
      children
    )
  const own = ui.ownSeed()

  const two = []
  if (ui.nearby !== null) {
    two.push(
      box(
        11,
        tall,
        [
          cards([
            held(ui, own, CARD, -7),
            held(ui, 'name:heron', CARD, 6, { marginLeft: -10, marginTop: 6 })
          ]),
          words('someone beside you', 'swap cards, phone to phone')
        ],
        () => ui.lookNearby()
      )
    )
  }
  if (ui.swapKey() !== null) {
    const dots = [0.35, 0.6, 0.35].map((opacity) =>
      view({ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.text, opacity })
    )
    two.push(
      box(
        14,
        tall,
        [
          cards([
            held(ui, own, CARD - 12, -5),
            view({ flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }, dots),
            held(ui, 'name:sail', CARD - 12, 5)
          ]),
          words('someone far away', 'you each add the other')
        ],
        () => ui.openSwap('')
      )
    )
  }
  const rows = []
  if (map) rows.push(around(ui, across))
  if (two.length > 0) rows.push(view({ flexDirection: 'row', gap: 10 }, two))
  if (ui.messenger.radio !== null && ui.messenger.relay === null) {
    const fan = ['name:heron', own, 'name:sail'].map((seed, i) =>
      held(ui, seed, 34, (i - 1) * 9, { marginLeft: i === 0 ? 0 : -14 })
    )
    rows.push(
      box(
        12,
        { flexDirection: 'row', alignItems: 'center', gap: 16 },
        [
          view({ flexDirection: 'row' }, fan),
          view({ flex: 1 }, [words('new private group', 'over the radio, for people you pick')])
        ],
        () => ui.openChannels(null)
      )
    )
  }
  return view({ gap: 10, paddingTop: 12, paddingBottom: 6 }, rows)
}

const maps = new WeakMap<Ui, { of: string; drawn: ReturnType<GroundFile['draw']> }>()

// A piece of the map round where you are, or of the world where that isn't
// known: it's never looked up, only what your radio or you have said.
function around(ui: Ui, across: number): any {
  const { messenger, where, setup } = ui
  const id = ui.presence.self.node ?? where.own
  const spot = id === null ? undefined : where.spots.get(id)
  const cell = ui.town ?? setup.places.find((place) => place.length >= 4) ?? null
  const at = spot ?? (cell === null ? { lat: 47, lon: 12 } : center(cell))
  const known = spot !== undefined || cell !== null
  const size = { width: across, height: MAP }
  const look = { lat: at.lat, lon: at.lon, scale: across / (known ? CLOSE : 44) }
  const { towns } = messenger
  // Find is drawn again with each letter typed; the map in it only once.
  const of = [look.lat, look.lon, across, colors.ground, towns !== null].join()
  let kept = maps.get(ui)
  if (kept === undefined || kept.of !== of) {
    const lit = known && towns !== null ? lived(look, size, towns) : []
    const inks = { ...colors, town: colors.accent }
    kept = { of, drawn: ui.ground?.draw(look, size, inks, lit, 'find') ?? null }
    // One that couldn't be is tried again.
    if (kept.drawn !== null) maps.set(ui, kept)
  }
  const { drawn } = kept
  const land = new Image()
  if (drawn !== null) {
    land.style = {
      position: 'absolute',
      left: -size.width / 2,
      top: -size.height / 2,
      width: drawn.width,
      height: drawn.height
    }
    land.source = drawn.source
    fitOnApple(land)
  }
  return press(
    view(
      {
        height: MAP,
        borderRadius: 22,
        overflow: 'hidden',
        backgroundColor: colors.tint,
        borderWidth: 1,
        borderColor: colors.faint,
        cursor: 'pointer'
      },
      [
        land,
        view(
          {
            position: 'absolute',
            left: 10,
            bottom: 10,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 14,
            backgroundColor: colors.ground
          },
          [
            text(style.say('people and public chats on the map'), {
              color: colors.text,
              fontSize: 15,
              fontWeight: '600'
            })
          ]
        )
      ]
    ),
    () => ui.open('map')
  )
}

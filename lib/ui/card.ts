import native from 'bare-native'
import traits from '../cards/traits.ts'
import { BOXES, drawable, layout } from '../cards/draw.ts'
import type { Known } from '../cards/draw.ts'
import { changes } from './icons.ts'
import style from './style.ts'
import { drawings, fitOnApple, text, view } from './kit.ts'

const { Image } = native

export interface CardOptions {
  // Someone's name, as they wrote it.
  name: string
  // What's known about them, a line each: two at most.
  facts?: string[]
  // Shown in place of the landscape.
  picture?: string | null
  // A tap on the picture, or the landscape, changes it.
  change?: (() => void) | null
  // A relay or a machine.
  mast?: boolean
  // Only for people: what's filled in under it.
  known?: Known | null
}

// As wide as one gets, on a desktop.
const WIDEST = 560
// More letters than this fit on none.
const NAMED = 80

// Someone's card, `across` wide where there's room: their name, landscape and a line or two, and
// for a person the boxes that fill in over time.
export default function card(seed: string, across: number, opts: CardOptions): any {
  const { picture = null, change = null, mast = false, known = null } = opts
  const width = Math.min(across, WIDEST)
  const name = [...opts.name.slice(0, 2 * NAMED)].slice(0, NAMED).join('')
  const facts = (opts.facts ?? []).filter((line) => line !== '').slice(0, 2)
  const t = traits(seed, { mast })
  const [paper, ink] = t.paper
  const pictures = drawings()
  const drawn = pictures?.card(seed, name, width, facts.length, mast) ?? null
  const { height, view: seen, room, facts: at } = layout(t, width, facts.length)

  const box = view({ width, height, backgroundColor: paper, overflow: 'hidden' })
  if (drawn !== null) box.appendChild(image(drawn, 0, 0, width, height))
  if (picture !== null) box.appendChild(image(picture, seen.x, seen.y, seen.width, seen.height))
  if (change !== null) {
    const over = view({
      position: 'absolute',
      left: seen.x,
      top: seen.y,
      width: seen.width,
      height: seen.height
    })
    box.appendChild(changes(over, change))
  }
  // In letters ekho has no outlines for, the system's own.
  if (drawn === null || pictures === null || !drawable(pictures.letters, t, name)) {
    box.appendChild(
      view(
        { position: 'absolute', left: room.x, top: room.y, width: room.width, height: room.height },
        [text(name, { color: ink, fontSize: 34, fontWeight: '700' }, 1)]
      )
    )
  }
  box.appendChild(
    view(
      { position: 'absolute', left: at.x, top: at.y, width: at.width, height: at.height + 4 },
      facts.map((line) => text(line, { color: ink, fontSize: 14, lineHeight: 17 }, 1))
    )
  )
  box.card = name
  return known === null ? box : view({}, [box, boxes(seed, width, known, mast)])
}

function boxes(seed: string, width: number, known: Known, mast: boolean): any {
  const t = traits(seed, { mast })
  const [paper, ink] = t.paper
  const box = view({ width, height: BOXES.height, backgroundColor: paper, flexDirection: 'row' })
  const drawn = drawings()?.boxes(t, seed, known, width) ?? null
  if (drawn !== null) box.appendChild(image(drawn, 0, 0, width, BOXES.height))
  for (const name of ['saved', 'private', 'met']) {
    box.appendChild(
      view({ flex: 1, paddingLeft: 13, paddingRight: 2, paddingTop: 7 }, [
        text(style.say(name), { color: ink, fontSize: 14, fontWeight: '600' }, 1)
      ])
    )
  }
  box.known = known
  return box
}

function image(source: string, left: number, top: number, width: number, height: number): any {
  const node = new Image()
  node.style = { position: 'absolute', left, top, width, height, resizeMode: 'cover' }
  fitOnApple(node)
  node.source = source
  return node
}

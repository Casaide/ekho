// What a card is drawn from: a seed (`seedOf`, lib/sigil.ts), and everything
// chosen by it. The same seed gives the same card on every phone and in every
// version, so the numbers, their order and the lists are fixed
// (test/cards.ts pins them): add to an end, never between.

import type { FaceName } from './letters.ts'

// The paper it's printed on, the ink, and a second ink.
export type Paper = [string, string, string]

export const PAPERS: Paper[] = [
  ['#F2C14B', '#1E2A44', '#C8402F'],
  ['#E9E2D2', '#8E2A24', '#D98A2B'],
  ['#BFD3D6', '#1D3440', '#D2542F'],
  ['#E46A4A', '#2A1720', '#F6D9A8'],
  ['#22354F', '#F0E3C4', '#E8894A'],
  ['#E7B7B0', '#5A1F33', '#2F5663'],
  ['#D9DEE3', '#27347A', '#E0A526'],
  ['#7A2D3A', '#F3DDC0', '#E9A05B'],
  ['#C9B78F', '#33291F', '#A8402C'],
  ['#3D3A52', '#EBC9BE', '#E2B24A'],
  ['#F0A34A', '#3A1E16', '#FBEBD0'],
  ['#8FB2C9', '#22203C', '#F5EBDD'],
  ['#D8D2A0', '#2B3A55', '#B8483A'],
  ['#2C4A52', '#F2D9A6', '#E0745A'],
  ['#C98A9B', '#2A1B33', '#F7E6CF'],
  ['#F4EFE6', '#1F2A3C', '#3E7C93']
]

export interface Face {
  name: FaceName
  // In capitals.
  capitals: boolean
}

const FACES: Face[] = [
  { name: 'sofia', capitals: true },
  { name: 'bitter', capitals: false },
  { name: 'playfair', capitals: false },
  { name: 'oswald', capitals: true },
  { name: 'alegreya', capitals: false },
  { name: 'ptserif', capitals: false }
]

export type Sky = 'sun' | 'moon' | 'streaks' | 'stars' | 'birds' | 'low sun'
const SKIES: Sky[] = ['sun', 'moon', 'streaks', 'stars', 'birds', 'low sun', 'low sun', 'sun']

export type Thing = 'mast' | 'firs' | 'peak' | 'reeds' | 'boat' | 'palm' | 'tree' | 'heron'
const THINGS: Thing[] = ['firs', 'boat', 'tree', 'peak', 'reeds', 'palm', 'heron', 'firs']

// What may stand on it, and how the land behind lies, where that's known; null
// for the seed's own.
export interface Lie {
  things: Thing[]
  land: number | null
}

let lies: (seed: string) => Lie | null = () => null

// Where rooms are, set by the app (lib/cards/lands.ts).
export function setLies(fn: (seed: string) => Lie | null): void {
  lies = fn
}

export interface Traits {
  paper: Paper
  face: Face
  // Which of the four ways it's laid out.
  layout: number
  sky: Sky
  land: number
  thing: Thing
  // How far across the thing and what's in the sky stand.
  thingX: number
  skyX: number
  // Twelve numbers from 0 to 1, for the lie of the land.
  lie: number[]
  hatch: number
}

// `mast`: a machine, which always has one. Nobody has a house: it would say
// where they live. `paper`: the colours chosen for it, else the seed's.
export default function traits(
  seed: string,
  opts: { mast?: boolean; paper?: number | null } = {}
): Traits {
  const next = numbers(seed)
  const pick = (n: number) => Math.floor(next() * n)
  const paper = pick(16)
  const face = FACES[pick(6)]
  const layout = pick(4)
  const sky = SKIES[pick(8)]
  const own = { land: pick(5), thing: pick(8) }
  const lie = lies(seed)
  const thing = lie === null ? THINGS[own.thing] : lie.things[own.thing % lie.things.length]
  // Never water behind what isn't by any.
  const land = lie === null ? own.land : (lie.land ?? own.land % 4)
  return {
    paper: PAPERS[opts.paper ?? paper] ?? PAPERS[paper],
    face,
    layout,
    sky,
    land,
    thing: opts.mast === true ? 'mast' : thing,
    thingX: 0.2 + next() * 0.6,
    skyX: 0.15 + next() * 0.7,
    lie: Array.from({ length: 12 }, next),
    hatch: [20, -25, 65, 0][pick(4)]
  }
}

// Numbers from 0 to 1 that follow from the seed alone.
function numbers(seed: string): () => number {
  let h = 2166136261
  for (const letter of seed) {
    h ^= letter.codePointAt(0)!
    h = Math.imul(h, 16777619)
  }
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

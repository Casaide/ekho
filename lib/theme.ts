// How ekho looks: almost white by day, midnight blue by night, with a breath of
// the colours on your own card (lib/cards/). The colour in ekho is on the cards,
// so nothing else has any: what's yours, live or asks for a tap is in ink.
//
// `colors` is one object for the whole app, changed in place by `apply`.
// Screens read it when they build, so a change shows once they're built again
// (Ui.setTheme does that).

import { PAPERS } from './cards/traits.ts'
import type { Paper } from './cards/traits.ts'
import { ends, ground, mix } from './cards/colour.ts'

export { mix }

export interface Colors {
  ground: string
  // Over what's under it, a menu or the map's words.
  panel: string
  // A box on a page, and what stands out a little: a breath of ink, over
  // whoever's colours the page is in.
  tint: string
  // Behind what you wrote: a breath of your own card's colour.
  mine: string
  well: string
  line: string
  // Row dividers, a shade fainter than section lines.
  faint: string
  edge: string
  // In a field to write in: brighter than the page by day, darker by night.
  field: string
  text: string
  soft: string
  muted: string
  // What an empty text field says: dimmer than anything written.
  hint: string
  accent: string
  // A colour for what's switched on: your card's own.
  on: string
  // Someone you saved, in every room alike: the sun in the logo.
  known: string
  // A main button, and the words on it.
  solid: string
  onSolid: string
  // The ways a message goes. Words and icons tell them apart, not colours.
  lora: string
  irc: string
  nostr: string
  ntfy: string
  geo: string
  ble: string
  failed: string
  // Behind a line saying a conversation is no longer private.
  warn: string
  // The map: water, land, roads, borders and coastlines.
  water: string
  land: string
  road: string
  street: string
  wood: string
  house: string
  border: string
  coast: string
}

export interface Theme {
  // As saved.
  name: string
  // As shown.
  label: string
}

// In the order they're offered; the first is the default.
export const themes: Theme[] = [
  { name: 'auto', label: 'as the phone' },
  { name: 'day', label: 'day' },
  { name: 'night', label: 'night' }
]

// Names in a room by day and by night: told apart at a glance, none of them the
// colour of someone you saved or of what failed.
const NAMES = [
  ['#90355E', '#F39DBE'],
  ['#7C3E85', '#DCA3E5'],
  ['#5E499D', '#BCAEFC'],
  ['#3057A3', '#96BBFE'],
  ['#036387', '#6AC7F5'],
  ['#016869', '#53D1D0'],
  ['#036D3D', '#7ED09C']
]

// Someone's own, the same in every room.
export function nameColor(seed: string): string {
  let sum = 0
  for (const letter of seed) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0
  return NAMES[sum % NAMES.length][current.night ? 1 : 0]
}

const INK = '#2B2927'
const CHALK = '#D5DDEC'

// Behind a main button, and its words, in a card's colours: its dark one, by
// night a little lighter than the page and never a bright slab.
export function solid(paper: Paper, night: boolean): [string, string] {
  const [pale, deep] = ends(paper)
  return night ? [mix(deep, '#7F9BD0', 0.74), mix(pale, '#EDF1F9', 0.3)] : [deep, pale]
}

function shades(paper: Paper, night: boolean): Colors {
  const under = ground(paper, night, true)
  const ink = night ? CHALK : INK
  const at = (much: number) => mix(ink, under, much)
  const [pale, deep] = ends(paper)
  const soft = at(0.82)
  const [box, words] = solid(paper, night)
  return {
    ground: under,
    panel: at(0.06),
    tint: ink + '0F',
    mine: mix(night ? '#5B78B8' : deep, under, night ? 0.3 : 0.13),
    well: ink + '17',
    line: ink + '33',
    faint: ink + '24',
    edge: ink + '66',
    field: night ? '#060B18' : '#FFFFFF',
    text: ink,
    soft,
    muted: at(0.71),
    hint: at(0.64),
    accent: ink,
    on: night ? pale : deep,
    known: night ? '#F2C063' : '#8A5600',
    solid: box,
    onSolid: words,
    lora: soft,
    irc: soft,
    nostr: soft,
    ntfy: soft,
    geo: soft,
    ble: soft,
    failed: night ? '#F09A8E' : '#A8322A',
    warn: at(0.06),
    water: night ? mix('#3C6FA8', under, 0.42) : mix('#8FBAC4', under, 0.5),
    land: under,
    road: at(night ? 0.42 : 0.34),
    street: at(night ? 0.34 : 0.32),
    wood: night ? mix('#3E7A5C', under, 0.2) : mix('#9DB98C', under, 0.3),
    house: at(night ? 0.18 : 0.15),
    border: at(0.4),
    coast: at(0.3)
  }
}

const colors: Colors = shades(PAPERS[5], false)
// What's on now, and whether it's the dark one.
const current = {
  theme: themes[0],
  night: false,
  paper: PAPERS[5],
  // The ground of the page on screen, where it's another's colours.
  page: null as string | null
}

// Whether the phone is dark, asked while the theme follows it. Set by the app,
// where there's something to ask.
let dark: () => boolean = () => false

export function followSystem(fn: () => boolean): void {
  dark = fn
}

// Whether the phone went the other way since it was put on.
export function turned(): boolean {
  return dark() !== current.night
}

// By name; the default for a name there isn't (a colour from before, say).
export function find(name: string | null | undefined): Theme {
  return themes.find((theme) => theme.name === name) ?? themes[0]
}

// The whole app by day or by night, on the paper of your own card.
export function apply(name: string | null | undefined, paper: Paper = current.paper): void {
  current.theme = find(name)
  current.night = current.theme.name === 'auto' ? dark() : current.theme.name === 'night'
  current.paper = paper
  // Whose page it was had its ground of the day before.
  current.page = null
  Object.assign(colors, shades(paper, current.night))
}

export default { colors, current }

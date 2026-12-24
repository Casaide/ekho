// How ekho looks: a look, and a colour it's in. The look is how things are
// drawn (`lib/ui/looks/`), each colour the same set of names in every look, so
// a screen never knows which one is on: one accent for our own messages and
// what's live, a colour per path, red for failures.
//
// `colors` is one object for the whole app, changed in place by `apply`.
// Screens read it when they build, so a change shows once they're built again
// (Ui.setTheme and Ui.setLook do that).

export type LookName = 'signal' | 'calm'

export interface Colors {
  ground: string
  panel: string
  line: string
  // Row dividers, a shade fainter than section lines.
  faint: string
  edge: string
  // Behind someone's signal.
  well: string
  text: string
  soft: string
  muted: string
  // What an empty text field says: dimmer than anything written.
  hint: string
  accent: string
  // Path tags: LoRa softer than the accent, so state colours stand out.
  lora: string
  irc: string
  // Nostr: private, over the internet.
  nostr: string
  // ntfy topics: notifications from your own services.
  ntfy: string
  // Bitchat location channels: public chat in a place.
  geo: string
  // Bluetooth: phones close by.
  ble: string
  failed: string
  // Behind a line saying a conversation is no longer private.
  warn: string
  // The map: land (the sea is the ground), borders and coastlines.
  land: string
  border: string
  coast: string
  // Behind a message: ours, and anyone else's.
  mine: string
  theirs: string
}

// A colour, in each look.
export interface Theme {
  // As saved.
  name: string
  // As shown.
  label: string
  looks: Record<LookName, Colors>
}

export interface Look {
  name: LookName
  // What it looks like, in a few words.
  about: string
  // Whether lit things (the scrollbar) glow in their colour.
  glow: boolean
  font: string | undefined
}

const MONOSPACE: Record<string, string> = {
  darwin: 'Menlo',
  ios: 'Menlo',
  android: 'monospace',
  linux: 'monospace',
  win32: 'Consolas'
}

// The one ekho began with.
const signal: Look = {
  name: 'signal',
  about: 'like a terminal',
  glow: true,
  font: MONOSPACE[Bare.platform] ?? 'monospace'
}

// In the order they're offered: the first is what a new ekho starts in
// (`starting`). Calm is in the system's own font.
export const looks: Look[] = [
  { name: 'calm', about: 'soft and simple', glow: false, font: undefined },
  signal
]

// Signal in green, the first look, from the mockups: a dark terminal, phosphor
// green for LoRa and our own messages, amber for IRC, violet for Nostr.
const green: Colors = {
  ground: '#0A0D0C',
  panel: '#101714',
  line: '#1D3328',
  faint: '#152019',
  edge: '#2C5A43',
  well: '#13281D',
  text: '#D8E2DD',
  soft: '#A9B5B0',
  muted: '#7C8A84',
  hint: '#66736E',
  accent: '#5CF29B',
  lora: '#8FD9AE',
  irc: '#E8B04B',
  nostr: '#B79CFF',
  ntfy: '#7FC8F8',
  geo: '#F5A97F',
  ble: '#E58BD0',
  failed: '#F07178',
  warn: '#241A0A',
  land: '#14231C',
  border: '#315643',
  coast: '#3F7F5F',
  mine: '#0A0D0C',
  theirs: '#0A0D0C'
}

// Black with electric blue light: thin luminous borders and a
// glowing accent, like lines lit in the dark. ntfy moves to teal, as its
// light blue would read as LoRa here; the other paths keep their colours.
const blue: Colors = {
  ground: '#060708',
  panel: '#0C0F11',
  line: '#123038',
  faint: '#0C1A1E',
  edge: '#1E5866',
  well: '#0B1B20',
  text: '#E6F6FF',
  soft: '#B3CCE0',
  muted: '#7F9AB2',
  hint: '#64757D',
  accent: '#3FE0FF',
  lora: '#93D3F2',
  irc: '#F2BC57',
  nostr: '#C2A8FF',
  ntfy: '#74E6D2',
  geo: '#FFB48A',
  ble: '#F096DB',
  failed: '#FF7A82',
  warn: '#201808',
  land: '#0E1D23',
  border: '#24505E',
  coast: '#2C7D90',
  mine: '#060708',
  theirs: '#060708'
}

// Nostr moves towards blue, as its violet is the accent here.
const purple: Colors = {
  ...blue,
  ground: '#08070A',
  panel: '#0F0D13',
  line: '#2A2140',
  faint: '#16121F',
  edge: '#4E3D78',
  well: '#1A1428',
  text: '#EFEAFB',
  soft: '#C4B9DA',
  muted: '#9A8EB3',
  hint: '#766C8A',
  accent: '#BFA3FF',
  lora: '#D3C3FF',
  nostr: '#8EA8FF',
  ntfy: '#7FC8F8',
  land: '#171223',
  border: '#43366A',
  coast: '#6E57A8',
  mine: '#08070A',
  theirs: '#08070A'
}

// Bluetooth moves to teal, as its pink is the accent here.
const pink: Colors = {
  ...blue,
  ground: '#0A0709',
  panel: '#130D11',
  line: '#3D1F36',
  faint: '#1D1119',
  edge: '#743A66',
  well: '#26131F',
  text: '#FBEAF5',
  soft: '#DAB9CE',
  muted: '#B08BA2',
  hint: '#876B7C',
  accent: '#F58AD8',
  lora: '#F7BCE4',
  ntfy: '#7FC8F8',
  ble: '#74D6C9',
  land: '#21121C',
  border: '#66355A',
  coast: '#A3558F',
  mine: '#0A0709',
  theirs: '#0A0709'
}

// `over` laid on `under`, `much` of it from 0 to 1.
export function mix(over: string, under: string, much: number): string {
  const part = (at: number) => {
    const [a, b] = [over, under].map((color) => parseInt(color.slice(at, at + 2), 16))
    return Math.round(a * much + b * (1 - much))
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + [1, 3, 5].map(part).join('')
}

// Calm is on a soft grey rather than black, the same in every colour: only
// what's yours, live or asks for a tap has any.
const calm = {
  ground: '#121316',
  panel: '#1C1E22',
  line: '#292C32',
  faint: '#212329',
  edge: '#3D414A',
  text: '#ECEDEF',
  soft: '#B9BDC6',
  muted: '#9297A1',
  hint: '#767B86',
  irc: '#EDB55C',
  nostr: '#B9A5FF',
  ntfy: '#7FC8F8',
  geo: '#F5AE88',
  ble: '#E79AD3',
  failed: '#F47F85',
  warn: '#2B2212',
  land: '#1D2025',
  border: '#3D414A',
  coast: '#5B616D',
  theirs: '#23262B'
}

// In the order they're offered; the first is the default.
export const themes: Theme[] = [
  {
    name: 'phosphor',
    label: 'green',
    looks: {
      signal: green,
      calm: { ...calm, well: '#1D3329', accent: '#79D9A2', lora: '#A3DDBC', mine: '#24493A' }
    }
  },
  {
    name: 'lumen',
    label: 'blue',
    looks: {
      signal: blue,
      calm: {
        ...calm,
        well: '#1D2C40',
        accent: '#82BBFF',
        lora: '#ABD0FA',
        ntfy: '#74E6D2',
        mine: '#28456A'
      }
    }
  },
  {
    name: 'purple',
    label: 'purple',
    looks: {
      signal: purple,
      calm: {
        ...calm,
        well: '#2B2640',
        accent: '#BBA8FF',
        lora: '#D0C4FF',
        nostr: '#94ACFF',
        mine: '#40386B'
      }
    }
  },
  {
    name: 'pink',
    label: 'pink',
    looks: {
      signal: pink,
      calm: {
        ...calm,
        well: '#3A2432',
        accent: '#F5A3D0',
        lora: '#F6C6E0',
        ble: '#74D6C9',
        mine: '#5C3350'
      }
    }
  }
]

const colors: Colors = { ...green }
// What's on now.
const current = { look: signal, theme: themes[0] }

// By name; the default for a name there isn't (one saved by a later version,
// say).
export function find(name: string | null | undefined): Theme {
  return themes.find((theme) => theme.name === name) ?? themes[0]
}

export function findLook(name: string | null | undefined): Look {
  return looks.find((look) => look.name === name) ?? signal
}

// A look and a colour, by their names.
export interface Worn {
  look: string
  theme: string
}

// The look and colour an ekho opens in, from what it saved: those chosen, or
// calm in blue. One in use since before there was a look to choose is moved to
// it once, and `before` is what it had, until they've been told
// (`Ui.keepLook`, `Ui.undoLook`).
export function starting(
  saved: {
    look?: string | null
    theme?: string | null
    onboarded?: boolean
    before?: Worn | null
  } | null
): Worn & { before: Worn | null } {
  if (typeof saved?.look === 'string') {
    return {
      look: saved.look,
      theme: saved.theme ?? themes[0].name,
      before: saved.before ?? null
    }
  }
  const used = saved?.onboarded === true
  return {
    look: 'calm',
    theme: 'lumen',
    before:
      saved?.before ?? (used ? { look: signal.name, theme: saved?.theme ?? themes[0].name } : null)
  }
}

// The whole app in a colour and a look.
export function apply(name: string | null | undefined, look?: string | null): void {
  current.theme = find(name)
  current.look = findLook(look)
  Object.assign(colors, current.theme.looks[current.look.name])
}

export default { colors, current }

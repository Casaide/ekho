// ekho's looks. Each theme is the same set of colours under the same names,
// so a screen never knows which one is on: monospace everywhere, one accent
// for our own messages and what's live, a colour per path, red for failures.
//
// `colors` is one object for the whole app, changed in place by `apply`.
// Screens read it when they build, so a theme shows once they're built again
// (Ui.setTheme does that).

export interface Colors {
  ground: string
  panel: string
  line: string
  // Row dividers, a shade fainter than section lines.
  faint: string
  edge: string
  // Behind someone's initials.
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
}

export interface Theme {
  name: string
  // What it looks like, in a few words, for settings.
  about: string
  // Whether lit things (the scrollbar) glow in their colour.
  glow: boolean
  colors: Colors
}

// The first look, from the mockups: a dark terminal, phosphor green for
// LoRa and our own messages, amber for IRC, violet for Nostr.
const phosphor: Theme = {
  name: 'phosphor',
  about: 'green on black',
  glow: true,
  colors: {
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
    coast: '#3F7F5F'
  }
}

// Black with electric blue light: thin luminous borders and a
// glowing accent, like lines lit in the dark. ntfy moves to teal, as its
// light blue would read as LoRa here; the other paths keep their colours.
const lumen: Theme = {
  name: 'lumen',
  about: 'electric blue on black',
  glow: true,
  colors: {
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
    coast: '#2C7D90'
  }
}

// In the order settings lists them; the first is the default.
export const themes: Theme[] = [phosphor, lumen]

const colors: Colors = { ...phosphor.colors }
// The theme on now.
const current = { theme: phosphor }

// The theme by name; the default for a name no theme has (one saved by a
// later version, say).
export function find(name: string | null | undefined): Theme {
  return themes.find((theme) => theme.name === name) ?? phosphor
}

// Switch the whole app's colours to a theme. Returns the theme now on.
export function apply(name: string | null | undefined): Theme {
  const theme = find(name)
  Object.assign(colors, theme.colors)
  current.theme = theme
  return theme
}

const fonts: Record<string, string> = {
  darwin: 'Menlo',
  ios: 'Menlo',
  android: 'monospace',
  linux: 'monospace',
  win32: 'Consolas'
}

export default { colors, current, font: fonts[Bare.platform] ?? 'monospace' }

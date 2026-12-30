import b4a from 'b4a'

// Meshtastic's numbers for how a radio is set up, in words, and what each
// country's radios use.

export interface Region {
  code: number
  // As Meshtastic's own apps and settings have it.
  name: string
  // From and to, in MHz.
  from: number
  to: number
}

// Those a country uses, from the firmware (RadioInterface.cpp). One not here
// shows as unknown.
export const REGIONS: Region[] = [
  { code: 1, name: 'US', from: 902, to: 928 },
  { code: 2, name: 'EU_433', from: 433, to: 434 },
  { code: 3, name: 'EU_868', from: 869.4, to: 869.65 },
  { code: 4, name: 'CN', from: 470, to: 510 },
  { code: 5, name: 'JP', from: 920.5, to: 923.5 },
  { code: 6, name: 'ANZ', from: 915, to: 928 },
  { code: 7, name: 'KR', from: 920, to: 923 },
  { code: 8, name: 'TW', from: 920, to: 925 },
  { code: 9, name: 'RU', from: 868.7, to: 869.2 },
  { code: 10, name: 'IN', from: 865, to: 867 },
  { code: 11, name: 'NZ_865', from: 864, to: 868 },
  { code: 12, name: 'TH', from: 920, to: 925 },
  { code: 14, name: 'UA_433', from: 433, to: 434.7 },
  { code: 15, name: 'UA_868', from: 868, to: 868.6 },
  { code: 16, name: 'MY_433', from: 433, to: 435 },
  { code: 17, name: 'MY_919', from: 919, to: 924 },
  { code: 18, name: 'SG_923', from: 917, to: 925 },
  { code: 19, name: 'PH_433', from: 433, to: 434.7 },
  { code: 20, name: 'PH_868', from: 868, to: 869.4 },
  { code: 21, name: 'PH_915', from: 915, to: 918 },
  { code: 22, name: 'ANZ_433', from: 433.05, to: 434.79 },
  { code: 23, name: 'KZ_433', from: 433.075, to: 434.775 },
  { code: 24, name: 'KZ_863', from: 863, to: 868 },
  { code: 25, name: 'NP_865', from: 865, to: 868 },
  { code: 26, name: 'BR_902', from: 902, to: 907.5 }
]

const CODES = new Map(REGIONS.map((region) => [region.name, region.code]))

export interface Preset {
  code: number
  name: string
  // How wide a slice of the air it takes, in kHz.
  width: number
  // What it's for.
  says: string
}

export const LORA_FAST = 0
export const SHORT_FAST = 6

// Furthest first. Those that need a region of their own are left out.
export const PRESETS: Preset[] = [
  { code: 7, name: 'Long Moderate', width: 125, says: 'the furthest and slowest' },
  { code: 0, name: 'Long Fast', width: 250, says: "far. most radios' setting" },
  { code: 9, name: 'Long Turbo', width: 500, says: 'far, a little faster' },
  { code: 3, name: 'Medium Slow', width: 250, says: 'for towns' },
  { code: 4, name: 'Medium Fast', width: 250, says: 'for towns, faster' },
  { code: 5, name: 'Short Slow', width: 250, says: 'for busy cities' },
  { code: 6, name: 'Short Fast', width: 250, says: 'for busy cities, faster' },
  { code: 8, name: 'Short Turbo', width: 500, says: 'the shortest and fastest' }
]

// Meshtastic's list of which regions each country may use, the usual first:
// https://meshtastic.org/docs/configuration/region-by-country/
export const COUNTRIES: { name: string; regions: number[] }[] = [
  country('Albania', 'EU_868', 'EU_433'),
  country('Argentina', 'ANZ'),
  country('Australia', 'ANZ'),
  country('Austria', 'EU_868', 'EU_433'),
  country('Belgium', 'EU_868', 'EU_433'),
  country('Bosnia and Herzegovina', 'EU_868', 'EU_433'),
  country('Brazil', 'ANZ', 'BR_902'),
  country('Bulgaria', 'EU_868', 'EU_433'),
  country('Canada', 'US'),
  country('Chile', 'ANZ'),
  country('China', 'CN'),
  country('Colombia', 'ANZ'),
  country('Croatia', 'EU_868', 'EU_433'),
  country('Cyprus', 'EU_868', 'EU_433'),
  country('Czechia', 'EU_868', 'EU_433'),
  country('Denmark', 'EU_868', 'EU_433'),
  country('Ecuador', 'ANZ'),
  country('Estonia', 'EU_868', 'EU_433'),
  country('Finland', 'EU_868', 'EU_433'),
  country('France', 'EU_868', 'EU_433'),
  country('Germany', 'EU_868', 'EU_433'),
  country('Greece', 'EU_868', 'EU_433'),
  country('Hungary', 'EU_868', 'EU_433'),
  country('India', 'IN'),
  country('Indonesia', 'SG_923'),
  country('Ireland', 'EU_868', 'EU_433'),
  country('Italy', 'EU_868', 'EU_433'),
  country('Japan', 'JP'),
  country('Kazakhstan', 'KZ_433', 'KZ_863'),
  country('Latvia', 'EU_868', 'EU_433'),
  country('Lithuania', 'EU_868', 'EU_433'),
  country('Luxembourg', 'EU_868', 'EU_433'),
  country('Malaysia', 'MY_919', 'MY_433'),
  country('Malta', 'EU_868', 'EU_433'),
  country('Montenegro', 'EU_868', 'EU_433'),
  country('Nepal', 'NP_865'),
  country('Netherlands', 'EU_868', 'EU_433'),
  country('New Zealand', 'ANZ', 'NZ_865'),
  country('North Macedonia', 'EU_868', 'EU_433'),
  country('Norway', 'EU_868', 'EU_433'),
  country('Philippines', 'PH_915', 'PH_868'),
  country('Poland', 'EU_868', 'EU_433'),
  country('Portugal', 'EU_868', 'EU_433'),
  country('Romania', 'EU_868', 'EU_433'),
  country('Russia', 'RU'),
  country('Serbia', 'EU_868', 'EU_433'),
  country('Singapore', 'SG_923'),
  country('Slovakia', 'EU_868', 'EU_433'),
  country('Slovenia', 'EU_868', 'EU_433'),
  country('South Africa', 'EU_868', 'EU_433'),
  country('South Korea', 'KR'),
  country('Spain', 'EU_868', 'EU_433'),
  country('Sweden', 'EU_868', 'EU_433'),
  country('Switzerland', 'EU_868', 'EU_433'),
  country('Taiwan', 'TW'),
  country('Thailand', 'TH'),
  country('Türkiye', 'EU_868', 'EU_433'),
  country('Ukraine', 'EU_868', 'UA_433'),
  country('United Kingdom', 'EU_868', 'EU_433'),
  country('United States', 'US'),
  country('Vatican City', 'EU_868', 'EU_433')
]

function country(name: string, ...regions: string[]) {
  return { name, regions: regions.map((region) => CODES.get(region)!) }
}

// Where it isn't in the region's name, nor where the region starts.
const SOLD: Record<string, number> = { US: 915, JP: 920, RU: 868 }

// `868 MHz`, as radios are sold, or its name where that says no more.
export function regionName(code: number): string {
  const region = REGIONS.find((r) => r.code === code)
  if (region === undefined) return 'region ' + code
  return (/\d+$/.exec(region.name)?.[0] ?? SOLD[region.name] ?? region.from) + ' MHz'
}

export function regionCode(code: number): string {
  return REGIONS.find((r) => r.code === code)?.name ?? String(code)
}

export function presetName(code: number | null): string {
  return PRESETS.find((p) => p.code === code)?.name ?? 'a speed of its own'
}

// Those a region has room for: a radio given another goes back to Long Fast.
export function presetsIn(code: number): Preset[] {
  const region = REGIONS.find((r) => r.code === code)
  if (region === undefined) return PRESETS
  return PRESETS.filter(({ width }) => width <= room(region))
}

// How many frequencies a region has room for.
export function slotsIn(region: number, preset: number | null): number {
  const where = REGIONS.find((r) => r.code === region)
  const how = PRESETS.find((p) => p.code === preset)
  if (where === undefined || how === undefined) return 1
  return Math.max(1, Math.floor(room(where) / how.width))
}

// Which slice of a region's air radios use, counted from 1: picked by their
// first channel's name, or by the preset's when it has none. As the firmware
// works it out (RadioInterface.cpp).
export function slotFor(region: number, preset: number, name: string): number {
  const { name: called } = PRESETS.find((p) => p.code === preset)!
  let hash = 5381
  for (const byte of b4a.from(name || FIRST_NAMES[preset] || called.replace(' ', ''))) {
    hash = (Math.imul(hash, 33) + byte) >>> 0
  }
  return (hash % slotsIn(region, preset)) + 1
}

// Long Moderate's is cut short.
const FIRST_NAMES: Record<number, string> = { 7: 'LongMod' }

// In kHz.
function room({ from, to }: Region): number {
  return Math.round((to - from) * 1000)
}

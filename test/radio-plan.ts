import tap from 'bare-tap'
import b4a from 'b4a'
import {
  forCountry,
  isNothing,
  news,
  parseSettings,
  settingsLink,
  usesIn
} from '../lib/radio-plan.ts'
import type { Slots } from '../lib/radio-plan.ts'
import { channelLink, parseChannels } from '../lib/channel-link.ts'
import { COUNTRIES, presetsIn, regionName, slotFor } from '../lib/radio-words.ts'
import type { RadioSettings } from '../lib/radio-settings.ts'

const { test } = tap

const EU_868 = 3
const US = 1
const LONG_FAST = 0
const SHORT_FAST = 6
const SHORT_TURBO = 8
const PUBLIC = b4a.from([1])
const OWN = b4a.alloc(32, 7)

const NEW: RadioSettings = {
  region: 0,
  preset: LONG_FAST,
  hops: 3,
  slot: 0,
  boost: false,
  online: false,
  role: 0,
  passes: 0,
  introduces: 10800,
  longName: 'Meshtastic a910',
  shortName: 'a910',
  reads: true,
  position: 0
}

const slots = (...channels: [string, Uint8Array][]): Slots =>
  channels.map(([name, psk], index) => ({ index, name, psk, role: index === 0 ? 1 : 2 }))

test('every country has a frequency, and a speed that fits it', (t) => {
  for (const { name, regions } of COUNTRIES) {
    t.ok(regions.length > 0 && regions.every((code) => code > 0), name)
    for (const region of regions) {
      const { preset } = forCountry(name, { region })
      t.ok(
        presetsIn(region).some((p) => p.code === preset),
        name + ' has room for it'
      )
    }
  }
})

test('a country with no settings of its own has the usual ones, and leaves the rest', (t) => {
  t.deepStrictEqual(forCountry('Germany'), {
    region: EU_868,
    preset: LONG_FAST,
    slot: 0,
    standard: true
  })
  t.deepStrictEqual(usesIn('Germany'), [])
})

test('Bulgaria has its own, by how the radio is used, and never touches position', (t) => {
  const [carried, home, relay] = usesIn('Bulgaria').map((use) => forCountry('Bulgaria', { use }))
  for (const change of [carried, home, relay]) {
    t.equal(change.region, EU_868)
    t.equal(change.preset, SHORT_FAST)
    t.equal(change.standard, true)
    t.equal(change.channels![0].name, 'Bulgaria')
    t.equal('position' in change, false)
  }
  t.deepStrictEqual([carried.role, home.role, relay.role], [1, 12, 11])
  t.deepStrictEqual([carried.reads, relay.reads], [true, false])
  t.deepStrictEqual([carried.hops, relay.hops], [3, 1])
})

test('what changes: only what is not so yet', (t) => {
  const change = forCountry('Bulgaria', { use: usesIn('Bulgaria')[0] })
  const first = news(NEW, slots(['', PUBLIC]), change)
  t.ok(first.settings.includes('region'))
  t.equal(first.first, null)
  t.equal(first.channels.length, 1)

  const { channels, standard, ...set } = change
  const now = { ...NEW, ...set }
  t.ok(isNothing(news(now, slots(['', PUBLIC], ['Bulgaria', PUBLIC]), change)))
  const own = news(now, slots(['Home', OWN], ['Bulgaria', PUBLIC]), change)
  t.equal(own.first, 'Home')
  t.notOk(isNothing(own))
})

test('a radio has no room for a speed wider than its region', (t) => {
  t.notOk(presetsIn(EU_868).some((p) => p.code === SHORT_TURBO))
  t.ok(presetsIn(US).some((p) => p.code === SHORT_TURBO))
})

test('the frequency is the one the firmware picks', (t) => {
  // As a radio's own log says, counted from 1.
  t.equal(slotFor(US, LONG_FAST, ''), 20)
  t.equal(slotFor(EU_868, SHORT_FAST, 'Home'), 1)
})

test('regions are said as radios are sold', (t) => {
  t.equal(regionName(EU_868), '868 MHz')
  t.equal(regionName(US), '915 MHz')
  t.equal(regionName(99), 'region 99')
})

test('settings shared as a link come back, with no private channel in it', (t) => {
  const mine = { ...NEW, region: EU_868, preset: SHORT_FAST, online: true }
  const url = settingsLink(mine, slots(['', PUBLIC], ['Bulgaria', PUBLIC], ['Family', OWN]))
  t.deepStrictEqual(parseSettings(url), {
    region: EU_868,
    preset: SHORT_FAST,
    hops: 3,
    slot: 0,
    online: true,
    standard: true
  })
  t.deepStrictEqual(
    parseChannels(url)!.map((c) => c.name),
    ['Bulgaria']
  )
})

test('a frequency that hangs on a first channel of its own is said outright', (t) => {
  const mine = { ...NEW, region: US }
  const url = settingsLink(mine, slots(['Home', OWN]))
  t.equal(parseSettings(url)!.slot, slotFor(US, LONG_FAST, 'Home'))
  t.equal(parseSettings(url)!.standard, true)
  t.equal(parseChannels(url), null, 'nothing says there is a private one')
})

test('public channels go along whatever their place, and with no key too', (t) => {
  const mine = { ...NEW, region: EU_868 }
  const none = { index: 2, name: 'Open', psk: null, role: 2 }
  const url = settingsLink(mine, [...slots(['Bulgaria', PUBLIC], ['Family', OWN]), none])
  t.deepStrictEqual(
    parseChannels(url)!.map((c) => c.name),
    ['Bulgaria', 'Open']
  )
})

test('a frequency past those a region has is no setting', (t) => {
  const at = (region: number, slot: number) =>
    parseSettings(settingsLink({ ...NEW, region, slot }, slots(['', PUBLIC])))
  t.equal(at(EU_868, 99), null)
  t.equal(at(US, 104)!.slot, 104)
  t.equal(at(US, 105), null)
})

test('links with no settings, or none ekho can set, give none', (t) => {
  t.equal(parseSettings(channelLink({ name: 'Hikers', psk: OWN })), null)
  t.equal(parseSettings('https://meshtastic.org/e/#!!'), null)
  t.equal(parseSettings('https://example.net/e/#CgA'), null)
  t.equal(parseSettings(settingsLink({ ...NEW, region: 0 }, slots(['', PUBLIC]))), null)
  const wide = settingsLink({ ...NEW, region: EU_868, preset: SHORT_TURBO }, slots(['', PUBLIC]))
  t.equal(parseSettings(wide), null)
})

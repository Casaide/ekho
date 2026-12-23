import tap from 'bare-tap'
import b4a from 'b4a'
import {
  channelLink,
  holdsKey,
  invite,
  newChannel,
  parseChannels,
  same,
  settings,
  withoutKeys
} from '../lib/channel-link.ts'
import type { ChannelKey } from '../lib/channel-link.ts'
import { bytes, varint } from '../lib/raw.ts'
import { base64 } from '../lib/radio-link.ts'
import { links } from '../lib/links.ts'

const { test } = tap

const KEY = b4a.from(Array.from({ length: 32 }, (_, i) => i + 1))
const HIKERS: ChannelKey = { name: 'Hikers', psk: KEY }

// Made with Meshtastic's own Python library: the channel alone, and a whole
// radio's, with an unnamed one, a public one and the radio's settings.
const ALONE = 'CioSIAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gGgZIaWtlcnM'
const WHOLE = ALONE + 'KAxIBAQoTEgEBGghMb25nRmFzdCgBOgIIDRIGCAE4A0AD'

test("a channel's link is the one Meshtastic's apps write, and adds rather than replaces", (t) => {
  t.equal(channelLink(HIKERS), 'https://meshtastic.org/e/?add=true#' + ALONE)
  t.deepStrictEqual(parseChannels(channelLink(HIKERS)), [HIKERS])
})

test("a link from Meshtastic's apps gives its named channels", (t) => {
  const both = [HIKERS, { name: 'LongFast', psk: b4a.from([1]) }]
  t.deepStrictEqual(parseChannels('https://meshtastic.org/e/#' + WHOLE), both)
  t.deepStrictEqual(parseChannels('https://www.meshtastic.org/e#' + WHOLE + '?add=true'), both)
})

test('other links, and ones cut short or changed on the way, are no channel', (t) => {
  for (const link of [
    'https://meshtastic.org/',
    'https://meshtastic.org/v/#' + ALONE,
    'https://meshtastic.org/e/#',
    'https://meshtastic.org.example.org/e/#' + ALONE,
    'see https://meshtastic.org/e/#' + ALONE,
    'https://meshtastic.org/e/#CgMSAQE'
  ]) {
    t.equal(parseChannels(link), null, link)
  }
  for (let end = 1; end < ALONE.length; end++) {
    const cut = parseChannels('https://meshtastic.org/e/#' + ALONE.slice(0, end))
    if (cut !== null) t.fail('read when cut at ' + end)
  }
})

test('a channel no radio would take as it is, is not read as another', (t) => {
  t.equal(parseChannels(made('twelve bytes', KEY)), null, 'too long a name')
  t.equal(parseChannels(made('Hik\u202eers', KEY)), null, 'something hidden in its name')
  t.equal(parseChannels(made('Hikers', KEY.subarray(0, 31))), null, 'a key cut short')
  t.equal(parseChannels(made(' ', KEY)), null)
  t.deepStrictEqual(parseChannels(made('походи', KEY)), null, 'twelve bytes in Cyrillic')
  t.equal(parseChannels(made('поход', KEY))![0].name, 'поход')
})

test('a channel radios act on by themselves is left out, as an unnamed one is', (t) => {
  for (const name of ['admin', 'Admin', 'gpio', 'serial', 'mqtt', '']) {
    t.equal(parseChannels(made(name, KEY)), null, name)
  }
})

test("a message lets its reader in when it has a private channel's key, even one we can't add", (t) => {
  t.ok(holdsKey(invite(HIKERS)))
  t.ok(holdsKey('mine: ' + made('', KEY)))
  t.notOk(holdsKey(invite({ name: 'Open', psk: b4a.from([1]) })))
  t.ok(holdsKey(channelLink(HIKERS) + ',see/you'), 'whatever is stuck to it')
  t.equal(withoutKeys(channelLink(HIKERS) + ',see/you'), 'a radio channel')
  const open = settings({ name: 'LongFast', psk: b4a.from([1]) })
  const hidden = settings({ name: '', psk: KEY })
  const both = base64(b4a.concat([bytes(1, open), bytes(1, hidden)]))
  t.ok(holdsKey('https://meshtastic.org/e/#' + both), 'one left out beside a public one')
  t.notOk(holdsKey('the hut: https://example.net/hut'))
  t.equal(withoutKeys('mine: ' + made('', KEY)), 'mine')
})

test('a new channel has a key of its own, and its link stays whole in a message', (t) => {
  const a = newChannel('Hikers')
  const b = newChannel('Hikers')
  t.equal(a.psk.byteLength, 32)
  t.notOk(same(a, b))
  const said = invite(a)
  t.ok(said.startsWith('join my private radio channel Hikers: https://'))
  const [url] = links(said)
  t.ok(same(parseChannels(url)![0], a))
  t.notOk(invite({ name: 'Open', psk: b4a.from([1]) }).includes('private'))
})

test('where a message is only read, its channel is there without the key', (t) => {
  const url = channelLink(HIKERS)
  t.equal(withoutKeys(invite(HIKERS)), 'join my private radio channel Hikers')
  t.equal(withoutKeys(url), 'a radio channel')
  t.equal(withoutKeys('here: ' + url + ' see you there'), 'here:  see you there')
  const other = 'the hut: https://example.net/hut :'
  t.equal(withoutKeys(other), other, 'any other message is as it was')
})

// A link as someone else's app might write it.
function made(name: string, psk: Uint8Array): string {
  const settings = b4a.concat([bytes(2, psk), bytes(3, b4a.from(name)), varint(5, 1)])
  return 'https://meshtastic.org/e/#' + base64(bytes(1, settings))
}

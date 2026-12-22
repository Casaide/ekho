import tap from 'bare-tap'
import b4a from 'b4a'
import { contactLink, giving, parseLink, whoisRadio } from '../lib/radio-link.ts'
import type { NodeUser } from '../lib/radio-link.ts'
import { bytes, varint } from '../lib/raw.ts'

const { test } = tap

// Made with Meshtastic's own Python library.
const RELAY =
  'https://meshtastic.org/v/#CNSHy40KEkgKCSFhMWIyYzNkNBIPSGlsbCBSZWxheSDwn5OhGgRISUxMKAlCIAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gSAE'
const ANA =
  'https://meshtastic.org/v/#CP6Vt10SSgoJITBiYWRjYWZlEgpBbmEgUG9ja2V0GgNBTkEiBjEyMzQ1NigJOAFCIAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8g'
const KEY = b4a.toString(b4a.from(Array.from({ length: 32 }, (_, i) => i + 1)), 'hex')

const BO: NodeUser = {
  id: '!0b0b0b0b',
  longName: 'Bo',
  shortName: 'BO',
  key: KEY,
  hardware: 9,
  role: 0,
  licensed: false,
  takes: true
}

test('a contact link says whose radio it is, and whether it takes messages', (t) => {
  t.deepStrictEqual(parseLink(ANA), {
    id: '!0badcafe',
    longName: 'Ana Pocket',
    shortName: 'ANA',
    key: KEY,
    hardware: 9,
    role: 1,
    licensed: false,
    takes: true
  })
  const relay = parseLink(RELAY)!
  t.equal(relay.id, '!a1b2c3d4')
  t.equal(relay.longName, 'Hill Relay 📡')
  t.equal(relay.takes, false)
})

test('one that asks to block the radio, or to count its key as checked, says no more than any', (t) => {
  t.deepStrictEqual(parseLink(ANA + 'GAEgAQ'), parseLink(ANA))
})

test('other links, and ones cut short or changed on the way, are no radio', (t) => {
  for (const link of [
    'https://meshtastic.org/',
    'https://meshtastic.org/e/#CgMSAQE',
    'https://meshtastic.org/v/#',
    'https://meshtastic.org.example.org/v/#' + ANA.split('#')[1],
    'see ' + ANA
  ]) {
    t.equal(parseLink(link), null, link)
  }
  const at = ANA.indexOf('#') + 1
  for (let end = at + 1; end < ANA.length; end++) {
    if (parseLink(ANA.slice(0, end)) !== null) t.fail('read when cut at ' + end)
  }
  t.equal(parseLink(made(3, BO)), null, 'a number no radio has')
  t.equal(parseLink(made(0xffffffff, BO)), null, 'everyone')
  t.equal(parseLink(made(9, { ...BO, key: 'aabb' })), null, 'half a key')
  const endless = [...Array(160).fill(255), 1]
  t.equal(parseLink(made(9, BO, b4a.from([5 * 8, ...endless]))), null, 'a number without end')
})

test('a kind of radio no list has is never sent on to ours', (t) => {
  for (const value of [0x10000, 2 ** 40, 2 ** 64]) {
    const user = parseLink(made(9, BO, b4a.concat([varint(5, value), varint(7, value)])))!
    t.equal(user.hardware, 0)
    t.equal(user.role, 0)
    t.ok(giving(user, 9).length < 100)
  }
})

test('a link written here reads back the same, and fits what a radio keeps', (t) => {
  t.deepStrictEqual(parseLink(contactLink(BO)), BO)
  const quiet = { ...BO, takes: false, key: null, longName: null }
  t.deepStrictEqual(parseLink(contactLink(quiet)), quiet)

  const long = parseLink(contactLink({ ...BO, longName: 'я'.repeat(40), shortName: '📡📡' }))!
  t.equal(long.longName, 'я'.repeat(19))
  t.equal(long.shortName, '📡')
})

test('a name shows as itself: nothing hidden in it, nothing turned round', (t) => {
  const named = (longName: string) => parseLink(made(9, { ...BO, longName }))!.longName
  t.equal(named(' Bo\u202e\n '), 'Bo')
  t.equal(named('\u200b'), null)
})

test('a router that says nothing takes no messages, unless it says it does', (t) => {
  t.equal(parseLink(made(9, { ...BO, role: 2 }))!.takes, false)
  t.equal(parseLink(contactLink({ ...BO, role: 2 }))!.takes, true)
})

test('a whois tells the radio behind a nick, by the address its bridge gives it', (t) => {
  const info = {
    nick: 'Ana_Pocket|mt',
    user: 'ANA',
    host: '0badcafe.meshtastic.mesh',
    realname: 'Ana Pocket (!0badcafe, client mute)',
    server: 'irc.example.org',
    account: null,
    channels: [],
    idle: null,
    away: null
  }
  t.deepStrictEqual(whoisRadio(info), { id: '!0badcafe', takes: true })
  t.deepStrictEqual(whoisRadio({ ...info, realname: null }), { id: '!0badcafe', takes: true })
  t.deepStrictEqual(
    whoisRadio({ ...info, realname: 'Hill (!0badcafe, PRIVATE-HW, router late)' }),
    {
      id: '!0badcafe',
      takes: false
    }
  )
  t.equal(whoisRadio({ ...info, realname: 'Ana (!0b0b0b0b, client)' }), null, 'two that differ')
  t.equal(whoisRadio({ ...info, host: 'ana.example.org' }), null, 'a real name alone is a claim')
  t.equal(whoisRadio({ ...info, host: 'x.0badcafe.meshtastic.mesh.example.org' }), null)
  t.equal(whoisRadio({ ...info, realname: null, host: 'ffffffff.meshtastic.mesh' }), null)
  t.equal(whoisRadio(null), null)
})

// A link as someone else's app might write it, whatever is in it.
function made(num: number, user: NodeUser, more = b4a.alloc(0)): string {
  const about = b4a.concat([
    more,
    bytes(2, b4a.from(user.longName ?? '')),
    varint(7, user.role),
    ...(user.key === null ? [] : [bytes(8, b4a.from(user.key, 'hex'))])
  ])
  const data = b4a.concat([varint(1, num), bytes(2, about)])
  return (
    'https://meshtastic.org/v/#' +
    b4a.toString(data, 'base64').replace(/\+/g, '-').replace(/\//g, '_')
  )
}

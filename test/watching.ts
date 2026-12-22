import tap from 'bare-tap'
import Watching, { placeRelays, relaysFor } from '../lib/watching.ts'

const { test } = tap

const still = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('what the map shows is watched once it is still, and dropped when it closes', async (t) => {
  const asked: string[][] = []
  const watching = new Watching((cells) => asked.push(cells), { wait: 20 })

  watching.look(['u2'])
  watching.look(['u3', 'u2'])
  t.deepStrictEqual(asked, [], 'not while it moves')
  await still(60)
  t.deepStrictEqual(asked, [['u3', 'u2']], 'only where it stopped')

  watching.look(['u2', 'u3'])
  await still(60)
  t.equal(asked.length, 1, 'the same places are not asked for again')

  watching.stop()
  t.deepStrictEqual(asked[1], [])
  watching.stop()
  t.equal(asked.length, 2, 'stopped once')

  watching.look(['u2'])
  watching.stop()
  await still(60)
  t.equal(asked.length, 2, 'closed before it was still: never asked')

  watching.look(['u2', 'u3'])
  await still(60)
  t.deepStrictEqual(asked[2], ['u2', 'u3'], 'opened again, asked again')
  watching.stop()
})

test('a map full of places watches those nearest its middle', async (t) => {
  let asked: string[] = []
  const watching = new Watching((cells) => (asked = cells), { wait: 1 })
  const letters = [...'0123456789bcdefghjkmnpqrstuvwxyz']
  const cells = letters.flatMap((a) => letters.map((b) => 'u' + a + b + '0'))
  watching.look(cells)
  await still(30)
  t.deepStrictEqual(asked, cells.slice(0, 80))
  watching.stop()
})

test('each place gets its nearest relay before any gets a second', (t) => {
  const relays = [
    { url: 'wss://vienna.example.org', lat: 48.2, lon: 16.4 },
    { url: 'wss://prague.example.org', lat: 50.1, lon: 14.4 },
    { url: 'wss://tokyo.example.org', lat: 35.7, lon: 139.7 }
  ]
  t.deepStrictEqual(relaysFor(relays, ['u2', 'xn'], 2), [
    'wss://vienna.example.org',
    'wss://tokyo.example.org'
  ])
  t.equal(relaysFor(relays, ['u2', 'xn'], 12).length, 3)
  t.deepStrictEqual(relaysFor(relays, [], 12), [])
})

test("relays for the map are kept apart from those of the places you're in", (t) => {
  const relays = [
    { url: 'wss://vienna.example.org', lat: 48.2, lon: 16.4 },
    { url: 'wss://prague.example.org', lat: 50.1, lon: 14.4 },
    { url: 'wss://berlin.example.org', lat: 52.5, lon: 13.4 },
    { url: 'wss://warsaw.example.org', lat: 52.2, lon: 21 },
    { url: 'wss://zagreb.example.org', lat: 45.8, lon: 16 },
    { url: 'wss://tokyo.example.org', lat: 35.7, lon: 139.7 }
  ]
  const own = ['wss://mine.example.org']
  const here = placeRelays(relays, own, ['u24q4'], ['u24q5', 'xn'])
  t.equal(here.followed.length, 5)
  t.deepStrictEqual(here.aside, ['wss://tokyo.example.org'], 'only those not used already')

  t.deepStrictEqual(placeRelays(null, own, ['u24q4'], ['xn']), { followed: own, aside: [] })
  t.deepStrictEqual(
    placeRelays(null, own, [], ['xn']),
    { followed: [], aside: [] },
    'without the list, your own are never told where you look'
  )
})

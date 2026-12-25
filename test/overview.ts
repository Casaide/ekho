import tap from 'bare-tap'
import { overview, linkedOverview, short } from '../lib/overview.ts'
import type { Local } from '../lib/overview.ts'

const { test } = tap

const quiet: Local = {
  radio: 'off',
  irc: 'off',
  lora: false,
  ircLive: false,
  via: null,
  others: [],
  heard: 0,
  near: 0
}

test('with radios heard, the line says radio and how many', (t) => {
  const line = overview({ ...quiet, radio: 'on', irc: 'on', lora: true, ircLive: true, heard: 5 })
  t.deepStrictEqual(line, { tone: 'lora', head: 'radio', why: '5 radios heard', action: null })
  t.equal(overview({ ...quiet, radio: 'on', lora: true, heard: 1 }).why, '1 radio heard')
})

test('on irc, the line says why the radio is not used, and offers it when off', (t) => {
  const irc = { ...quiet, irc: 'on' as const, ircLive: true }
  t.deepStrictEqual(overview({ ...irc, radio: 'on' }), {
    tone: 'irc',
    head: 'irc',
    why: 'no other radios heard',
    action: null
  })
  t.equal(overview({ ...irc, radio: 'connecting' }).why, 'connecting to the radio')
  t.equal(overview({ ...irc, radio: 'waiting' }).why, 'connecting to the radio')
  t.deepStrictEqual(overview({ ...irc, radio: 'failed' }), {
    tone: 'irc',
    head: 'irc',
    why: 'radio off',
    action: 'radio'
  })
})

test('with no path yet, a connection under way is shown as busy, not as irc', (t) => {
  t.deepStrictEqual(overview({ ...quiet, radio: 'connecting', irc: 'waiting' }), {
    tone: 'busy',
    head: 'connecting',
    why: 'radio',
    action: null
  })
  t.equal(overview({ ...quiet, irc: 'connecting' }).why, 'irc')
})

test('with no path at all, the line says so and where to fix it', (t) => {
  t.deepStrictEqual(overview(quiet), {
    tone: 'off',
    head: 'offline',
    why: 'no radio, irc off',
    action: 'radio'
  })
  t.deepStrictEqual(overview({ ...quiet, radio: 'on', irc: 'failed' }), {
    tone: 'off',
    head: 'offline',
    why: 'no radios heard, irc off',
    action: 'setup'
  })
})

test('irc through a linked device is a path, said with the device', (t) => {
  const line = overview({ ...quiet, radio: 'on', ircLive: true, via: 'pi' })
  t.deepStrictEqual(line, {
    tone: 'irc',
    head: 'irc',
    why: 'via pi · no other radios heard',
    action: null
  })
  t.equal(overview({ ...quiet, ircLive: true, via: 'pi' }).why, 'via pi · radio off')
})

test('with no radio or irc, other paths that are up are said, not "no path"', (t) => {
  t.deepStrictEqual(overview({ ...quiet, radio: 'on', others: ['ntfy', 'places'] }), {
    tone: 'other',
    head: 'ntfy · places',
    why: 'no radios heard, irc off',
    action: 'setup'
  })
  t.equal(overview({ ...quiet, others: ['nostr'] }).head, 'nostr')
})

test("a linked device shows the phone's route", (t) => {
  t.equal(linkedOverview({ online: false, remote: null }).why, 'phone not reachable')
  t.equal(linkedOverview({ online: true, remote: null }).tone, 'busy')
  const remote = { radio: true, irc: true, heard: 3, route: 'lora' as const }
  t.deepStrictEqual(linkedOverview({ online: true, remote }), {
    tone: 'lora',
    head: 'radio',
    why: 'via your phone · 3 radios heard',
    action: null
  })
  t.equal(
    linkedOverview({ online: true, remote: { ...remote, radio: false, route: 'irc' } }).why,
    'via your phone · radio off'
  )
  t.equal(
    linkedOverview({ online: true, remote: { ...remote, irc: false, route: 'irc', heard: 0 } })
      .tone,
    'off'
  )
  t.deepStrictEqual(
    linkedOverview({
      online: true,
      remote: { ...remote, radio: false, irc: false, route: 'nostr', live: ['nostr', 'geo'] }
    }),
    {
      tone: 'other',
      head: 'nostr · places',
      why: 'via your phone · no radio or irc',
      action: null
    },
    'other paths the phone has'
  )
})

test('with radios to pick from, the line asks which, and opens the radio', (t) => {
  const asking = { ...quiet, radio: 'connecting' as const, choosing: true }
  t.deepStrictEqual(overview(asking), {
    tone: 'off',
    head: 'offline',
    why: 'choose your radio',
    action: 'radio'
  })
  const irc = overview({ ...asking, irc: 'on', ircLive: true })
  t.equal(irc.why, 'choose your radio')
  t.equal(irc.action, 'radio')
})

test('contacts close by over bluetooth are said beside the route', (t) => {
  const line = overview({ ...quiet, radio: 'on', lora: true, heard: 2, near: 1 })
  t.equal(line.tone, 'lora', 'bluetooth never sets the route')
  t.equal(line.head, 'radio · bluetooth')
  t.equal(line.why, '2 radios heard · 1 contact close by')
  t.equal(
    overview({ ...quiet, irc: 'on', ircLive: true, radio: 'on', near: 2 }).why,
    'no other radios heard · 2 contacts close by'
  )
  const others = overview({ ...quiet, others: ['bluetooth', 'nostr'], near: 1 })
  t.equal(others.head, 'bluetooth · nostr', 'not said twice when bluetooth is up already')
  t.equal(others.why, 'no radio, irc off')
})

test('a path shown from before says it is loading, only where the line names it', (t) => {
  const held = { ...quiet, radio: 'connecting' as const, lora: true, held: ['lora'] }
  const line = overview(held)
  t.equal(line.head, 'radio')
  t.equal(line.why, 'radio loading', 'none heard yet, never 0')
  t.equal(line.loading, 'radio loading')
  t.equal(overview({ ...held, heard: 3 }).why, '3 radios heard')

  const other = overview({ ...quiet, radio: 'on', lora: true, heard: 3, held: ['irc'] })
  t.equal(other.loading, undefined)

  const remote = { radio: true, irc: true, heard: 1, route: 'lora' as const }
  const linked = linkedOverview({ online: true, remote, held: true })
  t.equal(linked.head, 'radio')
  t.equal(linked.loading, 'finding your phone')
  const waiting = linkedOverview({ online: true, remote, loading: ['lora', 'irc'] })
  t.equal(waiting.loading, 'radio loading')
})

test('the line itself says only the way messages go, and a low battery', (t) => {
  const radio = { ...quiet, radio: 'on' as const, lora: true, heard: 2 }
  t.equal(short(overview(radio)), 'radio')
  t.equal(short(overview({ ...radio, near: 1 })), 'radio · bluetooth')
  t.equal(short(overview({ ...quiet, others: ['nostr', 'ntfy'] })), 'nostr · ntfy')
  const many = { ...quiet, others: ['nostr', 'ntfy', 'places'], near: 1 }
  t.equal(short(overview(many)), 'nostr, 3 more')
  t.equal(overview(many).head, 'nostr · ntfy · places · bluetooth', 'all of them a tap away')
  const battery = { level: 12, plugged: false, at: 0 }
  t.equal(short(overview({ ...radio, near: 1, battery })), 'radio battery 12%')
  const alone = { ...quiet, radio: 'on' as const, battery }
  t.equal(short(overview({ ...alone, irc: 'on', ircLive: true })), 'irc · battery 12%')
  t.equal(short(overview({ ...alone, others: ['nostr', 'ntfy'] })), 'nostr · ntfy', 'no room')
  t.equal(short(overview(alone)), 'offline', 'that comes first')
  t.equal(short(overview({ ...alone, irc: 'connecting' })), 'connecting', 'and that')
})

test('a contact close by is a way to send, with nothing else up', (t) => {
  const line = overview({ ...quiet, radio: 'waiting', near: 1 })
  t.equal(short(line), 'bluetooth')
  t.equal(line.tone, 'other')
  t.equal(line.why, 'radio connecting · 1 contact close by')
  const off = overview({ ...quiet, near: 1 })
  t.equal(short(off), 'bluetooth')
  t.equal(off.why, 'no radio, irc off · 1 contact close by')
})

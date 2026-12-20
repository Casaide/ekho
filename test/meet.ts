import tap from 'bare-tap'
import b4a from 'b4a'
import Meeting, { words } from '../lib/meet.ts'
import type { Card } from '../lib/meet.ts'
import { noisePair } from './helpers.ts'
import { schnorr } from '@noble/curves/secp256k1.js'

const { test } = tap

const MO: Card = { name: 'Mo', node: '!a1b2c3d4', nick: 'mo', nostr: 'b'.repeat(64) }
const SAM: Card = { name: 'Sam', node: null, nick: 'sam', nostr: null }

function pair() {
  return noisePair()
}

function once(emitter: any, name: string): Promise<any> {
  return new Promise((resolve) => emitter.once(name, resolve))
}

test('both phones see the same three words, and only they can', (t) => {
  const hash = b4a.alloc(64, 7)
  const said = words(hash)
  t.equal(said.length, 3)
  t.deepStrictEqual(words(hash), said, 'the same handshake, the same words')
  t.ok(words(b4a.alloc(64, 8)).join() !== said.join(), 'another handshake, other words')
})

test('confirmed on both phones, each gets the other card', async (t) => {
  const { a, b } = pair()
  const mine = new Meeting(a, SAM)
  const theirs = new Meeting(b, MO)

  const [wordsA, wordsB] = await Promise.all([once(mine, 'words'), once(theirs, 'words')])
  t.deepStrictEqual(wordsA, wordsB, 'the same words on both')
  await Promise.all([once(mine, 'card'), once(theirs, 'card')])
  t.equal(mine.card!.name, 'Mo', 'their name shows while comparing')

  const met = once(mine, 'met')
  const metToo = once(theirs, 'met')
  mine.confirm()
  t.equal(mine.state, 'waiting', 'waits for the other to confirm too')
  theirs.confirm()
  t.deepStrictEqual(await met, MO)
  t.deepStrictEqual(await metToo, SAM)
  t.equal(mine.state, 'met')
  mine.close()
  theirs.close()
})

test('either phone saying the words differ ends it, with nothing saved', async (t) => {
  const { a, b } = pair()
  const mine = new Meeting(a, SAM)
  const theirs = new Meeting(b, MO)
  await Promise.all([once(mine, 'card'), once(theirs, 'card')])

  let met = false
  mine.on('met', () => (met = true))
  theirs.on('met', () => (met = true))
  const refused = once(mine, 'refused')
  mine.confirm()
  theirs.refuse()
  await refused
  t.equal(mine.state, 'refused')
  t.equal(theirs.state, 'refused')
  t.notOk(met)
})

test('a card that is too long or not a card ends the meeting', async (t) => {
  const { a, b } = pair()
  const mine = new Meeting(a, SAM)
  await once(b, 'open')
  const closed = once(mine, 'close')
  b.write(b4a.from('{"type":"card","card":{"name":"' + 'x'.repeat(5000) + '"}}\n'))
  await closed
  t.equal(mine.card, null)
  t.equal(mine.state, 'closed')
})

test('over Bluetooth, a card must carry the key their phone proved on the link', async (t) => {
  const { a, b } = pair()
  const mine = new Meeting(a, SAM, { ble: 'c'.repeat(64) })
  const theirs = new Meeting(b, { ...MO, ble: 'd'.repeat(64) })
  let shown = false
  mine.on('card', () => (shown = true))
  await once(mine, 'close')
  t.notOk(shown, 'not shown, the meeting ends')
  theirs.close()
})

test("a card's Nostr key counts only if it signed this meeting", async (t) => {
  const secret = schnorr.utils.randomSecretKey()
  const key = b4a.toString(schnorr.getPublicKey(secret), 'hex')
  const other = schnorr.utils.randomSecretKey()

  async function meet(card: Card, nostr: Uint8Array | null) {
    const { a, b } = pair()
    const mine = new Meeting(a, SAM)
    const theirs = new Meeting(b, card, { nostr })
    await once(mine, 'card')
    const proven = mine.nostrProven
    mine.close()
    theirs.close()
    return proven
  }

  t.equal(await meet({ ...MO, nostr: key }, secret), true, 'signed with its key: theirs')
  t.equal(await meet({ ...MO, nostr: key }, null), false, 'only claimed: not proven')
  t.equal(await meet({ ...MO, nostr: key }, other), false, 'signed with another key: not proven')
})

test('our own Nostr signature sent back to us proves nothing', async (t) => {
  const secret = schnorr.utils.randomSecretKey()
  const key = b4a.toString(schnorr.getPublicKey(secret), 'hex')
  const { a, b } = pair()
  const mine = new Meeting(a, { ...SAM, nostr: key }, { nostr: secret })

  // The other phone answers with whatever card we sent it.
  let ours: Card | null = null
  b.on('data', (data: Uint8Array) => {
    const msg = JSON.parse(b4a.toString(data))
    if (msg.type !== 'card' || ours !== null) return
    ours = msg.card
    b.write(
      b4a.from(
        JSON.stringify({ type: 'card', card: { ...MO, nostr: key, nostrSig: msg.card.nostrSig } })
      )
    )
  })
  await once(mine, 'card')
  t.ok(ours !== null && typeof ours!.nostrSig === 'string', 'ours was signed')
  t.equal(mine.nostrProven, false)
  mine.close()
  b.destroy()
})

test('a card carries their IRC login, and a malformed one ends the meeting', async (t) => {
  const login = { server: 'irc.example.net', account: 'mo' }
  {
    const { a, b } = pair()
    const mine = new Meeting(a, SAM)
    const theirs = new Meeting(b, { ...MO, irc: login })
    await once(mine, 'card')
    t.deepStrictEqual(mine.card!.irc, login)
    mine.close()
    theirs.close()
  }
  {
    const { a, b } = pair()
    const mine = new Meeting(a, SAM)
    // A direction override would make the account read as something else.
    const theirs = new Meeting(b, {
      ...MO,
      irc: { server: 'irc.example.net', account: 'mo\u202e' }
    })
    await once(mine, 'close')
    t.equal(mine.card, null)
    theirs.close()
  }
})

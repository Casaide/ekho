// Gift wraps as other clients make them (nostr-tools), for Check.java to
// open: a message, a file, an app's data, our own copy, one to someone else,
// and broken ones, each with what opening it should give.
const {
  nip17,
  nip44,
  nip59,
  finalizeEvent,
  generateSecretKey,
  getPublicKey
} = require('nostr-tools')

const hex = (bytes) => Buffer.from(bytes).toString('hex')
const me = generateSecretKey()
const pub = getPublicKey(me)
const friend = generateSecretKey()
const other = generateSecretKey()

function wrapOf(rumor, sender, to) {
  const seal = nip59.createSeal(nip59.createRumor(rumor, sender), sender, to)
  return nip59.createWrap(seal, to)
}

const want = (sender, kind, content) => ({ from: getPublicKey(sender), kind, content })
const cases = []

cases.push({
  name: 'a message',
  wrap: nip17.wrapEvent(friend, { publicKey: pub }, 'здравей, are you there? 👋'),
  want: want(friend, 14, 'здравей, are you there? 👋')
})
const long = 'x'.repeat(5000)
cases.push({
  name: 'a long message',
  wrap: nip17.wrapEvent(friend, { publicKey: pub }, long),
  want: want(friend, 14, long)
})
cases.push({
  name: 'a file',
  wrap: wrapOf({ kind: 15, content: 'https://files.example/a', tags: [] }, friend, pub),
  want: want(friend, 15, 'https://files.example/a')
})
cases.push({
  name: 'app data',
  wrap: wrapOf({ kind: 30078, content: '{}', tags: [['d', 'profile']] }, friend, pub),
  want: { ...want(friend, 30078, '{}'), type: 'profile' }
})
cases.push({
  name: 'our own copy',
  wrap: nip17.wrapEvent(me, { publicKey: pub }, 'sent from another device'),
  want: want(me, 14, 'sent from another device')
})
// A seal around any rumor, as its sender can make one.
function sealOf(rumor, sender, to) {
  const seal = finalizeEvent(
    {
      kind: 13,
      content: nip44.encrypt(JSON.stringify(rumor), nip44.getConversationKey(sender, to)),
      created_at: Math.floor(Date.now() / 1000),
      tags: []
    },
    sender
  )
  return nip59.createWrap(seal, to)
}
{
  const rumor = nip59.createRumor({ kind: 14, content: 'hi', tags: [] }, friend)
  cases.push({
    name: 'a kind that is not a number',
    wrap: sealOf({ ...rumor, kind: '14' }, friend, pub),
    want: null
  })
  cases.push({
    name: 'no time',
    wrap: sealOf({ ...rumor, created_at: undefined }, friend, pub),
    want: null
  })
}
cases.push({
  name: 'to someone else',
  wrap: nip17.wrapEvent(friend, { publicKey: getPublicKey(other) }, 'not yours'),
  want: null
})

// A seal in a friend's name, made by someone else: it can't be sealed to
// our shared key, so it's sealed to the forger's and opens as nothing.
{
  const rumor = nip59.createRumor({ kind: 14, content: 'trust me', tags: [] }, friend)
  const forged = finalizeEvent(
    {
      kind: 13,
      content: nip44.encrypt(JSON.stringify(rumor), nip44.getConversationKey(other, pub)),
      created_at: Math.floor(Date.now() / 1000),
      tags: []
    },
    other
  )
  forged.pubkey = getPublicKey(friend)
  cases.push({ name: 'a forged seal', wrap: nip59.createWrap(forged, pub), want: null })
}

// A rumor naming someone other than its seal's sender.
{
  const rumor = nip59.createRumor({ kind: 14, content: 'from me, honest', tags: [] }, other)
  const seal = finalizeEvent(
    {
      kind: 13,
      content: nip44.encrypt(JSON.stringify(rumor), nip44.getConversationKey(friend, pub)),
      created_at: Math.floor(Date.now() / 1000),
      tags: []
    },
    friend
  )
  cases.push({ name: 'a rumor in another name', wrap: nip59.createWrap(seal, pub), want: null })
}

{
  const wrap = nip17.wrapEvent(friend, { publicKey: pub }, 'tampered')
  const bytes = Buffer.from(wrap.content, 'base64')
  bytes[40] ^= 1
  cases.push({ name: 'tampered', wrap: { ...wrap, content: bytes.toString('base64') }, want: null })
}
{
  const wrap = nip17.wrapEvent(friend, { publicKey: pub }, 'bad key')
  cases.push({
    name: 'a pubkey off the curve',
    wrap: { ...wrap, pubkey: 'ff'.repeat(32) },
    want: null
  })
  cases.push({ name: 'no content', wrap: { ...wrap, content: 42 }, want: null })
  cases.push({ name: 'not base64', wrap: { ...wrap, content: '!'.repeat(200) }, want: null })
  cases.push({
    name: 'version 1',
    wrap: { ...wrap, content: '#' + wrap.content.slice(1) },
    want: null
  })
}

// Seals alone, as a machine's come to the push addon.
const said = (rumor, to) => {
  const seal = nip59.createSeal(nip59.createRumor(rumor, friend), friend, to)
  return JSON.stringify(seal)
}
const seals = [
  {
    name: 'a message',
    seal: said({ kind: 14, content: 'диск 91% 💾', tags: [] }, pub),
    want: want(friend, 14, 'диск 91% 💾')
  },
  {
    name: 'app data',
    seal: said({ kind: 30078, content: '{}', tags: [['d', 'x']] }, pub),
    want: want(friend, 30078, '{}')
  },
  {
    name: 'to someone else',
    seal: said({ kind: 14, content: 'no', tags: [] }, getPublicKey(other)),
    want: null
  },
  { name: 'in another name', seal: inAnotherName(), want: null },
  { name: 'a wrap', seal: JSON.stringify(cases[0].wrap), want: null },
  { name: 'not json', seal: 'disk full', want: null }
]
function inAnotherName() {
  const seal = JSON.parse(said({ kind: 14, content: 'no', tags: [] }, pub))
  return JSON.stringify({ ...seal, pubkey: getPublicKey(other) })
}

process.stdout.write(JSON.stringify({ secret: hex(me), cases, seals }))

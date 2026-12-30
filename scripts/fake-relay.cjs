#!/usr/bin/env node
// A Nostr relay for scripts/listen-android.sh: it keeps each subscription
// it's sent and, when asked over HTTP, sends a direct message (NIP-17, made
// by nostr-tools) to every key subscribed, from a friend whose key it makes
// up each run. Every wrap is stored, one for everyone subscribed with that
// key, and sent again to each new subscription before its EOSE, as relays do.
//
//   POST /wrap        a message from the friend (?n=70 for 70, ?text= for its words)
//   POST /stranger    a message from someone else
//   POST /data        the friend's app data (a profile), not a message
//   POST /file        the friend's offer of a photo, as ekho makes one
//   POST /drop        every connection closed
//   POST /hang        every connection left open, with nothing more said on it,
//                     as when a phone changes network
//   GET /friend       the friend's public key
//   GET /subscribers  how many are subscribed now
//
//   node scripts/fake-relay.cjs [port]   (default 7777)
const http = require('http')
const crypto = require('crypto')
const { nip17, nip59, generateSecretKey, getPublicKey } = require('nostr-tools')

const port = Number(process.argv[2] || 7777)
const friend = generateSecretKey()
const subscribers = new Set()
const stored = []
const sockets = new Set()
const hung = new WeakSet()
let sent = 0

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://relay')
  const n = Number(url.searchParams.get('n') || 1)
  if (req.method === 'POST' && ['/wrap', '/stranger', '/data', '/file'].includes(url.pathname)) {
    const from = url.pathname === '/stranger' ? generateSecretKey() : friend
    let count = 0
    for (const pub of new Set([...subscribers].map((sub) => sub.pub))) {
      for (let i = 0; i < n; i++) {
        publish(
          pub,
          url.pathname === '/data'
            ? data(from, pub, 'profile', '{}')
            : url.pathname === '/file'
              ? data(from, pub, 'ekho/file', offer())
              : message(from, pub, url.searchParams.get('text'))
        )
        count++
      }
    }
    res.end(String(count))
  } else if (req.method === 'POST' && url.pathname === '/drop') {
    for (const socket of sockets) socket.destroy()
    res.end(String(sockets.size))
  } else if (req.method === 'POST' && url.pathname === '/hang') {
    for (const socket of sockets) hung.add(socket)
    res.end(String(sockets.size))
  } else if (url.pathname === '/friend') {
    res.end(getPublicKey(friend))
  } else if (url.pathname === '/subscribers') {
    res.end(String(subscribers.size))
  } else {
    res.statusCode = 404
    res.end()
  }
})

function message(from, pub, text) {
  return nip17.wrapEvent(from, { publicKey: pub }, text ?? 'hello ' + ++sent)
}

// As ekho seals its own data: application data (kind 30078) in a seal.
function data(from, pub, type, content) {
  const rumor = nip59.createRumor({ kind: 30078, content, tags: [['d', type]] }, from)
  return nip59.createWrap(nip59.createSeal(rumor, from, pub), pub)
}

// A photo, as lib/files.ts offers it.
function offer() {
  const hex = (bytes) => crypto.randomBytes(bytes).toString('hex')
  const file = { name: 'IMG_1.jpg', size: 3_400_000, key: hex(32), encryption: hex(32) }
  return JSON.stringify({ v: 1, id: hex(16), is: 'offer', at: Date.now(), ...file })
}

function publish(pub, event) {
  stored.push(event)
  for (const sub of subscribers) {
    if (sub.pub === pub) send(sub.socket, JSON.stringify(['EVENT', sub.id, event]))
  }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key']
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' +
      accept +
      '\r\n\r\n'
  )
  sockets.add(socket)
  socket.on('close', () => sockets.delete(socket))
  let buffer = Buffer.alloc(0)
  const mine = new Set()
  const drop = () => {
    for (const sub of mine) subscribers.delete(sub)
    mine.clear()
  }
  socket.on('close', drop)
  socket.on('error', drop)
  socket.on('data', (data) => {
    buffer = Buffer.concat([buffer, data])
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f
      let length = buffer[1] & 0x7f
      let at = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        at = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        length = Number(buffer.readBigUInt64BE(2))
        at = 10
      }
      const masked = (buffer[1] & 0x80) !== 0
      if (buffer.length < at + (masked ? 4 : 0) + length) return
      const mask = masked ? buffer.subarray(at, at + 4) : null
      at += masked ? 4 : 0
      const payload = Buffer.from(buffer.subarray(at, at + length))
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      buffer = buffer.subarray(at + length)
      if (opcode === 0x8) return socket.end()
      if (opcode === 0x9) frame(socket, 0xa, payload)
      if (opcode !== 0x1) continue
      const message = JSON.parse(payload.toString())
      if (message[0] === 'REQ') {
        const pub = (message[2]['#p'] || [])[0]
        const sub = { socket, id: message[1], pub }
        subscribers.add(sub)
        mine.add(sub)
        for (const event of stored) {
          const to = event.tags.some((tag) => tag[0] === 'p' && tag[1] === pub)
          if (to) send(socket, JSON.stringify(['EVENT', sub.id, event]))
        }
        send(socket, JSON.stringify(['EOSE', message[1]]))
        console.log('subscribed: ' + pub)
      }
    }
  })
})

function send(socket, text) {
  frame(socket, 0x1, Buffer.from(text))
}

function frame(socket, opcode, payload) {
  if (hung.has(socket)) return
  const head =
    payload.length < 126
      ? Buffer.from([0x80 | opcode, payload.length])
      : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff])
  socket.write(Buffer.concat([head, payload]))
}

server.listen(port, () => console.log('fake relay on ' + port))

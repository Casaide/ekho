#!/usr/bin/env node
// A machine for scripts/machine-android.sh, and the ntfy server it reads: what
// ekho posts to its topic is opened here, and what it sends is what the push
// app would be given, for the script to deliver. Made with anypath's own
// carrier, so it's what the `anypath` command sends.
//
//   POST /<topic>     from ekho: a hello (where to write), or a message
//   GET /key          the machine's public key
//   GET /address      where it was told to write ('' until then)
//   GET /heard        the last message ekho sent it
//   POST /send        one to ekho, the body its text: `<token> <push body>`
//   POST /stranger    the same, signed by a key ekho doesn't know
//
//   node scripts/fake-machine.mjs <anypath folder> [port]   (default 7788)
// Node takes types off only outside node_modules, so the script copies
// anypath out of it first.
import http from 'http'
import crypto from 'crypto'
import path from 'path'
import { EventEmitter } from 'events'
import { pathToFileURL } from 'url'

const folder = path.resolve(process.argv[2])
const port = Number(process.argv[3] || 7788)
const load = (file) => import(pathToFileURL(path.join(folder, 'lib', file)).href)
const { default: PrivateNtfyCarrier } = await load('ntfy-private.ts')
const { parseHello } = await load('ways.ts')

let way = null
let heard = ''
let pushed = null

// The one subscription the carrier opens, fed by what's posted.
const socket = new EventEmitter()
socket.end = () => {}
const ntfy = { open: () => socket, publish: async () => ({ status: 200 }) }
const post = async (endpoint, { body }) => {
  const token = new URL(endpoint).pathname.slice(1)
  pushed = token + ' ' + Buffer.from(body).toString('base64url')
  return { status: 201, headers: { get: () => null } }
}
const opts = { inbox: `http://127.0.0.1:${port}/machine`, way: () => way }
const machine = new PrivateNtfyCarrier(crypto.randomBytes(32), ntfy, post, opts)
const stranger = new PrivateNtfyCarrier(crypto.randomBytes(32), ntfy, post, { way: () => way })
let phone = null

const seconds = () => Math.floor(Date.now() / 1000)
const frame = (m) => socket.emit('data', JSON.stringify({ time: seconds(), ...m }))
frame({ event: 'open' })
machine.on('message', (msg) => {
  const hello = msg.data === undefined ? null : parseHello(msg.data)
  if (hello !== null) way = hello.way
  else heard = msg.text
  phone = msg.from
})

const send = (from, text) =>
  new Promise((resolve) => {
    from.once('sent', () => resolve(pushed))
    from.send({ channel: false, addresses: { [from.name]: [phone] } }, { text })
  })

const server = http.createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  if (req.url === '/key') res.end(machine.publicKey)
  else if (req.url === '/address') res.end(way === null ? '' : way.push.endpoint)
  else if (req.url === '/heard') res.end(heard)
  else if (req.url === '/send') res.end(await send(machine, body))
  else if (req.url === '/stranger') res.end(await send(stranger, body))
  else {
    const id = crypto.randomBytes(6).toString('hex')
    frame({ event: 'message', id, topic: 'machine', message: body })
    res.end(JSON.stringify({ id, time: seconds() }))
  }
})
server.listen(port, () => console.log('fake machine on ' + port))

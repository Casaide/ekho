// ekho as an always-on device: no screen, no radio, just IRC kept for your
// other devices (lib/keeping.ts). Run it on a Raspberry Pi or any computer
// that stays on, with Bare:
//
//   bare keeper.ts [--name pi] [--data <folder>] [code]
//
// Give it a linking code from the phone the first time; after that it starts
// linked. The phone then sends it the IRC login and goes through it, and
// reads what it saw from where it stopped.
import tls from 'bare-tls'
import tcp from 'bare-tcp'
import fs from 'bare-fs'
import b4a from 'b4a'
import os from 'bare-os'
import path from 'bare-path'
import Irc from './lib/irc.ts'
import Link, { FatalError } from './lib/link.ts'
import Devices from './lib/devices.ts'
import type { Saved } from './lib/devices.ts'
import { parse } from './lib/code.ts'
import Keeping from './lib/keeping.ts'
import type { KeepSetup } from './lib/keeping.ts'

const args = Bare.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf('--' + name)
  return i === -1 ? null : args.splice(i, 2)[1]
}
const NAME = option('name') ?? os.hostname().slice(0, 40)
const DATA = option('data') ?? path.join(os.homedir(), '.ekho-keeper')
const typed = args[0] ?? null

interface State {
  link: Saved | null
  applied: number
  setup: KeepSetup | null
}

const STATE = path.join(DATA, 'keeper.json')
fs.mkdirSync(DATA, { recursive: true })
const state: State = fs.existsSync(STATE)
  ? JSON.parse(b4a.toString(fs.readFileSync(STATE)))
  : { link: null, applied: 0, setup: null }

const devices = new Devices(path.join(DATA, 'p2p'), state.link)

function save() {
  state.link = devices.saved
  fs.writeFileSync(STATE, JSON.stringify(state))
}
devices.on('change', save)

function log(...parts: unknown[]) {
  console.log(new Date().toISOString(), ...parts)
}

await devices.ready()

if (devices.saved.hub === null) {
  const code = typed === null ? null : parse(typed)
  if (code === null) {
    console.error('Not linked yet. On the phone, open Linked devices, then run:')
    console.error('  bare keeper.ts <code>')
    Bare.exit(1)
  }
  log('linking with code ' + typed + '…')
  await devices.join(code!, NAME, { keeps: ['irc'] })
  log('linked to the phone as ' + NAME)
}

const self = b4a.toString(devices.swarm.keyPair.publicKey, 'hex')
const keeping = new Keeping(devices.hubFeed!, devices.outbox, self, {
  applied: state.applied,
  setup: state.setup
})
keeping.on('applied', (applied: number) => {
  state.applied = applied
  save()
})

function openIrc(detail: (text: string) => void): Promise<Irc> {
  const setup = keeping.setup!
  const { host, port } = setup.server
  const socket = setup.server.tls ? tls.connect({ host, port }) : tcp.createConnection(port, host)
  const current = new Irc(socket as never, {
    nick: setup.nick,
    password: setup.password || null,
    channels: setup.channels
  })
  log('irc: connecting to ' + host + ':' + port + ' as ' + setup.nick)
  detail('connecting to ' + host)
  current.on('reclaim', (account: string) => log('irc: reclaiming ' + account))
  current.on('close', () => log('irc: connection closed'))
  keeping.attach(current)

  return new Promise((resolve, reject) => {
    const give = (err: Error) => {
      current.quit()
      socket.destroy()
      reject(err)
    }
    current.on('error', (err: Error & { code?: string }) => {
      log('irc:', err.message)
      if (current.ready) return
      if (err.code === 'LOGIN_FAILED') return give(new FatalError('wrong nick or password'))
      give(err)
    })
    current.once('close', () => {
      if (!current.ready) reject(new Error('the server closed the connection'))
    })
    current.once('ready', () => {
      log('irc: on as ' + current.nick)
      current.list()
      resolve(current)
    })
    current.connect()
  })
}

const irc = new Link('irc', openIrc, { retry: [0, 5_000, 15_000, 60_000] })
irc.on('change', () => log('irc: ' + irc.state + (irc.detail ? ' · ' + irc.detail : '')))

// What the phone said to connect with: start over with it, or stop.
function follow(setup: KeepSetup | null) {
  state.setup = setup
  save()
  irc.stop()
  if (setup?.on === true) irc.start()
  else log('irc: off until the phone turns it on')
}
keeping.on('setup', follow)
follow(keeping.setup)
await keeping.update()

Bare.on('exit', () => {
  irc.stop()
  devices.destroy()
})

import { valid } from 'anypath/geohash'
import { parseInvite, type Invite } from 'anypath/ways'
import { isPublicKey } from './public-key.ts'
import { SUGGESTED_RELAYS } from './relays.ts'

// How the user set ekho up: which paths are on, the IRC server and login,
// the channels joined, and whether the radio's channel messages show. Chosen
// in onboarding and changed in setup; nothing public is joined unless it is
// in here.

export interface Server {
  host: string
  port: number
  tls: boolean
}

export interface Setup {
  // The paths the user turned on: the radio and IRC are off until set up.
  lora: boolean
  irc: boolean
  server: Server
  nick: string
  password: string
  // Every IRC channel joined.
  channels: string[]
  // Whether messages on the radio's channels show: hidden, only direct
  // messages arrive.
  mesh: boolean
  // The channels hidden all the same, by their conversation's id
  // (lib/radio-rooms.ts).
  hiddenRooms: string[]
  // The IRC channel a bridge pairs with the radio's primary channel, if
  // any: its lines and the radio's are one conversation.
  meshChannel: string | null
  // Private messages over the internet: on unless the user turns it off.
  // Off keeps the relays chosen, to come back to.
  nostr: boolean
  // Whether anyone may see your profile: off until the user turns it on.
  publicProfile: boolean
  // Nostr relays, as wss:// URLs: well-known public ones to begin with.
  // Nostr is off while there are none.
  relays: string[]
  // ntfy topics followed, as URLs: none until the user adds one.
  ntfy: string[]
  // Bitchat location channels followed, as geohash cells: none until the
  // user adds one.
  places: string[]
  // Whether the map counts who's in the places on it: off until the user asks,
  // as the relays then see which areas are looked at.
  mapPeople: boolean
  // Whether the map may fetch streets for a close look (lib/streets.ts): on
  // from the start, as looking is asking for them.
  streets: boolean
  // Phones close by: on from the start, so people can add each other in
  // person; a phone near you can tell an ekho phone is here, never whose.
  bluetooth: boolean
  // Bitchat's own Bluetooth chat with everyone near: off until the user turns
  // it on, as it tells phones nearby your name.
  bitchat: boolean
  // What you're called there; empty for the name ekho has for you.
  bitchatName: string
}

export function fresh(): Setup {
  return {
    lora: false,
    irc: false,
    server: { host: '', port: 6697, tls: true },
    nick: '',
    password: '',
    channels: [],
    mesh: false,
    hiddenRooms: [],
    meshChannel: null,
    nostr: true,
    publicProfile: false,
    relays: [...SUGGESTED_RELAYS],
    ntfy: [],
    places: [],
    mapPeople: false,
    streets: true,
    bluetooth: true,
    bitchat: false,
    bitchatName: ''
  }
}

// Before the user chose these, ekho came set up for the Bulgarian mesh. Those
// who used it then keep what they had.
const BEFORE: Partial<Setup> = {
  lora: true,
  irc: true,
  server: { host: 'irc.motaba.net', port: 6697, tls: true },
  mesh: true,
  meshChannel: '#bulgaria'
}

// The setup from ekho's saved state, or a fresh one.
export function load(saved: any): Setup {
  if (saved?.setup) {
    const setup = fit(saved.setup)
    // Saved before Nostr was on by default: with no relays chosen, it gets
    // the well-known ones, once.
    if (saved.setup.nostr === undefined && setup.relays.length === 0) {
      setup.relays = [...SUGGESTED_RELAYS]
    }
    // An earlier version saved topics without their server on runtimes whose
    // URL has no origin (`undefined/alerts`): those are dropped.
    setup.ntfy = setup.ntfy.filter((url: string) => topic(url) === url)
    return setup
  }

  const before = saved?.onboarded === true || !!saved?.irc?.nick
  if (!before) return fresh()

  return {
    ...fresh(),
    ...BEFORE,
    nick: saved.irc?.nick ?? '',
    password: saved.irc?.password ?? '',
    channels: [BEFORE.meshChannel!, ...(saved.channels ?? [])]
  }
}

// A saved setup, each setting kept only if it's of the type ekho uses (a
// list keeps only its strings), and fresh otherwise: one bad setting
// doesn't lose the rest.
function fit(saved: Record<string, unknown>): Setup {
  const setup: Record<string, unknown> = { ...fresh() }
  for (const [name, start] of Object.entries(fresh())) {
    const value = saved[name]
    if (value === undefined) continue
    if (Array.isArray(start)) {
      if (Array.isArray(value)) setup[name] = value.filter((v) => typeof v === 'string')
    } else if (name === 'server') {
      if (isServer(value)) setup[name] = value
    } else if (name === 'meshChannel') {
      if (value === null || typeof value === 'string') setup[name] = value
    } else if (typeof value === typeof start) {
      setup[name] = value
    }
  }
  return setup as unknown as Setup
}

function isServer(value: any): value is Server {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof value.host === 'string' &&
    typeof value.port === 'number' &&
    typeof value.tls === 'boolean'
  )
}

// IRC is tried only once there is somewhere to go and someone to be.
export function canConnect(setup: Setup): boolean {
  return setup.irc && setup.server.host !== '' && setup.nick !== ''
}

// A server as typed: a host, or host:port, and the port and TLS fields.
// Null when it isn't one.
export function server(typed: string, port: number, tls: boolean): Server | null {
  let host = typed.trim()
  const colon = /^(.*):(\d+)$/.exec(host)
  if (colon !== null) {
    host = colon[1]
    port = Number(colon[2])
  }
  if (host === '' || /\s/.test(host)) return null
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port, tls }
}

// A relay as typed: a wss:// URL, or a bare host taken as one. Null when it
// isn't one. Plain ws:// is refused: a relay sees who asks for what.
export function relay(typed: string): string | null {
  let value = typed.trim()
  if (value === '' || /\s/.test(value)) return null
  if (!/^[a-z]+:\/\//i.test(value)) value = 'wss://' + value
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'wss:' || url.hostname === '') return null
  return url.href.replace(/\/$/, '')
}

// A machine's link, opened or pasted, or null when it isn't one. Its relays as
// ours are written, so that one is known as the same.
export function machineLink(typed: string): Invite | null {
  const made = parseInvite(typed.trim())
  if (made === null || !isPublicKey(made.key)) return null
  if (!('relays' in made)) return made
  const relays: string[] = []
  for (const url of made.relays) {
    const known = relay(url)
    if (known === null) return null
    if (!relays.includes(known)) relays.push(known)
  }
  return { ...made, relays }
}

// A place as typed: a geohash cell (`sx8dc`), with or without `#`, or a
// geohash.org link. Null when it isn't one, or is smaller than a building,
// which would say exactly where you are.
export function place(typed: string): string | null {
  const value = typed
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?geohash\.org\//, '')
    .replace(/^#/, '')
  if (value.length > 8 || !valid(value)) return null
  return value
}

// An ntfy topic as typed: its URL, with https:// if none was given and extra
// slashes ignored. Null when it isn't one or names no topic.
export function topic(typed: string): string | null {
  let value = typed.trim()
  if (value === '' || /\s/.test(value)) return null
  if (!/^[a-z]+:\/\//i.test(value)) value = 'https://' + value
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname === '') return null
  const parts = url.pathname.split('/').filter((p) => p !== '')
  if (parts.length !== 1) return null
  // Spelled out: some Bare runtimes' URL has no `origin`.
  return url.protocol + '//' + url.host + '/' + parts[0]
}

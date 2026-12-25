import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, field, number, varint, whole } from './raw.ts'
import type { Whois } from './irc.ts'

const { decode, nodeId, packet, PORT_ADMIN, PORT_NODEINFO } = meshtastic

// A radio as its owner set it up: what a Meshtastic contact link carries, and
// what our own radio keeps of each it knows.
export interface NodeUser {
  // Its node ID, like '!e2f4a910'.
  id: string
  longName: string | null
  shortName: string | null
  // Its public key (hex), which radio messages to it alone are encrypted
  // with; null when not given.
  key: string | null
  hardware: number
  role: number
  // A ham radio, which never encrypts.
  licensed: boolean
  // Whether someone reads what's sent to it: a relay or a gateway says not.
  takes: boolean
}

// Field numbers in Meshtastic's SharedContact, User, FromRadio, NodeInfo and
// AdminMessage.
const NODE_NUM = 1
const USER = 2
const USER_ID = 1
const LONG_NAME = 2
const SHORT_NAME = 3
const HARDWARE = 5
const LICENSED = 6
const ROLE = 7
const PUBLIC_KEY = 8
const NO_MESSAGES = 9
const NODE_INFO = 4
const ADD_CONTACT = 66

const KEY = 32
// What a radio keeps of a name, in bytes: it refuses all of a longer one.
const LONGEST = 39
const SHORTEST = 4
// The first few numbers are reserved, and the last is everyone.
const RESERVED = 4
const EVERYONE = 0xffffffff
const MOST = 0xffff

// Roles that are equipment rather than someone's radio, by number and as
// words: what Meshtastic's own apps go by when a radio doesn't say itself.
const EQUIPMENT: Record<number, string> = {
  2: 'router',
  4: 'repeater',
  5: 'tracker',
  6: 'sensor',
  10: 'tak tracker',
  11: 'router late'
}

const LINK = /^https?:\/\/(?:www\.)?meshtastic\.org\/v\/?#([\w-]+)=*$/i

// The radio in a Meshtastic contact link (`https://meshtastic.org/v/#…`), or
// null for any other link, or one that's damaged. Only what its owner says of
// it: what a link asks of the reader's radio (to block it, or to count its
// key as checked) is left out, as anyone can write one.
export function parseLink(link: string): NodeUser | null {
  const match = LINK.exec(link.trim())
  if (match === null) return null
  const data = unbase64(match[1])
  const user = data !== null && whole(data) ? field(data, USER) : null
  if (user === null || !whole(user)) return null
  const num = number(data!, NODE_NUM) ?? 0
  if (!someones(num)) return null
  const key = field(user, PUBLIC_KEY)
  if (key !== null && key.length !== 0 && key.length !== KEY) return null
  return read(num, user)
}

// A radio's own link, for Meshtastic's apps and ekho alike.
export function contactLink(user: NodeUser): string {
  return 'https://meshtastic.org/v/#' + base64(shared(user))
}

// As Meshtastic's links have it: safe in an address.
export function base64(data: Uint8Array): string {
  return b4a.toString(data, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

// What a message from our radio says of a radio, or null: a line of its
// list, or one announcing itself. bare-meshtastic keeps only the names.
export function heardUser(data: Uint8Array): NodeUser | null {
  const node = field(data, NODE_INFO)
  if (node !== null) {
    const user = field(node, USER)
    return user === null ? null : read(number(node, NODE_NUM) ?? 0, user)
  }
  const { packet: heard } = decode(data)
  if (!heard || heard.data?.portnum !== PORT_NODEINFO || !heard.data.payload) return null
  return read(heard.from, heard.data.payload)
}

// The message that has our radio, `own`, keep another and its key.
export function giving(user: NodeUser, own: number): Uint8Array {
  return packet(PORT_ADMIN, bytes(ADD_CONTACT, shared(user)), { to: own, hopLimit: 0 })
}

// The radio a whois answer is about, when it's a mesh user a bridge shows on
// IRC: such a bridge gives each the host `<node id>.meshtastic.mesh`. Its
// real name often ends `(!<node id>, hardware, role)`; one naming another
// radio is somebody's trick, so neither counts.
export function whoisRadio(info: Whois | null): { id: string; takes: boolean } | null {
  const host = /^([0-9a-f]{8})\.meshtastic\.mesh$/i.exec(info?.host ?? '')
  if (host === null || !someones(parseInt(host[1], 16))) return null
  const id = '!' + host[1].toLowerCase()
  const said = /\(!([0-9a-f]{8})([^()]*)\)\s*$/i.exec(info!.realname ?? '')
  if (said === null) return { id, takes: true }
  if ('!' + said[1].toLowerCase() !== id) return null
  const role = said[2].split(',').at(-1)!.trim().toLowerCase().replace(/_/g, ' ')
  return { id, takes: !Object.values(EQUIPMENT).includes(role) }
}

export function nodeNum(id: string): number {
  return parseInt(id.slice(1), 16)
}

function read(num: number, user: Uint8Array): NodeUser {
  const key = field(user, PUBLIC_KEY)
  const role = small(number(user, ROLE))
  const none = number(user, NO_MESSAGES)
  return {
    id: nodeId(num),
    longName: name(field(user, LONG_NAME)),
    shortName: name(field(user, SHORT_NAME)),
    key: key?.length === KEY ? b4a.toString(key, 'hex') : null,
    hardware: small(number(user, HARDWARE)),
    role,
    licensed: number(user, LICENSED) === 1,
    takes: none === null ? EQUIPMENT[role] === undefined : none === 0
  }
}

// Whether a node number can be somebody's radio.
function someones(num: number): boolean {
  return num >= RESERVED && num < EVERYONE
}

// One of a short list, as kinds of hardware and roles are; 0, not known, for
// a number no list has. It's sent on to our radio, so never as it came.
function small(value: number | null): number {
  return value === null || value > MOST ? 0 : value
}

function shared(user: NodeUser): Uint8Array {
  const { longName, shortName, key } = user
  const about = b4a.concat([
    bytes(USER_ID, b4a.from(user.id)),
    ...(longName === null ? [] : [bytes(LONG_NAME, cut(longName, LONGEST))]),
    ...(shortName === null ? [] : [bytes(SHORT_NAME, cut(shortName, SHORTEST))]),
    varint(HARDWARE, user.hardware),
    ...(user.licensed ? [varint(LICENSED, 1)] : []),
    varint(ROLE, user.role),
    ...(key === null ? [] : [bytes(PUBLIC_KEY, b4a.from(key, 'hex'))]),
    varint(NO_MESSAGES, user.takes ? 0 : 1)
  ])
  return b4a.concat([varint(NODE_NUM, nodeNum(user.id)), bytes(USER, about)])
}

// Null for one that isn't: cut in the middle of a byte, say.
export function unbase64(value: string): Uint8Array | null {
  try {
    return b4a.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  } catch {
    return null
  }
}

// A name as shown: nothing in it that hides or turns the text around it.
export function name(data: Uint8Array | null): string | null {
  return data === null ? null : readable(b4a.toString(data))
}

export function readable(value: string): string | null {
  const shown = value
    .replace(/[\p{Cc}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/gu, '')
    .trim()
  return shown === '' ? null : shown
}

// As many whole characters as fit in `max` bytes.
function cut(value: string, max: number): Uint8Array {
  let fits = ''
  for (const char of value) {
    if (b4a.byteLength(fits + char) > max) break
    fits += char
  }
  return b4a.from(fits)
}

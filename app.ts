import native from 'bare-native'
import tls from 'bare-tls'
import tcp from 'bare-tcp'
import fs from 'bare-fs'
import b4a from 'b4a'
import os from 'bare-os'
import path from 'bare-path'
import Messenger from './lib/messenger.ts'
import NostrCarrier from 'anypath/nostr'
import NtfyCarrier from 'anypath/ntfy'
import type { NtfyState } from 'anypath/ntfy'
import GeoCarrier from 'anypath/geo'
import LogCarrier from 'anypath/log'
import bluetooth from 'bare-bluetooth'
import BitchatCarrier from 'anypath/bitchat'
import BitchatLinks from './lib/bitchat-links.ts'
import BitchatNear from './lib/bitchat-near.ts'
import BluetoothSwarm from 'ble-swarm'
import Searching from './lib/searching.ts'
import Added from './lib/added.ts'
import Agreements from './lib/agreements.ts'
import Fleets from './lib/fleets.ts'
import type { Happened } from './lib/fleets.ts'
import Direct from './lib/direct.ts'
import Offered from './lib/offered.ts'
import type { Offer } from './lib/offered.ts'
import Reads from './lib/reads.ts'
import Arrivals from './lib/arrivals.ts'
import OnlyRelays, { ownRelay, relaysToUse } from './lib/only-relay.ts'
import Files from './lib/files.ts'
import FileRelay from './lib/file-relay.ts'
import type { Picked, Place } from './lib/files.ts'
import Attachments from './lib/attachments.ts'
import Player from './lib/player.ts'
import type { Speaker } from './lib/player.ts'
import Recorder from './lib/recorder.ts'
import type { Mic } from './lib/recorder.ts'
import Voices from './lib/voices.ts'
import LinkedPhotos from './lib/linked-photos.ts'
import type { Chosen } from './lib/attachments.ts'
import Photos, { setAside } from './lib/photos.ts'
import Backups from './lib/backups.ts'
import BackupFolder from './lib/backup-folder.ts'
import type { BackupFolderJSON, Shelves } from './lib/backup-folder.ts'
import { portable, takeOver } from './lib/restore.ts'
import Logbook from './lib/logbook.ts'
import { shared } from './lib/shared.ts'
import {
  AndroidShelf,
  Downloads,
  Folder,
  Shelf,
  folderAt,
  free,
  pickedAt,
  pickedFrom
} from './lib/downloads.ts'
import Nearby, { identity, logSecret, sessionKeyPair } from './lib/nearby.ts'
import Profiling from './lib/profiling.ts'
import PublicProfiles from './lib/public-profiles.ts'
import { ircAddress, realname } from './lib/public-profile.ts'
import Updates, { sourceOf } from './lib/updates.ts'
import release from './lib/release.json' with { type: 'json' }
import type { Room } from './lib/rooms.ts'
import { displayName } from './lib/contacts.ts'
import Sharing, { roomGroup, roomSecret } from './lib/rooms.ts'
import Notes, { backedUp } from './lib/notes.ts'
import Secrets from './lib/secrets.ts'
import { NewerError, PICTURE, PICTURE_SIZE, isMachineKey } from './lib/profiles.ts'
import { WHOLE, WHOLE_MAX } from './lib/crop.ts'
import type { Square } from './lib/crop.ts'
import Watching, { placeRelays } from './lib/watching.ts'
import { georelays } from 'anypath/geohash'
import type { Georelay } from 'anypath/geohash'
import ws from 'bare-ws'
import crypto from 'hypercore-crypto'
import Irc, { ircLower } from './lib/irc.ts'
import { onNetwork, whichNetwork } from './lib/internet.ts'
import Store from './lib/store.ts'
import Starts from './lib/starts.ts'
import { clean } from './lib/saved.ts'
import Refusals from './lib/refusals.ts'
import { load as loadSetup, canConnect, machineLink } from './lib/setup.ts'
import Ui from './lib/ui/index.ts'
import look, { followSystem } from './lib/theme.ts'
import Cards from './lib/cards/pictures.ts'
import Lands from './lib/cards/lands.ts'
import { setLies } from './lib/cards/traits.ts'
import relief from './lib/relief.bin' with { type: 'binary' }
import { setHoldTouch, setKeepEdge, setPictures } from './lib/ui/kit.ts'
import connectRadio from './lib/radio.ts'
import connectSerial, { radioPorts } from './lib/serial.ts'
import type { RadioConnection } from './lib/radio.ts'
import RadioChoice, { connectChosen, fromBefore, radioActions } from './lib/radio-choice.ts'
import Turn from './lib/turn.ts'
import Link, { FatalError } from './lib/link.ts'
import type { Connection, Stopping } from './lib/link.ts'
import Presence from './lib/presence.ts'
import { answer, nearby as aroundNow, Refused } from './lib/capabilities.ts'
import type { Around as AroundHere } from './lib/capabilities.ts'
import CapabilityNews from './lib/capability-news.ts'
import MachinePictures from './lib/machine-pictures.ts'
import Steady from './lib/steady.ts'
import { wayState } from './lib/way-state.ts'
import type { Ways } from './lib/way-state.ts'
import Notifier, { notificationId } from './lib/notifier.ts'
import { rulesFor } from './lib/wake.ts'
import { qrFile } from './lib/qr-image.ts'
import { seedOf } from './lib/sigil.ts'
import appMenu from '#app-menu'
import nightPhone from '#night'
import pkg from './package.json' with { type: 'json' }
import Linker from './lib/linker.ts'
import Storage from './lib/storage.ts'
import Cleaner from './lib/cleaner.ts'
import Trimmer from './lib/trimmer.ts'
import { dropAside, dropDrawn } from './lib/leftovers.ts'
import { wanted as wantedBy } from './lib/wanted.ts'
import { VERSION as LINK_VERSION } from './lib/devices.ts'
import Waking from './lib/waking.ts'
import Machines from './lib/machines.ts'
import type { MachinesState, SenderPush } from './lib/machines.ts'
import type { Around } from './lib/hub.ts'
import type { Battery } from './lib/battery.ts'
import BatteryLog from './lib/battery-log.ts'
import Where from './lib/where.ts'
import { positionLink } from './lib/position.ts'
import type { Position } from './lib/position.ts'
import type { Spot } from './lib/where.ts'
import Pictures from './lib/pictures.ts'
import Previews from './lib/previews.ts'
import type { KeptPreview } from './lib/previews.ts'
import ServerChannels from './lib/server-channels.ts'
import Kept from './lib/kept.ts'
import Translator, { bulgarian, forModel } from './lib/translator.ts'
import { modelFiles, modelRecords, targets } from './lib/bergamot.ts'
import Languages from './lib/languages.ts'
import fetch from 'bare-fetch'
import type { Command, Contact, LinkKind, Message, RadioChannel, RadioState } from './lib/types.ts'
import { isPrivate, radioChannel } from './lib/psk.ts'
import { presetName, regionCode } from './lib/radio-words.ts'
import showCrash from './lib/crash.ts'
import plain from './lib/plain.ts'
import Log, { line } from './lib/log.ts'
import type { Entry } from './lib/log.ts'
import ErrorFile from './lib/error-file.ts'
import Towns from './lib/towns.ts'
import townList from './lib/towns.txt' with { type: 'binary' }
import Ground from './lib/ground.ts'
import GroundFile from './lib/ground-file.ts'
import letters from './lib/cards/letters.bin' with { type: 'binary' }
import outlines from './lib/outlines.bin' with { type: 'binary' }
import details from './lib/details.bin' with { type: 'binary' }
import Details from './lib/details.ts'
import Streets from './lib/streets.ts'
import { background, stopNotice } from './lib/background.ts'
import { isFault, lastExit } from './lib/last-exit.ts'
import Slept from './lib/slept.ts'
import Checks from './lib/checks.ts'
import { probe } from './lib/probe.ts'
import { listenFor } from './lib/listening.ts'
import type { KeepSetup } from './lib/keeping.ts'

const { Window, Clipboard, Appearance } = native

// Everything printed goes into the log too, readable and copyable in the app.
const log = new Log()
log.capture()
log.info('ekho starting on ' + Bare.platform + '-' + Bare.arch)

// Show any error on screen rather than closing: as a banner over the working
// app when it's up, as a screen of its own when the app itself is what failed.
let shownUi: Ui | null = null
// Profiles, started once the window shows (below); the card you hand over
// in person reads your name from it.
let profiling: Profiling | null = null
let sharing: Sharing | null = null
let backupFolder: BackupFolder | null = null
let trimmer: Trimmer | null = null
let shownWindow: InstanceType<typeof Window> | null = null

// The whole stack goes to the log; on screen, one plain line (lib/plain.ts).
function crash(err: unknown) {
  const message = err instanceof Error ? (err.stack ?? err.message) : String(err)
  log.error('uncaught:', message)
  try {
    shownUi!.showError(plain(err))
  } catch {
    showCrash(message, shownWindow)
  }
}

// Whole stacks in the log and errors.log: the default ten frames stop
// short of the app's own code behind a library's.
Error.stackTraceLimit = 50

Bare.on('uncaughtException', crash)
Bare.on('unhandledRejection', crash)

// Where state is kept: the app's private storage on Android, ~/.ekho elsewhere.
const DATA =
  Bare.platform === 'android'
    ? '/data/data/casa.cassidy.ekho/files'
    : path.join(os.homedir(), '.ekho')

// Warnings and errors also go to a file, with the run before's kept beside
// it, so a run that died can still be read after (the boot test reads it).
const errors = new ErrorFile(DATA)
log.on('entry', (entry: Entry) => {
  if (entry.level !== 'info') errors.add(line(entry))
})

// The run before's warnings and errors, in the log screen too, so a run that
// died can be read and copied in the app.
for (const entry of errors.before(40)) log.info('run before: ' + entry)

const store = new Store(path.join(DATA, 'state.json'))

// Each feature starts on its own: one that can't is off and said in a
// banner, and the rest of ekho runs (lib/starts.ts). ekho must never die on
// start; at worst one feature fails.
const starts = new Starts()
starts.on('failed', (name: string, error: string) => {
  log.error('start: ' + name + ': ' + error)
  shownUi?.showError(starts.message())
})

// First, while nothing yet needs a screen that isn't there.
//
// Links open in the browser, through our own addon for each platform
// (packages/), built for it alone. Elsewhere they're copied instead.
const openUrl: ((url: string) => void) | null = await starts.wait(
  'opening links',
  async () =>
    Bare.platform === 'android'
      ? (await import('bare-open-url-android')).default
      : Bare.platform === 'darwin'
        ? (await import('bare-open-url-darwin')).default
        : null,
  null
)

// A notification when a message is for you and ekho isn't in front, on
// Android and macOS. Each platform's is our own addon (packages/), built for
// it alone; the other platforms' builds defer it.
const notifications = await starts.wait(
  'notifications',
  async () =>
    Bare.platform === 'android'
      ? (await import('bare-notifications-android')).default
      : Bare.platform === 'darwin'
        ? (await import('bare-notifications-darwin')).default
        : null,
  null
)

// Where files are picked, read and saved: what a chat's photos show from.
const downloads = await starts.wait('files', saving)

// What plays voice notes, and the microphone where they're recorded
// (packages/bare-voice-*): nothing on Linux, where one is a file like any other.
const sound = await starts.wait('voice notes', hearing, null)

// A saved part that won't load: the file is copied aside first, so nothing
// is lost when that part starts empty and is saved again.
function part<T>(name: string, start: () => T, fallback: () => T): T {
  const made = starts.run(name, start, null)
  if (made !== null) return made
  starts.run('keeping ' + name + ' aside', () => store.keep(name.replace(/\W+/g, '-')), undefined)
  return fallback()
}

// A feature's handler that must not take the app down with it: what it
// throws is logged, and only that feature misses the event.
function guard(name: string, fn: () => void): void {
  try {
    fn()
  } catch (err) {
    log.warn(name + ': ' + (err instanceof Error ? err.message : String(err)))
  }
}

// A key saved as hex: 32 bytes, or it won't load.
function key(hex: unknown): Uint8Array {
  if (typeof hex !== 'string' || !/^[0-9a-f]{64}$/i.test(hex)) throw new Error('not a key')
  return b4a.from(hex, 'hex')
}

// A backup restored last run takes its place, before anything is read.
if (starts.run('restore', () => takeOver(DATA), false)) log.info('app: restored from a backup')

// A damaged file shouldn't stop the app: it's kept aside, and ekho starts
// fresh and says so.
const loaded: unknown = starts.run('saved state', () => store.load(), undefined)
// Parts of the wrong shape are dropped (the file kept aside first), so only
// their features start empty (lib/saved.ts).
const { state: saved, dropped } = clean(loaded)
if (dropped.length > 0) {
  store.keep('dropped')
  for (const name of dropped) {
    starts.run(
      'saved ' + name,
      () => {
        throw new Error('not in a shape ekho reads, kept aside, starting it empty')
      },
      null
    )
  }
}
// Whether there were chats that couldn't be read: their photos are kept.
let chatsLost =
  loaded === undefined ||
  store.damaged ||
  dropped.includes('messenger') ||
  dropped.includes('everything')
if (store.damaged) {
  starts.run(
    'saved state',
    () => {
      throw new Error('the file was damaged, kept aside, starting fresh')
    },
    null
  )
}

// How the user set ekho up: the paths on, the IRC server and login, the
// channels joined, and whether the radio's channels show. Nothing is joined
// that isn't in here (lib/setup.ts).
const setup = part(
  'settings',
  () => loadSetup(saved),
  () => loadSetup(null)
)
// Whether each link should be kept up: set by connecting or logging in,
// cleared by disconnecting or logging out. On start, and on coming back to
// the app, wanted links reconnect by themselves.
let wanted: { radio: boolean; irc: boolean } = {
  radio: saved?.wanted?.radio ?? false,
  irc: saved?.wanted?.irc ?? canConnect(setup)
}
// Set once the first-run page is done; until then ekho opens on it.
let onboarded: boolean = saved?.onboarded ?? false
// The radio's channels, as it last said.
let radioChannels: RadioChannel[] = []
// Linked to a phone, the channels are the phone's, as its feed last said:
// all the ones saved are kept, not only those this device joined itself.
const linkedAtStart = saved?.link?.version === LINK_VERSION && saved.link.hub !== null
// Which radio is this device's, once one was picked or connected.
const choice = new RadioChoice(
  saved?.radio ?? (linkedAtStart ? null : fromBefore(saved?.where?.own))
)
// While the user picks, a radio plugged in shows up too.
setInterval(() => {
  if (choice.asking) choice.plugged(radioPortsHere())
}, 3_000)
// Nostr: this install's own key, made once, and a carrier for the relays
// the user adds. A linked device has none: the phone's paths are its own.
const nostrSecret: Uint8Array = part(
  'nostr key',
  () => (saved?.nostr ? key(saved.nostr) : crypto.randomBytes(32)),
  () => crypto.randomBytes(32)
)
// Made once unlinked, at start or later.
const refusals = new Refusals(
  (url) => relaySockets.get(url),
  (url) => nostr?.up(url) === true
)
const makeNostr = () =>
  starts.run(
    'nostr',
    () => {
      const made = new NostrCarrier(nostrSecret, {
        state: saved?.nostrSeen ?? undefined,
        // Only who's let in (`Messenger._letsIn`).
        strangerLimit: 0,
        // One used only for a contact who asked for it (lib/only-relay.ts), or
        // for a machine that's on it.
        aside: (url) => !setup.relays.includes(url)
      })
      made.on('refused', ((url: string, reason: string, was: boolean) => {
        log.info('nostr: ' + url + ' won’t serve us: ' + reason)
        refusals.refused(url, was)
      }) as never)
      return made
    },
    null
  )
let nostr = linkedAtStart ? null : makeNostr()
// Profiles for anyone to see: yours once you turn it on, and those of people
// you haven't connected with.
const makePublics = () =>
  starts.run(
    'public profiles',
    () => {
      const server = () => setup.server.host
      // Nothing about someone kept to one relay goes to the others.
      const never = (key: string) => Boolean(messenger.contacts.byNostr(key)?.onlyRelay)
      const made = new PublicProfiles(nostrSecret, { saved: saved?.public ?? null, server, never })
      made.on('change', save)
      return made
    },
    null
  )
let publics = linkedAtStart ? null : makePublics()
// Whether there's a newer ekho, and what's new in this one. Where this copy
// came from is asked of Android further down.
const updates = starts.run(
  'updates',
  () =>
    new Updates(release, {
      saved: saved?.updates ?? null,
      fresh: !onboarded,
      source: Bare.platform === 'darwin' ? 'github' : null
    }),
  null
)
// The WebSockets open now (Nostr relays, ntfy servers), checked when the
// phone wakes from sleep, changes network, and now and then: one may have
// dropped with no word meanwhile, and would wait for messages that never come
// (lib/probe.ts).
const sockets = new Set<any>()
// Places' own, checked only when ekho is opened again: public chat, not
// worth waking for, but who's there is counted from them.
const placeSockets = new Set<any>()
function track(socket: any, among: Set<any> = sockets): any {
  among.add(socket)
  socket.on('close', () => among.delete(socket))
  return socket
}
function probeSockets(why: string, open = false): void {
  // ntfy takes a dropped topic up again only when asked.
  takeUpTopics()
  for (const socket of open ? [...sockets, ...placeSockets] : sockets) {
    probe(socket).then((alive) => {
      if (alive !== false) return
      log.info('app: a connection didn’t answer after ' + why + ', connecting again')
      takeUpTopics()
      retryRelays()
    })
  }
}
function takeUpTopics(): void {
  guard('ntfy: reconnect', () => {
    if (ntfy === null || linker.linked) return
    for (const url of setup.ntfy) ntfy.reconnect(url)
  })
}
// Relays that couldn't be reached try now rather than when their wait is over:
// asleep, a minute's wait takes many.
function retryRelays(): void {
  guard('nostr: again', () => {
    for (const link of relayLinks.values()) if (link.state === 'waiting') link.start()
  })
}
// Ticks often, so a short wake has time left to connect again.
const slept = new Slept({ every: 5_000 })
slept.on('woke', (ms: number) => {
  probeSockets(Math.round(ms / 60_000) + ' min asleep')
  retryRelays()
})
slept.start()
const checks = new Checks(whichNetwork)
checks.on('due', (why: string) => probeSockets(why))
checks.on('moved', () => retryRelays())
checks.start()

// ntfy: topics the user follows, subscribed over WebSocket and published
// to over HTTPS. A linked device has none of its own either.
// `state` is how far the last run read each server, so what was sent while
// ekho was closed comes in.
function inTime<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no answer')), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

async function post(url: string, text: string) {
  const res = await fetch(url, { method: 'POST', body: text })
  let id: string | null = null
  let time: number | null = null
  try {
    const sent = await res.json()
    id = sent.id ?? null
    time = sent.time ?? null
  } catch {}
  return { status: res.status, id, time }
}

const ntfyNet = {
  open(url: string) {
    const socket = track(new ws.Socket(url, { maxPayload: 65536 }))
    socket.on('error', (err: Error) => log.info('ntfy: ' + err.message))
    return socket
  },
  async publish(url: string, text: string) {
    // One that never answers would leave a message on its way for good.
    return inTime(post(url, text), 30_000)
  }
}
const makeNtfy = (state?: NtfyState) =>
  starts.run('ntfy', () => new NtfyCarrier(ntfyNet, { state }), null)
let ntfy = linkedAtStart ? null : makeNtfy(saved?.ntfySeen ?? undefined)
// Bitchat location channels: a key per place from this install's own seed,
// made once, shown under the IRC nick. A linked device has none of its own.
const geoSeed: Uint8Array = part(
  'places key',
  () => (saved?.geo ? key(saved.geo) : crypto.randomBytes(32)),
  () => crypto.randomBytes(32)
)
const makeGeo = () =>
  starts.run('places', () => new GeoCarrier(geoSeed, { nick: setup.nick || null }), null)
let geo = linkedAtStart ? null : makeGeo()
// Linked to a phone, the channels and topics are the phone's.
const savedChannels: string[] = (saved?.messenger?.contacts ?? [])
  .filter((c: { channel?: unknown; id?: unknown } | null) => c?.channel && typeof c.id === 'string')
  .map((c: { id: string }) => c.id)
const isUrl = (id: string) => /^https?:\/\//.test(id)
const isCell = (id: string) => id.startsWith('geo:')
// Places are named for their towns, from a list built into the app.
const towns = starts.run('town names', () => new Towns(townList), null)

// The map's coastlines and borders.
const ground = starts.run(
  'map',
  () => new GroundFile(new Ground(outlines, new Details(details)), path.join(DATA, 'map')),
  undefined
)

// Streets for a close look at it, from OpenStreetMap's, kept as they're seen.
const OPENFREEMAP = 'https://tiles.openfreemap.org/planet/latest'

// The middle of the biggest city is a tenth of this.
const MOST_STREETS = 4 * 1024 * 1024

async function getStreets(tile: string): Promise<Uint8Array | null> {
  const url = OPENFREEMAP + '/' + tile + '.pbf'
  const headers = { 'user-agent': 'ekho/' + pkg.version + ' (+https://github.com/Casaide/ekho)' }
  const res = await inTime<globalThis.Response>(fetch(url, { headers }), 15_000)
  // The middle of the sea has none.
  if (res.status === 204 || res.status === 404) return null
  if (!res.ok) throw new Error('streets: ' + res.status)
  if (Number(res.headers.get('content-length') ?? 0) > MOST_STREETS) {
    throw new Error('streets: too large')
  }
  const read = new Uint8Array(await inTime(res.arrayBuffer(), 15_000))
  // Packed, or with no length said, only now is it known.
  if (read.byteLength > MOST_STREETS) throw new Error('streets: too large')
  return read
}

const keptStreets = new Pictures(path.join(DATA, 'streets'), { max: 100 * 1024 * 1024 })

const streets = starts.run(
  'streets',
  () => new Streets(getStreets, keptStreets, { allowed: setup.streets }),
  null
)

// Until what was just written is on the screen, in milliseconds: Android draws
// it in one frame and scrolls down to it in the next.
const DRAWN = 60

const messengerOpts = {
  ...(nostr === null ? {} : { nostr }),
  ...(ntfy === null ? {} : { ntfy }),
  ...(geo === null ? {} : { geo }),
  ...(towns === null ? {} : { towns }),
  mesh: setup.mesh,
  hiddenRooms: setup.hiddenRooms,
  ircChannel: setup.meshChannel,
  ircServer: setup.server.host || null,
  ircChannels: linkedAtStart
    ? savedChannels.filter((id) => !isUrl(id) && !isCell(id))
    : setup.channels,
  topics: linkedAtStart ? savedChannels.filter(isUrl) : setup.ntfy,
  places: linkedAtStart ? savedChannels.filter(isCell).map((id) => id.slice(4)) : setup.places,
  pictures: new MachinePictures({
    dir: path.join(DATA, 'machine-pictures'),
    warn: (err) => log.warn('machine pictures: ' + err.message)
  }),
  // Sealing a message holds the screen for longer than a tap should take
  // (some 100 ms on a phone), so what you wrote is drawn first.
  later: (fn: () => void) => {
    // Counted from the end of this turn, once it's drawn, however long that
    // takes.
    if (shownUi?.visible === true) setImmediate(() => setTimeout(fn, DRAWN))
    else fn()
  }
}
// Who's in the places on the map, while it's open and the user asked for it.
const watching = new Watching(() => syncGeo())
const messenger = part(
  'messages and contacts',
  () => new Messenger({ ...messengerOpts, state: saved?.messenger ?? null, linked: linkedAtStart }),
  () => {
    chatsLost = true
    return new Messenger({ ...messengerOpts, state: null })
  }
)
// A dropped ntfy subscription is taken up again, asking for what it missed.
setInterval(() => {
  if (ntfy === null || linker.linked) return
  for (const url of setup.ntfy) ntfy.reconnect(url)
}, 30_000)
// Who's around on the radio and IRC, for the contacts screen.
const presence = new Presence(messenger.heard)
// Telling Boldly what happened, once it can ask (lib/capability-news.ts).
let capabilityNews: CapabilityNews | null = null
// Linked, as the phone last saw it, until it says again.
if (linkedAtStart && saved?.seen) presence.load(saved.seen)
// Our radio's names, to notice channel lines meant for us.
let radioNames: string[] = []
// Asked once for permission to notify; Android won't show the dialog often.
let askedNotifications: boolean = saved?.askedNotifications ?? false
// Asked once to run unrestricted by battery optimisation, on Android.
let askedUnrestricted: boolean = saved?.askedUnrestricted ?? false
// Woken while ekho is closed, on Android (set up below).
let waking: Waking | null = null
// The cards drawn for everyone, and the landscapes (lib/cards/).
const cards = new Cards(path.join(DATA, 'pictures'), letters, pkg.version)
setPictures(cards)
const lands = starts.run('card pictures', () => new Lands(relief, towns), null)
if (lands !== null) setLies((seed) => lands.of(seed))
// Someone's picture for a notification, or their card's, as wide as this.
const FACE = 54
function facePicture(contact: Contact): string | null {
  const mast = contact.machine !== null || contact.fleet !== null
  return shownUi?.picture(contact) ?? cards.small(seedOf(contact), FACE, FACE, mast, true)
}
async function loadSenders(): Promise<SenderPush> {
  const addon: any = await import('bare-unifiedpush-android')
  return addon.default
}
// Machines that message you, each at an address of its own from the phone's
// push app: the addon is loaded only once there's one (lib/machines.ts).
const makeMachines = (state: MachinesState | null) =>
  new Machines(messenger, {
    secret: nostrSecret,
    secretHex: b4a.toString(nostrSecret, 'hex'),
    ntfy: ntfyNet,
    post: fetch,
    load: Bare.platform === 'android' ? loadSenders : null,
    name: () => profiling?.profiles.mine?.name || setup.nick || 'ekho',
    notificationId: (contact) => notificationId(contact.id),
    // What came is deleted from the addon once saved, so for good.
    save: () => saveNow({ sync: true }),
    picture: (contact) => facePicture(contact),
    linked: () => linker.linked,
    nostr: () => setup.nostr,
    ownRelays: () => setup.relays,
    leaving: () => ['opening', 'ready'].includes(shownUi?.backups?.restoring ?? ''),
    state
  })
const machines = part(
  'machines',
  () => makeMachines(saved?.machines ?? null),
  () => starts.run('machines', () => makeMachines(null), null)
)
// Bulgarian messages in English, on this device, with Mozilla's model
// (Firefox Translations) fetched once and run by QVAC's translation addon,
// loaded only when turned on.
let translate: boolean = saved?.translate ?? false
// Where radios last said they were, for the map.
const where = part(
  'map',
  () => new Where(saved?.where ?? {}),
  () => new Where()
)
// By day, by night or as the phone is (lib/theme.ts): a device's own choice,
// never sent to linked devices.
let theme: string | undefined = saved?.theme
// Before the window has anything in it, only a phone can tell: found out after,
// every page would be drawn twice as ekho opens.
let windowed = false
const darkPhone = starts.run('dark or light', () => nightPhone(), false)
followSystem(() => (windowed ? Appearance.getColorScheme() === 'dark' : darkPhone))
// Developer options (the log): hidden until the app's name in settings is
// tapped seven times, and kept per device.
let developer: boolean = saved?.developer ?? false
// Ask for it: set where notifications exist, on Android.
let askToNotify = () => {}
// What keeps ekho running in the background, checked again whenever the
// setup is saved: set on Android, by the foreground service below.
let setupChanged = () => {}
// Stop that service for good, as ekho is about to close.
let endService = () => {}
// Play's own update prompt: set on Android, for a copy Play installed.
let playUpdate: { start(): void; finish(): void } | null = null

// Other devices linked to this one, or the one this is linked to: then that
// device holds the radio and IRC, and this one mirrors it (lib/linker.ts).
const linkerName =
  Bare.platform === 'darwin' ? 'mac' : Bare.platform === 'android' ? 'phone' : Bare.platform
// `--dht=49737` uses the DHT on that port of this computer instead of the
// public one, for trying things with nothing reaching the network.
const dhtArg = Bare.argv.map((a) => /^--dht=(\d+)$/.exec(a)).find((m) => m !== null)
const bootstrap = dhtArg ? [{ host: '127.0.0.1', port: Number(dhtArg[1]) }] : undefined
const linker = part(
  'linked devices',
  () =>
    new Linker(messenger, path.join(DATA, 'p2p'), saved?.link ?? null, {
      name: linkerName,
      bootstrap,
      save: (lasting) => saveNow({ sync: lasting })
    }),
  () =>
    new Linker(messenger, path.join(DATA, 'p2p'), null, {
      name: linkerName,
      bootstrap,
      save: (lasting) => saveNow({ sync: lasting })
    })
)

// Phones close by: conversations met in person as replicated logs (anypath's
// LogCarrier), in the linking store, carried over Bluetooth by ble-swarm
// while the user has it on. A linked device has none of its own; the
// phone's paths are its own. The identity key and the logs' secret come
// from one seed, made once; the key Bluetooth links with is new each run,
// and the identity is proved inside each link.
const bleSeed: Uint8Array = part(
  'bluetooth key',
  () => (saved?.ble ? key(saved.ble) : crypto.randomBytes(32)),
  () => crypto.randomBytes(32)
)
function logCarrier(state: unknown) {
  return new LogCarrier(linker.devices.store.namespace('logs'), logSecret(bleSeed), {
    state: state as never
  })
}
const makeLogs = () =>
  starts.run(
    'bluetooth chats',
    () =>
      part(
        'bluetooth chats',
        () => logCarrier(saved?.logs),
        () => logCarrier(undefined)
      ),
    null
  )
let logs = linkedAtStart ? null : makeLogs()
function useLogs() {
  if (logs === null) return
  const carrier = logs
  starts.run(
    'bluetooth chats',
    () => {
      messenger.setLogs(carrier)
      // A meeting cut short last run, or a contact deleted, leaves no logs.
      carrier.prune(messenger.conversations()).catch(noop)
    },
    undefined
  )
  // What the Bluetooth logs read, wrote and still wait on.
  carrier.on('update', () => save())
}
useLogs()
// The IRC account to put on the card: the one the server last logged us in
// to, else the nick, when there's a password. Without one the nick is
// anyone's.
let loggedIn: { server: string; account: string } | null = null
function login() {
  if (!setup.password || !setup.nick || !setup.server.host) return null
  const server = setup.server.host.toLowerCase()
  // Not logged in yet this run: the account last announced, for this
  // server and nick, so a restart doesn't announce a change that isn't one.
  const last = messenger.mine.irc
  const known = last !== null && last.server === server && last.nick === setup.nick
  const account = loggedIn?.server === server ? loggedIn.account : known ? last.account : setup.nick
  return { server, account, nick: setup.nick }
}
// Your keys, told to everyone you met when one changes (lib/keys.ts). A
// linked device leaves that to the phone it mirrors.
function tellKeys() {
  if (linker.linked) return
  messenger.setKeys({
    nostr: nostr === null ? null : { publicKey: nostr.publicKey, secretKey: nostrSecret },
    ble: identity(bleSeed),
    irc: login()
  })
}
starts.run('your keys for contacts', tellKeys, undefined)
// Contacts you agreed with to connect directly over the internet, and those
// connections: over the DHT linking uses too, on a key of their own. A
// linked device leaves both to its phone.
const agreements = starts.run(
  'direct connections',
  () =>
    new Agreements(messenger, bleSeed, b4a.toString(identity(bleSeed).publicKey, 'hex'), {
      generation: saved?.direct ?? 0,
      off: linkedAtStart
    }),
  null
)
// Contacts added by their Nostr key, until each has the other's. A linked device
// leaves it to its phone.
const added = starts.run(
  'adding people far away',
  () => new Added(messenger, { off: linkedAtStart }),
  null
)
// Contacts you keep to one relay with, so no other sees when you write. A
// linked device leaves it to its phone.
const onlyRelays = starts.run(
  'keeping to one relay',
  () =>
    new OnlyRelays(messenger, {
      relays: () => setup.relays,
      off: linkedAtStart
    }),
  null
)
// Which messages were read, told to those who have it on too. A linked device
// leaves it to its phone.
const reads = starts.run(
  'read marks',
  () => new Reads(messenger, { state: saved?.reads ?? null, off: linkedAtStart }),
  null
)
// Which messages came, told to the contacts who sent them over Nostr. A linked
// device leaves it to its phone.
const arrivals = starts.run(
  'delivery reports',
  () =>
    new Arrivals(messenger, { state: saved?.arrivals ?? null, off: linkedAtStart, save: allSaved }),
  null
)
if (onlyRelays !== null) {
  onlyRelays.oncheck = (urls) => {
    for (const url of urls) {
      const socket = relaySockets.get(url)
      if (socket !== undefined) probe(socket)
    }
  }
}
// The relays this device connects to: yours, and those kept to with someone.
function relaysWanted(): string[] {
  return relaysToUse(setup, messenger.contacts.all(), onboarded)
}
const direct =
  agreements === null
    ? null
    : starts.run(
        'direct connections',
        () =>
          new Direct(linker.devices, {
            people: () => ({ people: agreements.people(), pair: agreements.pair }),
            wanted: wantedDirect,
            busy: () => files?.moving === true
          }),
        null
      )
// The rooms you control: connected to while ekho is on screen.
const fleets = starts.run('controls', () => new Fleets(linker.devices, saved?.fleets ?? null), null)
// Who to connect to: whoever's chat is open, then those with messages
// waiting in their log.
// Files between contacts, once started below.
let files: Files | null = null
const fileRelay = new FileRelay({ up: (url) => nostr?.up(url) === true })
// Whether ekho is on screen, and what keeps it running when it isn't: the
// foreground service on Android, set further down.
let onScreen = true
let keptRunning = () => false
let asleep = false
let settlingLinker = false
function wantedDirect(): string[] {
  const open = shownUi?.reading ?? null
  const waiting = messenger.contacts
    .all()
    .filter((c) => c.direct?.on === true && messenger.waits(c))
    .map((c) => c.id)
  // Those with a file to go on with.
  waiting.push(...(files?.waiting() ?? []))
  return [...new Set(open === null ? waiting : [open, ...waiting])]
}
// Bluetooth needs this device to have it (Android, macOS), and logs to
// carry: none while linked.
let bt: any = null
let btState = 'off'
let nearby: Nearby | null = null
function makeNearby() {
  // Made once: a swarm whose nearby failed is kept, not made again.
  if (bt !== null) return
  if (logs === null || (Bare.platform !== 'android' && Bare.platform !== 'darwin')) return
  const carrier = logs
  const searching = starts.run(
    'bluetooth',
    () => new Searching(bluetooth, { limited: Bare.platform === 'android' }),
    null
  )
  if (searching === null) return
  bt = starts.run(
    'bluetooth',
    () =>
      new BluetoothSwarm({
        keyPair: sessionKeyPair(),
        topic: crypto.hash(b4a.from('ekho nearby')),
        backend: searching.backend,
        shouldConnect: () => nearby?.shouldConnect() ?? false
      }),
    null
  )
  if (bt === null) return
  const swarm = bt
  nearby = starts.run(
    'bluetooth',
    () =>
      new Nearby(swarm, carrier, identity(bleSeed), {
        known: (key) => messenger.contacts.byBle(key)?.saved === true,
        search: (on) => searching.search(on),
        missing: (linked) =>
          messenger.contacts
            .all()
            .some((c) => c.saved && c.ble.length > 0 && !c.ble.some((key) => linked.includes(key))),
        nostr: nostr === null ? null : nostrSecret,
        card: () => ({
          name: cardName(),
          node: messenger.node,
          nick: setup.nick || null,
          nostr: nostr?.publicKey ?? null,
          // Logged in, the nick is the account; without a password it's
          // anyone's.
          irc: login()
        })
      }),
    null
  )
  swarm.on('update', () => {
    shownUi?.schedule()
    if (swarm.state === btState) return
    log.info('bluetooth: ' + (btState = swarm.state))
    if (btState === 'on') nearby?.glance()
  })
}
makeNearby()
// So chats show which contacts are close by, and messages waiting for them
// go: a short search every few minutes, as searching all the time drains the
// battery.
setInterval(() => nearby?.glance(), 5 * 60_000)

// The name on your card for someone met in person: the one you gave your
// profile, else your radio's or your nick; with none, ekho and a few letters
// of this phone's key, so two people who never named themselves differ.
function cardName(): string {
  const mine = shownUi?.profiling?.profiles.mine?.name
  if (mine) return mine
  const radio = shownUi?.radioInfo.longName
  if (radio) return radio
  if (setup.nick) return setup.nick
  return 'ekho ' + b4a.toString(identity(bleSeed).publicKey, 'hex').slice(0, 4)
}

// Android asks the user before an app may find, link to or be found by
// phones close by (one "nearby devices" permission, three names). Asked
// before Bluetooth starts: started without it, the first advertise throws.
const NEARBY = [
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_ADVERTISE'
]

async function allowNearby(): Promise<boolean> {
  if (Bare.platform !== 'android') return true
  try {
    const permissions = (await import('bare-notifications-android')).default
    return permissions.allowed(NEARBY) || (await permissions.request(NEARBY))
  } catch (err) {
    log.warn('bluetooth: ' + (err as Error).message)
    return false
  }
}

// Started once allowed; refused, Bluetooth goes off and says why, in a line.
async function startBluetooth(): Promise<void> {
  if (bt === null || linker.linked) return
  if (!(await allowNearby())) {
    log.warn('bluetooth: nearby devices not allowed')
    setup.bluetooth = false
    save()
    shownUi?.showError('bluetooth is off. allow nearby devices for ekho in android settings.')
    shownUi?.render()
    return
  }
  if (setup.bluetooth) await bt.start()
}

// On the first run it waits for onboarding to finish, or for adding
// someone, so the permission is asked when it means something.
if (bt !== null && setup.bluetooth && onboarded) {
  startBluetooth().catch((err: Error) => log.warn('bluetooth: ' + err.message))
}

// Bitchat's own Bluetooth chat with everyone near (anypath's BitchatCarrier),
// off until the user turns it on. Its keys come from a seed of their own, made
// once: they're told to every phone near, so they can't be ekho's. On Android
// only so far.
const bitchatSeed: Uint8Array = part(
  'bitchat key',
  () => (saved?.bitchat ? key(saved.bitchat) : crypto.randomBytes(32)),
  () => crypto.randomBytes(32)
)
let bitchat: BitchatNear | null = null
function makeBitchat() {
  if (bitchat !== null || Bare.platform !== 'android') return
  bitchat = starts.run(
    'bitchat',
    () => {
      const carrier = part(
        'bitchat',
        () => new BitchatCarrier(bitchatSeed, { state: saved?.bitchatSeen ?? null }),
        () => new BitchatCarrier(bitchatSeed)
      )
      const near = new BitchatNear(carrier, new BitchatLinks(bluetooth))
      messenger.setBitchat(carrier, () => (setup.nostr ? nostrSecret : null))
      let state = near.state
      let met = ''
      near.on('update', () => {
        shownUi?.schedule()
        capabilityNews?.check()
        // Linked devices show who's near too.
        const now = meshed().join()
        if (now !== met) {
          met = now
          tellLinked()
        }
        if (near.state === state) return
        log.info('bitchat: ' + (state = near.state))
        // Kept running off screen while it's on.
        setupChanged()
      })
      near.on('warning', (err) => log.warn('bitchat: ' + (err as Error).message))
      return near
    },
    null
  )
}
if (!linkedAtStart) makeBitchat()
Bare.on('suspend', () => guard('bitchat', () => bitchat?.away(true)))
Bare.on('resume', () => guard('bitchat', () => bitchat?.away(false)))

// Started once Android's permission is given, as for phones close by.
async function startBitchat(): Promise<void> {
  if (bitchat === null || linker.linked) return
  messenger.openNear()
  if (!(await allowNearby())) {
    log.warn('bitchat: nearby devices not allowed')
    setBitchat(false)
    shownUi?.showError('bitchat is off. allow nearby devices for ekho in android settings.')
    return
  }
  // Turned off, or linked to a phone, while it was asked.
  if (!setup.bitchat || linker.linked) return
  try {
    callBitchat()
    bitchat.start()
  } catch (err) {
    log.warn('bitchat: ' + (err as Error).message)
    shownUi?.showError("bitchat couldn't start. turn it off and on.")
  }
}

function setBitchat(on: boolean) {
  setup.bitchat = on
  save()
  if (on) startBitchat().catch((err: Error) => log.warn('bitchat: ' + err.message))
  else {
    guard('bitchat', () => bitchat?.stop())
    messenger.closeNear()
  }
  shownUi?.render()
}

// The name others there may write you by.
function bitchatNames(): string[] {
  return bitchat?.active === true ? [bitchat.carrier.nick] : []
}

// Your name there: the one you gave it, else as you're known already.
function callBitchat() {
  if (bitchat === null) return
  bitchat.carrier.nick = setup.bitchatName || (shownUi?.nearName() ?? setup.nick) || 'ekho'
}

// One model per direction, each downloaded when first wanted.
// `--translations=<file>`: translations from a file instead of a model, for
// screenshots on any platform (scripts/demo-translations.json).
const demoArg = Bare.argv.map((a) => /^--translations=(.+)$/.exec(a)).find((m) => m !== null)
const demo: Record<string, string> | null = demoArg
  ? JSON.parse(b4a.toString(fs.readFileSync(demoArg[1])))
  : null

function translatorFor(from: string, to: string, opts = {}) {
  const translator = new Translator(
    (onprogress) =>
      demo !== null
        ? Promise.resolve({ model: '', srcVocab: '', dstVocab: '' })
        : modelFiles(from, to, path.join(DATA, 'models', from + '-' + to), { fetch, onprogress }),
    async (files) => {
      if (demo !== null) {
        return {
          runBatch: async (texts: string[]) => texts.map((t) => demo[t] ?? t),
          unload: async () => {}
        }
      }
      const { default: Nmt } = await import('@qvac/translation-nmtcpp')
      const model = new Nmt({
        files,
        params: { srcLang: from, dstLang: to },
        config: { modelType: Nmt.ModelTypes.Bergamot }
      })
      await model.load()
      return model
    },
    opts
  )
  translator.on('change', () => {
    const name = 'translate ' + from + '-' + to + ': '
    if (translator.state === 'failed') log.error(name + translator.error)
    else log.info(name + translator.state)
  })
  return translator
}
// Translations are kept between sessions, like previews, so each is done
// once. With the store closed (it couldn't open), only for this session.
const translations: Kept<string>[] = []
function keptTranslations(pair: string): Kept<string> | null {
  try {
    const kept = new Kept<string>(linker.devices.store.get({ name: 'translations-' + pair }))
    translations.push(kept)
    return kept
  } catch (err) {
    log.warn('translations ' + pair + ': not kept: ' + (err as Error).message)
    return null
  }
}
const translator = translatorFor('bg', 'en', {
  detect: bulgarian,
  prepare: forModel,
  kept: keptTranslations('bg-en')
})
// What you write, in the language you choose for a chat.
const languages = new Languages(
  (code) =>
    translatorFor('en', code, {
      kept: keptTranslations('en-' + code)
    }),
  { fetch: async () => (demo !== null ? [] : targets(await modelRecords(fetch), 'en')) }
)
// On Android and Apple Silicon Macs (the Mac build is Apple Silicon only, as
// QVAC's runtime comes per processor).
const translates = Bare.platform === 'android' || Bare.platform === 'darwin' || demo !== null
if (translates && (translate || demo !== null)) translator.start()

// Save a second after the last change, not on every message.
let timer: ReturnType<typeof setTimeout> | null = null
function save() {
  if (timer !== null) return
  timer = setTimeout(saveNow, 1000)
}

// Everything ekho keeps but profiles, rooms and files on their way.
function state() {
  return {
    messenger,
    setup,
    wanted,
    radio: choice,
    onboarded,
    // The open conversation too, to reopen on start.
    open: ui.reading,
    askedNotifications,
    askedUnrestricted,
    translate,
    theme,
    developer,
    cleared: ui.cleared,
    pinned: ui.pinned,
    writesIn: ui.writesIn,
    originals: ui.originals,
    voiceSpeed: ui.voiceSpeed,
    loadLinks: ui.loadLinks,
    networkIcons: ui.networkIcons,
    nameColors: ui.nameColors,
    // By this name since they became the default: `ticks` was saved off for everyone.
    words: !ui.ticks,
    offered: ui.offered?.on ?? saved?.offered ?? true,
    reads: reads ?? saved?.reads ?? null,
    arrivals: arrivals ?? saved?.arrivals ?? null,
    where,
    // What the screen shows as on, and the phone's status when linked to one.
    shown: ui.shown(),
    uncarded: [...previews.cleared],
    storage: ui.storage?.sizes ?? saved?.storage ?? null,
    phone: linker.linked ? ui.phoneNow() : null,
    seen: linker.linked ? presence.toJSON() : null,
    link: linker.devices.saved,
    nostr: b4a.toString(nostrSecret, 'hex'),
    // What relays already gave us, so a restart doesn't take it twice.
    nostrSeen: nostr?.toJSON() ?? saved?.nostrSeen ?? null,
    public: publics ?? saved?.public ?? null,
    updates: updates ?? saved?.updates ?? null,
    // How far each ntfy server was read. Linked, the phone reads them.
    ntfySeen: ntfy?.toJSON() ?? (linkedAtStart ? null : saved?.ntfySeen) ?? null,
    geo: b4a.toString(geoSeed, 'hex'),
    ble: b4a.toString(bleSeed, 'hex'),
    bitchat: b4a.toString(bitchatSeed, 'hex'),
    bitchatSeen: bitchat?.carrier.toJSON() ?? saved?.bitchatSeen ?? null,
    logs: logs?.toJSON(),
    direct: agreements?.generation ?? saved?.direct ?? 0,
    wakeups: waking?.state ?? saved?.wakeups ?? null,
    machines: machines?.toJSON() ?? saved?.machines ?? null,
    backups: backupFolder ?? saved?.backups ?? null,
    trimmer: trimmer ?? saved?.trimmer ?? null,
    fleets: fleets === null ? (saved?.fleets ?? null) : fleets.toJSON()
  }
}

// At once, when ekho is paused or closing too.
// False if it couldn't be.
// `sync`: on the disk for good once this returns, even if the battery goes.
function saveNow(opts: { sync?: boolean } = {}): boolean {
  if (timer !== null) clearTimeout(timer)
  timer = null
  setupChanged()
  try {
    store.save(state(), opts)
    return true
  } catch (err) {
    console.error('save:', (err as Error).message)
    return false
  }
}

// What came is on the disk for good, even if the battery goes: someone is told.
function allSaved(): boolean {
  return saveNow({ sync: true })
}

messenger.on('message', save)
messenger.saving = () => guard('messages', () => void saveNow({ sync: true }))
// What was just written is kept before it's sent, which may take longer than
// ekho has left.
function saveAndSend(): void {
  saveNow()
  if (!messenger.unsent) return
  guard('messages', () => messenger.sendNow())
  saveNow()
}
Bare.on('suspend', saveAndSend)
// Each on its own as ekho ends (guard): one that throws would stop the rest,
// the last of which ekho can't end without.
Bare.on('exit', () => {
  // A command still waiting says it may have run, while it can be kept.
  guard('controls', () => fleets?.onScreen(false))
  guard('save', saveAndSend)
})
messenger.on('update', save)
messenger.on('contacts', save)
messenger.on('read', save)
// A topic nothing came on yet has its start saved too, or what's sent once
// ekho is closed would look older than following it.
ntfy?.on('update', save)

let irc: Irc | null = null
// Set by the register button, for the next IRC attempt only.
let registering = false

// The IRC login, for a linked device that runs IRC itself (lib/keeping.ts).
function keepSetup(): KeepSetup {
  return {
    on: wanted.irc && canConnect(setup),
    server: setup.server,
    nick: setup.nick,
    password: setup.password,
    channels: setup.channels,
    ...(ircRealname() === undefined ? {} : { realname: ircRealname() })
  }
}

// The real name to go by on IRC while your profile is public: the key to it.
function ircRealname(): string | undefined {
  return publics !== null && setup.publicProfile && setup.nostr
    ? realname(publics.publicKey)
    : undefined
}

// Your profile for everyone, as it is now, or taken down. What isn't known,
// as with profiles off this run, is left as it was.
function tellPublic(): void {
  if (publics === null || linker.linked) return
  if (!setup.publicProfile) return publics.publish(null)
  const mine = profiling?.profiles.mine ?? null
  if (mine === null) return
  const { name, about, picture } = mine
  const irc =
    wanted.irc && canConnect(setup) ? [ircAddress(ircLower(setup.nick), setup.server.host)] : []
  publics.publish({ name, about, picture, irc })
}

// Your real name on IRC, changed at once: by connecting again where the
// server takes it no other way. One still connecting is told once it's on.
function tellRealname(): void {
  const real = ircRealname() ?? setup.nick
  if (irc !== null && irc.realname !== real && !irc.goBy(real)) {
    ircLink.stop()
    ircTurn.now()
  }
  linker.keep(keepSetup())
}

// What the app does with an IRC client's events.
function wireIrc(current: Irc): void {
  current.on('login', (account: string) => {
    log.info('irc: logged in to account ' + account)
    loggedIn = { server: setup.server.host.toLowerCase(), account }
    tellKeys()
  })
  current.on('nick', (nick: string) => {
    log.info('irc: now ' + nick)
    ui.render()
  })
  current.on('notice', (n: { from: string; text: string }) => {
    if (n.from === 'NickServ') ui.setIrcNotice(n.text)
  })
  // Who's in our channels, for the contacts screen.
  current.on('ready', () => (presence.self.nick = current.nick))
  current.on('nick', (nick: string) => (presence.self.nick = nick))
  current.on('names', (channel: string, nicks: string[]) => presence.names(channel, nicks))
  current.on('join', (e: { nick: string; channel: string }) => presence.joined(e.channel, e.nick))
  current.on('part', (e: { nick: string; channel: string }) => presence.parted(e.channel, e.nick))
  current.on('quit', (e: { nick: string }) => presence.quit(e.nick))
  current.on('rename', (e: { from: string; to: string }) => {
    // First, while the old nick is still known.
    if (e.from && e.to) publics?.renamed(e.from, e.to)
    presence.renamed(e.from, e.to)
  })
  // Whose public profile is whose. Channels with more people than this aren't
  // asked for them all.
  const several = 200
  current.on('names', (channel: string, nicks: string[]) => {
    if (publics !== null && setup.nostr && nicks.length <= several) current.who(channel)
  })
  current.on('realname', (e: { nick: string; realname: string }) => {
    publics?.seen(e.nick, e.realname)
  })
  current.on('close', () => publics?.forgetNicks())
  // Most often back in a moment (whoIsOnIrc).
  current.on('close', () => presence.dropIrc())
  current.on('channels', (list: { name: string; users: number; topic: string }[]) => {
    // Late, from a connection given up.
    if (current !== irc) return
    log.info('irc: ' + list.length + ' channels on the server')
    serverChannels.heard(list)
  })
  current.on('close', () => serverChannels.dropped())
  current.on('close', () => log.warn('irc: connection closed'))
}

// The channels on the server, whoever is logged in to it.
const serverChannels = new ServerChannels({
  irc: () => irc,
  remote: () =>
    (messenger.paths.carriers.find(
      (c) => c.name !== 'irc' && (c as { network?: string }).network === 'irc' && c.live()
    ) as never) ?? null,
  phone: () => (linker.linked ? () => messenger.relay!({ type: 'channels' }) : null)
})
serverChannels.on('change', () => {
  ui.setServerChannels(serverChannels.list, serverChannels.state)
  tellLinked()
})

// Open one IRC connection, for the IRC link: resolves once the server has
// let us in, rejects with a FatalError for what only the user can fix.
function openIrc(detail: (text: string) => void): Promise<Irc> {
  const register = registering
  registering = false

  const { host, port } = setup.server
  const socket = setup.server.tls ? tls.connect({ host, port }) : tcp.createConnection(port, host)
  const current = new Irc(socket as never, {
    nick: setup.nick,
    password: setup.password || null,
    channels: setup.channels,
    realname: ircRealname(),
    // A linked device holding the nick holds it for us all: never kick it.
    reclaim: () => !linker.runsIrc()
  })

  log.info(
    'irc: connecting to ' +
      host +
      ':' +
      port +
      (setup.server.tls ? ' (tls)' : '') +
      ' as ' +
      setup.nick
  )
  detail('connecting to ' + host + ' as ' + setup.nick)

  // Every line the server sends, so the log reads like a terminal. Lines we
  // send aren't logged, as they carry the password.
  // Nor who's in a channel by real name, a line each.
  current.on('line', (line: string) => {
    if (!/^:\S+ 352 /.test(line)) log.info('irc <', line)
  })
  current.on('reclaim', (account: string) => {
    log.warn('irc: ' + account + ' is held by an old connection; reclaiming it')
    detail(account + ' is held by an old connection, reclaiming it')
  })
  wireIrc(current)

  return new Promise((resolve, reject) => {
    const give = (err: Error) => {
      current.removeAllListeners('ready')
      current.quit()
      socket.destroy()
      reject(err)
    }

    current.on('error', (err: Error & { code?: string }) => {
      // Held by a linked device, most likely: no fault, and nothing to do.
      if (!current.ready && err.code === 'NICK_IN_USE' && linker.runsIrc()) {
        log.info('irc: ' + setup.nick + ' is in use, by a device linked to this one it seems')
        give(new Error(setup.nick + ' is held elsewhere'))
        return ircTurn.refused(
          setup.nick + ' is in use by another of your devices. trying again in a minute'
        )
      }
      log.error('irc:', err)
      if (current.ready) return
      if (err.code === 'LOGIN_FAILED') return give(new FatalError('wrong nick or password'))
      if (err.code === 'NICK_IN_USE') {
        return give(new FatalError(setup.nick + ' is in use, and no password to reclaim it'))
      }
      give(err)
    })
    current.once('close', () => {
      if (!current.ready) reject(new Error('the server closed the connection'))
    })
    current.once('ready', () => {
      irc = current
      messenger.setIrc(current)
      // Changed while it was connecting.
      if (current.realname !== (ircRealname() ?? setup.nick)) setTimeout(tellRealname, 0)
      if (register) current.register()
      serverChannels.ask()
      resolve(current)
    })

    current.connect()
  })
}

// The first retry is immediate: a drop is most often found on coming back to
// the app, when the server has given up on us meanwhile.
const ircLink = new Link('irc', openIrc, { retry: [0, 5_000, 15_000, 60_000] })
// Ours waits to hear from a linked device that runs IRC before taking the
// nick, so a restart doesn't fight it.
// Long after launch, as finding a linked device takes a while; short after it drops.
const ircTurn = new Turn(ircLink, {
  elsewhere: () => linker.remoteIrc(),
  others: () => linker.runsIrc()
})
ircLink.on('change', () => {
  log.info('irc: ' + ircLink.state + (ircLink.detail ? ' · ' + ircLink.detail : ''))
  if (ircLink.state !== 'on') irc = null
  settled()
})

// The ways to send or be seen, and close by.
const WAYS = ['lora', 'irc', 'nostr', 'geo', 'ntfy', 'near', 'bitchat']

// A phone says who's around at most every 15 seconds (lib/hub.ts), so a
// linked device gives each way longer.
function graceOf(linked: boolean): number {
  return linked ? 25_000 : 10_000
}

// Dots and the status line show what was last known until it's sure
// (lib/steady.ts), here from before the restart to begin with.
const steady = new Steady({
  state: (way) => wayState(way, ways()),
  shown: saved?.shown ?? [],
  // One look for phones close by takes 10 seconds, and linking a few more.
  graces: { near: 25_000 },
  grace: graceOf(linkedAtStart),
  ways: [...WAYS, 'log', 'phone']
})
steady.on('change', () => settled())
messenger.coming = () => WAYS.filter((way) => steady.coming(way))
let comingTold = ''

function ways(): Ways {
  return {
    phone: linker.linked
      ? {
          online: linker.online,
          coming: messenger.remote === null ? null : (messenger.remote.coming ?? [])
        }
      : null,
    lora: { link: radioLink, here: messenger.radio !== null, asking: choice.asking },
    irc: { link: ircLink, up: messenger.ircUp(), waiting: ircTurn.waiting },
    nostr: { up: nostr?.live() === true, links: relayLinks.values() },
    geo: { up: geo?.live() === true, links: geoLinks.values() },
    ntfy: { up: ntfy?.live() === true, wanted: ntfy !== null && setup.ntfy.length > 0 },
    near: {
      on: setup.bluetooth || (agreements !== null && agreements.people().length > 0),
      starting: setup.bluetooth && btState === 'starting'
    },
    bitchat: {
      up: bitchat?.carrier.live() === true,
      starting: bitchat?.state === 'starting'
    }
  }
}

// How a connection stands changed, or what was held may have to go.
function settled() {
  steady.check()
  whoIsOnIrc()
  if (linker.linked) return
  // Linked devices hold what this one does.
  const coming = messenger.coming().join()
  if (coming === comingTold) return
  comingTold = coming
  messenger.emit('status')
}

// Who's in our channels: as ours says once it's on, else as the device
// holding the nick for us does. With neither, whoever was there stays until
// it's sure IRC isn't coming back.
function whoIsOnIrc() {
  if (linker.linked) return
  const own = messenger.irc?.ready === true
  const remote = messenger.paths.carriers.find(
    (c) => c.name !== 'irc' && (c as { network?: string }).network === 'irc' && c.live()
  )
  if (!own && remote !== undefined) return presence.carried(remote.peers())
  if (steady.unsure('irc')) {
    if (!own) presence.dropIrc()
  } else if (own) presence.settleIrc()
  else presence.carried([])
}

// Open the radio, for the radio link.
// Ports a radio plugged in over USB could be on, on a desktop.
function radioPortsHere(): string[] {
  if (Bare.platform !== 'darwin' && Bare.platform !== 'linux') return []
  try {
    return radioPorts(fs.readdirSync('/dev') as string[], Bare.platform)
  } catch {
    return []
  }
}

// The radio chosen, over USB or Bluetooth (lib/radio-choice.ts).
function connectAny(
  onstatus: (status: string) => void,
  stopping: Stopping
): Promise<RadioConnection> {
  const onlog = (line: string) => log.info('radio:', line)
  return connectChosen(choice, {
    ports: radioPortsHere(),
    stopping,
    onlog,
    usb(port, node) {
      onstatus('found a radio on usb')
      return import('bare-serialport').then(({ default: SerialPort }) =>
        connectSerial(port, (path, opts) => new SerialPort(path, opts), {
          onstatus,
          stopping,
          node
        })
      )
    },
    // Asked first; refused, connecting fails and says how to allow it.
    bluetooth: () => allowNearby().then(() => connectRadio(choice, { onstatus, stopping, onlog }))
  })
}

function openRadio(detail: (text: string) => void, stopping: Stopping): Promise<RadioConnection> {
  detail('looking for ' + (choice.chosen?.name ?? 'your radio') + ': keep it close and on')
  return connectAny((status) => {
    log.info('radio:', status)
    detail(status)
  }, stopping).then((connection) => {
    const client = connection.client
    const state = client as unknown as RadioState
    messenger.node = client.id
    messenger.setRadio(client)
    log.info('radio: connected as', client.id)

    // What the radio knows: its channels, paired with IRC ones by name;
    // the nodes it has heard of, by name, for contacts; and itself.
    const readChannels = () => {
      const channels = [...state.channels.values()]
      radioChannels = channels.map(radioChannel)
      messenger.setRadioChannels(radioChannels)
      guard('rooms', () => shareRooms(channels))
    }
    readChannels()
    // One added or taken off, here or by another app.
    client.on('channels', () =>
      guard('radio channels', () => {
        readChannels()
        ui.setRadioInfo({ ...ui.radioInfo, channels: radioChannels })
        tellLinked()
        save()
      })
    )
    presence.self.node = client.id
    where.own = client.id
    const nodes = [...state.nodes.values()].map(nodeOf)
    messenger.nameRadios(nodes)
    for (const node of nodes) presence.node(node)
    client.on('node', (heard: { num: number; user: any }) => {
      const node = nodeOf(heard)
      messenger.nameRadios([node])
      presence.node(node)
    })

    const logBattery = (battery: Battery) => {
      const line = batteryLog.line(battery)
      if (line !== null) log.info('radio: ' + line)
    }
    ui.setBattery(state.battery)
    if (state.battery !== null) logBattery(state.battery)
    // Where the radios in its list are, and each one heard after.
    for (const [id, spot] of state.spots) where.set(id, spot)
    client.on('spot', (id: string, spot: Spot) => where.set(id, spot))
    client.on('battery', (battery: Battery) => {
      logBattery(battery)
      ui.setBattery(battery)
      tellLinked()
      capabilityNews?.check()
    })

    const self = state.nodes.get(state.nodeNum)?.user ?? null
    choice.connected({
      node: client.id,
      name: self?.longName ?? null,
      ble: connection.ble,
      via: connection.via
    })
    const readSettings = () => {
      const { settings } = client
      const longName = settings?.longName || self?.longName || null
      const shortName = settings?.shortName || self?.shortName || null
      radioNames = [longName, shortName].filter((n): n is string => n !== null)
      ui.setRadioInfo({
        longName,
        shortName,
        region: settings?.region ? regionCode(settings.region) : null,
        preset: settings ? presetName(settings.preset) : null,
        channels: radioChannels
      })
    }
    readSettings()
    client.on('settings', () => guard('radio settings', readSettings))
    guard('radio setup', () => ui.radioSetup.connected(client))
    // The name for Bitchat too, with no other given.
    guard('bitchat', callBitchat)
    log.info(
      'radio: channels ' +
        radioChannels
          .filter((c) => c.role !== 0)
          .map((c) => c.index + ':' + (c.name || 'primary'))
          .join(', ')
    )
    return connection
  })
}

// A node from the radio's list, with its names, as presence keeps it.
function nodeOf(node: {
  num: number
  user: { longName: string | null; shortName: string | null } | null
}) {
  return {
    id: '!' + node.num.toString(16).padStart(8, '0'),
    longName: node.user?.longName ?? null,
    shortName: node.user?.shortName ?? null
  }
}

// Kept from one connection to the next, so a drain is counted across them.
const batteryLog = new BatteryLog()
const radioLink = new Link('radio', openRadio)
choice.on('change', () => {
  save()
  ui.schedule()
})
// The screen follows both links by itself (lib/ui/index.ts).
radioLink.on('change', () => {
  log.info('radio: ' + radioLink.state + (radioLink.detail ? ' · ' + radioLink.detail : ''))
  settled()
  // Linked, it's the phone's radio's that shows.
  if (radioLink.state !== 'on' && radioLink.state !== 'connecting' && !linker.linked) {
    ui.setBattery(null)
  }
})
// Positions and telemetry mark nodes heard without a message to save on, and
// an update ends ekho without an exit: save the heard times once a minute
// while the radio is up, so a restart finds them.
setInterval(() => {
  if (radioLink.state === 'on') save()
}, 60_000)

function want(link: 'radio' | 'irc', on: boolean) {
  wanted = { ...wanted, [link]: on }
  save()
}

// Android pauses the app when it leaves the screen. IRC stays connected
// through it: the system keeps the connection and buffers what the server
// sends, so a short pause loses nothing, and IRC has no history to fetch
// it back from. On return a PING checks the server is still there; if it gave
// up on us meanwhile, IRC reconnects at once, reclaiming the nick. The radio's
// Bluetooth link outlives a pause too, and the radio queues what arrives.
// Lines that waited while the phone slept arrive together once it wakes:
// never judged as someone writing fast (lib/spam.ts).
setInterval(() => messenger.shield.tick(), 5_000)
setInterval(() => messenger.checkHeard(), 5_000)

Bare.on('suspend', () => {
  log.info('app: paused')
  nearby?.away(true)
  direct?.away(true)
  ui.setVisible(false)
})
Bare.on('resume', () => {
  log.info('app: back')
  nearby?.away(false)
  direct?.away(false)
  // Whoever has a file for us, or waits for one, hears we're here.
  guard('files', () => files?.again())
  steady.again()
  ui.setVisible(true)
  if (irc === null) return
  irc
    .probe()
    .then((alive) =>
      log.info('irc: ' + (alive ? 'still connected' : 'gone while paused, reconnecting'))
    )
})
Bare.on('exit', () => guard('irc', () => irc?.quit('closed')))

// Linked: asked of the phone, which does it; its feed brings the result.
function ask(command: Command): void {
  messenger.relay!(command)
}

const pictures = new Pictures(path.join(DATA, 'previews'))
pictures.trim().catch((err: Error) => log.warn('previews: ' + err.message))

// Kept between sessions in a Hyperbee of their own, beside the linking cores.
const previews = new Previews(fetch, {
  kept: new Kept<KeptPreview>(linker.devices.store.get({ name: 'previews' })),
  save: (name, bytes) => pictures.save(name, bytes),
  read: (name) => pictures.read(name),
  cleared: saved?.uncarded ?? []
})
previews.on('cleared', () => save())

// What a tap opened ekho for: a link, or a notification from while it was
// closed. Known before anything is drawn, so ekho starts in that chat rather
// than swap to it.
const CHAT_LINK = 'anypath://chat/'
let opener: string | null = null
let tapped: number | null = null
if (Bare.platform === 'android') {
  guard('opening a link', () => (opener = heldLink()))
  guard('notifications: opened', () => (tapped = tappedNote()))
}
// The link that opened ekho since last asked, once.
function heldLink(): string | null {
  return (openUrl as unknown as { opened: () => string | null } | null)?.opened() ?? null
}
function tappedNote(): number | null {
  return (notifications as unknown as { opened: () => number | null } | null)?.opened() ?? null
}
// Whose chat a notification told while ekho was closed leads to: a machine's,
// or a contact's over Nostr.
function chatOf(url: string): Contact | null {
  const key = url.slice(CHAT_LINK.length)
  const { contacts } = messenger
  return (
    contacts.byMachine(key) ??
    contacts.byNostr(key) ??
    contacts.byFar(key) ??
    // One in the menu under ekho's icon, by its id.
    contacts.all().find((c) => encodeURIComponent(c.id) === key) ??
    null
  )
}
// The chat ekho starts in: the one tapped, or the one last open.
function startsIn(): Contact | null {
  if (!onboarded) return null
  if (opener?.startsWith(CHAT_LINK)) {
    const contact = chatOf(opener)
    // Not here yet, as on a linked device: once linking says who's who.
    if (contact === null) return null
    opener = null
    return contact
  }
  if (opener !== null) return null
  if (tapped !== null) {
    const contact = messenger.contacts.all().find((c) => notificationId(c.id) === tapped) ?? null
    // A room opens on its controls, which aren't here yet.
    if (contact === null || contact.fleet !== null) return null
    tapped = null
    return contact
  }
  return saved?.open ? messenger.contacts.get(saved.open) : null
}

// `--size=390x844` opens the window at that size, for screenshots at phone
// size on a desktop.
const sized = Bare.argv.map((a) => /^--size=(\d+)x(\d+)$/.exec(a)).find((m) => m !== null)
const window = sized ? new Window(Number(sized[1]), Number(sized[2])) : new Window(1100, 720)

// The icons in the phone's own bars, once there's what changes them.
let bars: (night: boolean) => void = () => {}
const ui = new Ui(
  messenger,
  {
    ...radioActions(choice, radioLink, {
      get: () => wanted.radio,
      set: (on) => want('radio', on)
    }),

    toggleTranslate() {
      translate = translator.state === 'off' || translator.state === 'failed'
      if (translate) translator.start()
      else translator.stop()
      save()
    },

    toggleChannel(name: string) {
      // Linked: the phone joins or leaves, and its feed says so.
      if (linker.linked) {
        messenger.relay!({ type: 'channel', name, join: messenger.contacts.get(name) === null })
        return
      }
      if (setup.channels.includes(name)) {
        setup.channels = setup.channels.filter((c) => c !== name)
        irc?.part(name)
        // The mesh channel stays while the radio's channels show.
        if (messenger.channel?.id !== name) messenger.removeChannel(name)
        log.info('irc: left ' + name)
      } else {
        setup.channels = [...setup.channels, name]
        irc?.join(name)
        messenger.addChannel(name)
        log.info('irc: joined ' + name)
      }
      save()
      linker.keep(keepSetup())
      ui.schedule()
    },

    listChannels() {
      serverChannels.ask()
    },

    openLink(keeper = false) {
      linker.open({ keeper })
    },

    closeLink() {
      linker.close()
    },

    joinLink(code: string) {
      log.info('link: linking to a phone')
      linker.join(code)
    },

    unlink() {
      log.info('link: unlinked')
      linker.unlink()
    },

    forgetDevice(name: string) {
      linker.forget(name)
    },

    pushOn() {
      void waking?.turnOn()
    },
    usePushApp(id: string) {
      void waking?.use(id)
    },
    pushOff() {
      waking?.turnOff()
    },
    // The picker is our own addon per platform (packages/), loaded only
    // when asked, so a broken one can never stop ekho starting.
    async pickPicture() {
      const pick = await picker()
      return pick({ size: WHOLE, max: WHOLE_MAX })
    },
    async cropPicture(picture: Uint8Array, square: Square) {
      const pick = await picker()
      return pick.crop(picture, square, { size: PICTURE_SIZE, max: PICTURE })
    },
    openUrl(url: string) {
      if (openUrl === null) {
        Clipboard.setString(url)
        log.info('app: no browser to open links here; copied ' + url)
        return
      }
      try {
        openUrl(url)
      } catch (err) {
        log.warn('app: could not open ' + url + ': ' + (err as Error).message)
      }
    },

    phoneSettings:
      Bare.platform === 'android' && openUrl !== null
        ? (page: string) => {
            try {
              openUrl('settings:' + page)
            } catch (err) {
              log.warn('app: could not open settings: ' + (err as Error).message)
            }
          }
        : null,

    openMaps(position: Position) {
      if (Bare.platform === 'android' && openUrl !== null) {
        const at = position.lat + ',' + position.lon
        try {
          return openUrl('geo:' + at + '?q=' + at)
        } catch {
          // No maps app: in the browser.
        }
      }
      this.openUrl(positionLink(position))
    },

    update() {
      const url = updates?.url ?? null
      if (url !== null) return this.openUrl(url)
      const ready = updates?.out?.kind === 'ready'
      // Play closes ekho for it.
      if (ready) saveNow({ sync: true })
      guard('updates', () => (ready ? playUpdate?.finish() : playUpdate?.start()))
    },

    finishOnboarding() {
      onboarded = true
      saveNow()
      syncRelays()
      askToNotify()
      if (setup.bluetooth) {
        startBluetooth().catch((err: Error) => log.warn('bluetooth: ' + err.message))
      }
      if (setup.bitchat) setBitchat(true)
    },

    connectIrc({ server, nick, password, register }) {
      if (server.host !== setup.server.host) serverChannels.reset()
      setup.server = server
      messenger.ircServer = server.host.toLowerCase() || null
      setup.nick = nick
      if (geo !== null) geo.nick = nick || null
      callBitchat()
      setup.password = password
      registering = register
      want('irc', true)
      tellPublic()
      // New details: close what's open and start over with them, here or on
      // the linked device that holds the nick.
      ircLink.stop()
      ircTurn.now()
      linker.keep(keepSetup())
    },

    followTopic(url: string) {
      if (setup.ntfy.includes(url)) return
      if (linker.linked) return ask({ type: 'topic', url, follow: true })
      // Followed first: if it can't be, it isn't saved either.
      messenger.followTopic(url)
      setup.ntfy = [...setup.ntfy, url]
      save()
      ui.render()
    },

    followPlace(cell: string, name?: string) {
      if (setup.places.includes(cell)) return
      if (linker.linked) return ask({ type: 'place', cell, follow: true, name: name ?? null })
      messenger.followPlace(cell, name)
      setup.places = [...setup.places, cell]
      syncGeo()
      save()
      ui.render()
    },

    unfollowPlace(cell: string) {
      if (linker.linked) return ask({ type: 'place', cell, follow: false, name: null })
      setup.places = setup.places.filter((c) => c !== cell)
      messenger.unfollowPlace(cell)
      syncGeo()
      save()
      ui.render()
    },

    linkPlace(channel: string, cell: string) {
      if (linker.linked) return ask({ type: 'link', channel, cell, link: true })
      messenger.linkPlace(messenger.contacts.get(channel)!, cell)
      save()
      ui.render()
    },

    unlinkPlace(channel: string, cell: string) {
      if (linker.linked) return ask({ type: 'link', channel, cell, link: false })
      messenger.unlinkPlace(messenger.contacts.get(channel)!, cell)
      save()
      ui.render()
    },

    keepApart(cell: string) {
      messenger.keepApart(cell)
      ui.render()
    },

    unfollowTopic(url: string) {
      if (linker.linked) return ask({ type: 'topic', url, follow: false })
      setup.ntfy = setup.ntfy.filter((t) => t !== url)
      messenger.unfollowTopic(url)
      save()
      ui.render()
    },

    addRelay: useRelay,
    copyNotes,
    cover,

    removeRelay(url: string) {
      guard('public profile', () => publics?.leave(url))
      setup.relays = setup.relays.filter((r) => r !== url)
      // Notes copied there stay meant for it: they go on once it's back, and
      // their page says so meanwhile.
      // Nobody can be kept to one that's gone. Said while it's still there.
      onlyRelays?.drop(url)
      messenger.dropPictures(url)
      // One a machine is on is connected to again, for that alone.
      relayLinks.get(url)?.stop()
      relayLinks.delete(url)
      syncRelays()
      syncGeo()
      save()
      ui.render()
    },

    wore(night) {
      bars(night)
    },

    logOutIrc() {
      want('irc', false)
      ircTurn.want(false)
      // A keeper logs out too.
      linker.keep(keepSetup())
      tellPublic()
    },

    setPaths(paths) {
      setup.lora = paths.lora
      setup.irc = paths.irc
      // A path turned off lets go of its link.
      if (!paths.lora) {
        ui.actions.disconnectRadio()
      }
      if (!paths.irc) {
        want('irc', false)
        ircTurn.want(false)
        linker.keep(keepSetup())
      }
      tellPublic()
      save()
    },

    setNostr(on) {
      setup.nostr = on
      syncRelays()
      if (setup.publicProfile) tellRealname()
      save()
      ui.render()
    },

    setPublicProfile(on) {
      setup.publicProfile = on
      tellPublic()
      tellRealname()
      save()
      ui.render()
    },

    setMapPeople(on) {
      setup.mapPeople = on
      save()
      ui.render()
    },

    setStreets(on) {
      setup.streets = on
      streets?.allow(on)
      save()
      ui.render()
    },

    setMesh(on) {
      setup.mesh = on
      messenger.setMesh(on)
      save()
    },

    showRoom(id, on) {
      messenger.showRoom(id, on)
      setup.hiddenRooms = [...messenger.hiddenRooms]
      save()
    },

    // At once: a clean end crashes in the window's own (seen on Linux), which
    // Android says to the user, and what's running now is about to be
    // replaced, so there's nothing to save. A moment after the service in the
    // background is told, or it says Android stopped ekho.
    quit() {
      endService()
      setTimeout(() => os.kill(os.pid(), 'SIGKILL'), 500)
    },

    setBitchat(on) {
      setBitchat(on)
    },

    nameBitchat(name) {
      setup.bitchatName = name
      callBitchat()
      save()
    },

    setBluetooth(on) {
      setup.bluetooth = on
      save()
      if (bt !== null) {
        const done = on ? startBluetooth() : bt.stop()
        done.catch((err: Error) => log.warn('bluetooth: ' + err.message))
      }
      ui.render()
    }
  },
  {
    setup,
    log,
    onboarded,
    radio: radioLink,
    choice,
    irc: ircLink,
    presence,
    cleared: saved?.cleared ?? {},
    pinned: saved?.pinned ?? [],
    writesIn: saved?.writesIn ?? {},
    originals: saved?.originals ?? false,
    voiceSpeed: saved?.voiceSpeed ?? 1,
    loadLinks: saved?.loadLinks ?? true,
    networkIcons: saved?.networkIcons ?? true,
    nameColors: saved?.nameColors ?? true,
    ticks: !(saved?.words ?? false),
    where,
    watching,
    streets: streets ?? undefined,
    steady,
    phone: linkedAtStart ? (saved?.phone ?? null) : null,
    translator: translates ? translator : undefined,
    languages: translates ? languages : undefined,
    ground,
    code: (value: string) => qrFile(path.join(DATA, 'pictures'), value),
    nearby: nearby ?? undefined,
    theme,
    developer,
    version: pkg.version,
    previews,
    held: true
  }
)
ui.onNetwork = onNetwork

starts.run('keyboard shortcuts', () => appMenu('ekho'), undefined)
window.content(ui.root)
// Only a window with something in it can say whether the phone is dark: asked
// any sooner it throws, and ekho never starts.
windowed = true
ui.darkened()
window.show()
shownUi = ui
shownWindow = window
// Behind another on a Mac, it reads nothing: a linked one left on a chat would
// have the phone take its new messages as read, and their notifications away.
if (Bare.platform === 'darwin') {
  window.native.on('didBecomeKey', () => ui.setFront(true))
  window.native.on('didResignKey', () => ui.setFront(false))
  ui.setFront(window.native.keyWindow)
}
setTimeout(() => ui.warm(), 1000)
// What didn't start before the window was up.
if (starts.failed.length > 0) ui.showError(starts.message())
else if (linker.devices.dropped) {
  ui.showError(
    'Your devices were disconnected to make linking safer. Link them again in settings › devices.'
  )
}

ui.setWidth(window.size.width)
window.on('resize', () => ui.setWidth(window.size.width))

// Reopen the conversation that was open last time.
ui.on('select', save)
ui.on('clear', save)
ui.on('pin', save)
ui.on('writesIn', save)
ui.on('originals', save)
ui.on('loadLinks', save)
ui.on('networkIcons', save)
ui.on('nameColors', save)
ui.on('ticks', save)
ui.on('reads', save)
ui.on('arrivals', save)
ui.on('offered', save)
ui.reads = reads
ui.arrivals = arrivals
ui.on('theme', (name) => {
  theme = name as string
  saveNow()
})
Appearance.on('change', () => ui.darkened())
ui.on('developer', (on) => {
  developer = on as boolean
  saveNow()
})
// Profiles: yours and your contacts', in a file of their own, started only
// once the window shows. If anything here throws, profiles stay off for
// this run and everyone shows their signal; the rest of ekho carries on.
const profilesStore = new Store(path.join(DATA, 'profiles.json'))
try {
  profiling = new Profiling(messenger, {
    saved: profilesStore.load(),
    // A linked device shows the phone's; it doesn't swap them itself.
    nearby: linkedAtStart ? null : nearby,
    nostr,
    save: saveProfiles,
    dir: path.join(DATA, 'pictures'),
    linked: linkedAtStart
  })
  ui.setProfiles(profiling)
  // Written to linked devices as they change, or, linked, taken from the
  // phone.
  linker.profiles = profiling.profiles
} catch (err) {
  // Said in the banner like any feature that didn't start.
  starts.run(
    'profiles',
    () => {
      throw err
    },
    undefined
  )
  // Damaged: set aside, so the next start begins fresh; contacts' profiles
  // come back over the next link, and yours keeps going up by the clock.
  // Saved by a newer ekho: kept as it is, for when that one's back.
  if (!(err instanceof NewerError)) {
    try {
      Store.aside = true
      fs.renameSync(profilesStore.file, profilesStore.file + '.broken-' + Date.now())
    } catch {}
  }
}
if (updates !== null) {
  ui.setUpdates(updates)
  updates.on('change', save)
  updates.on('change', tellRelease)
}
if (publics !== null) ui.setPublics(publics)
profiling?.profiles.on('mine', () => guard('public profile', tellPublic))
guard('public profile', tellPublic)
setInterval(() => guard('public profiles', () => publics?.check()), 60_000)
let profilesTimer: ReturnType<typeof setTimeout> | null = null
function saveProfiles() {
  if (profilesTimer !== null) return
  profilesTimer = setTimeout(saveProfilesNow, 1000)
}
// Where files come from and go on this platform (packages/bare-files-android,
// packages/bare-pick-file-darwin). Linux has no picker yet.
interface Saved {
  place: Place
  pick: (() => Promise<Picked | null>) | null
  // Photos the user has, apart from files: a Mac's dialog has both.
  choose: (() => Promise<Chosen>) | null
  // A photo taken now: only a phone has a camera app to ask.
  take: (() => Promise<Picked | null>) | null
  open: (ref: string) => void
  // Folders to back up to by itself.
  shelves: Shelves | null
}
async function saving(): Promise<Saved> {
  if (Bare.platform === 'android') {
    const android = (await import('bare-files-android')).default
    const opened = (picked: { fd: number; name: string; size: number | null } | null) =>
      picked === null ? null : pickedFrom(picked.fd, picked.name, picked.size)
    return {
      place: new Downloads(android),
      pick: async () => opened(await android.pick()),
      choose: async () => {
        const { files, left } = await android.photos()
        return { files: files.map((file) => opened(file)!), left }
      },
      take: async () => opened(await android.take()),
      open: android.open,
      shelves: {
        pick: async () => {
          const folder = await android.folder()
          return folder === null ? null : folderAt(folder.uri)
        },
        at: (uri) => new AndroidShelf(android, uri),
        release: (uri) => guard('backup folder', () => android.release(uri))
      }
    }
  }
  const place = new Folder(path.join(os.homedir(), 'Downloads'))
  const open = (file: string) => {
    openUrl?.('file://' + file.split('/').map(encodeURIComponent).join('/'))
  }
  if (Bare.platform !== 'darwin') {
    // `--pick=<file>`: that file wherever one is picked, to try it on Linux.
    const file = Bare.argv.map((a) => /^--pick=(.+)$/.exec(a)).find((m) => m !== null)
    // `--folder=<path>`: the same for a folder.
    const at = Bare.argv.map((a) => /^--folder=(.+)$/.exec(a)).find((m) => m !== null)
    const shelves = !at
      ? null
      : {
          pick: async () => ({ uri: at[1], name: path.basename(at[1]), here: true }),
          at: (uri: string) => new Shelf(uri),
          release: () => {}
        }
    if (!file) return { place, pick: null, choose: null, take: null, open, shelves }
    const picked = async () => pickedAt(file[1])
    const choose = async () => ({ files: [await picked()], left: 0 })
    return { place, pick: picked, choose, take: null, open, shelves }
  }
  const pick = (await import('bare-pick-file-darwin')).default
  return {
    place,
    pick: async () => {
      const file = await pick()
      return file === null ? null : pickedAt(file)
    },
    choose: null,
    take: null,
    open,
    shelves: null
  }
}

async function hearing(): Promise<{ speaker: Speaker; mic: Mic | null } | null> {
  if (Bare.platform === 'darwin') {
    const voice = await import('bare-voice-darwin')
    return { speaker: new voice.Speaker(), mic: null }
  }
  if (Bare.platform !== 'android') return null
  const voice = await import('bare-voice-android')
  // The addon that shows notifications asks for whatever takes a yes.
  const permissions = (await import('bare-notifications-android')).default
  const needed = ['android.permission.RECORD_AUDIO']
  const permission = {
    granted: () => permissions.allowed(needed),
    ask: () => permissions.request(needed)
  }
  return { speaker: new voice.Speaker(), mic: new voice.Microphone(permission) }
}

// The picture picker for this platform (packages/bare-pick-image-*).
async function picker() {
  const pick =
    Bare.platform === 'android'
      ? (await import('bare-pick-image-android')).default
      : Bare.platform === 'darwin'
        ? (await import('bare-pick-image-darwin')).default
        : null
  if (pick === null) throw new Error('No picture picker here')
  return pick
}

// Small copies of the photos in chats, made where the picker makes its own.
async function shrink(from: string, to: string, opts: { size: number; max: number }) {
  const pick = await picker()
  await pick.shrink(from, to, opts)
}

// The rooms you share with others: found through each private channel's name
// and key, so what's set in one reaches everyone in it (lib/rooms.ts). In a
// file of its own and started apart, like profiles, which show its pictures.
const roomsStore = new Store(path.join(DATA, 'rooms.json'))
if (profiling !== null) {
  const { profiles } = profiling
  sharing = starts.run('rooms', () => makeSharing(profiles), null)
  sharing?.on('change', () => {
    saveRooms()
    messenger.matesSee()
  })
  sharing?.on('members', () => {
    messenger.matesCame()
    messenger.matesSee()
    ui.schedule()
  })
  sharing?.on('left', (keys: string[]) => messenger.leftRooms(keys))
  messenger.roommate = (key) => {
    const found = sharing?.member(key) ?? null
    if (found === null) return null
    const room = messenger.contacts.get(found.id)
    return { name: found.member.name, room: room === null ? 'a channel' : displayName(room) }
  }
  messenger.seen = (key) => sharing?.seen(key) ?? null
  messenger.matesSee()
  ui.sharing = sharing
}
// Saved ones that won't load are set aside, so the next start begins fresh:
// what's shared comes back from the others. A newer ekho's are left for it.
function makeSharing(profiles: Profiling['profiles']): Sharing {
  const saved = roomsStore.load()
  // Linked, only where you don't show your name is this device's own.
  const rooms = linkedAtStart && saved?.format === 1 ? { ...saved, secrets: [], rooms: {} } : saved
  try {
    return new Sharing(profiles, nostrSecret, { saved: rooms })
  } catch (err) {
    if (!(err instanceof NewerError)) {
      Store.aside = true
      fs.renameSync(roomsStore.file, roomsStore.file + '.broken-' + Date.now())
    }
    throw err
  }
}
let roomsTimer: ReturnType<typeof setTimeout> | null = null
function saveRooms() {
  if (roomsTimer !== null) return
  roomsTimer = setTimeout(saveRoomsNow, 1000)
}
function saveRoomsNow() {
  // Only what changed: a linked device leaves the file it didn't load.
  if (roomsTimer === null) return
  clearTimeout(roomsTimer)
  roomsTimer = null
  if (sharing !== null) guard('rooms', () => roomsStore.save(sharing))
}
Bare.on('suspend', saveRoomsNow)
Bare.on('exit', () => guard('rooms', saveRoomsNow))
// Relays are asked again for what they put off, and for everything daily; your
// card is put again now and then.
setInterval(() => {
  guard('rooms', () => {
    sharing?.relays.check()
    sharing?.refresh()
  })
}, 60_000)

// Your notes: in a file of their own, saved as they're written, and copied to
// a relay of yours once you pick one (lib/notes.ts).
const notesStore = new Store(path.join(DATA, 'notes.json'), { sync: true })
let notes: Notes | null = null
let notesTimer: ReturnType<typeof setTimeout> | null = null
// When they're saved next, in ms; whether the last try failed; and the relay
// the backup being made names.
let notesDue = Infinity
let notesFailed = false
let notesNamed: string | null = null
let notesHeld: string | null = null
let secrets: Secrets | null = null
// The screen lock they open with, on Android.
const secretLock =
  Bare.platform === 'android'
    ? await starts.wait(
        'secrets',
        async () => (await import('bare-secret-lock-android')).default,
        null
      )
    : null
if (!linkedAtStart) startNotes()
function startNotes() {
  notes = starts.run('notes', makeNotes, null)
  if (notes === null) return
  notes.on('change', () => saveNotes(200))
  // Only what the relay has: it says so note by note, and it can be asked again.
  notes.on('update', () => saveNotes(3000))
  ui.setNotes(notes)
  if (secretLock === null) return
  secrets = starts.run('secrets', () => new Secrets(notes!, secretLock), null)
  if (secrets === null) return
  ui.setSecrets(secrets)
  // Come from a backup, their key is on the disk as it is until it's locked:
  // asked for at each start until it is.
  guard('secrets', () => secrets!.check())
  if (secrets.standing === 'restored') setTimeout(lockSecrets, 2000)
}
function lockSecrets() {
  let restored = false
  guard('secrets', () => (restored = secrets!.standing === 'restored'))
  if (!ui.visible || !restored) return
  secrets!.setUp().catch((err) => console.warn('secrets: ' + (err as Error).message))
}
function makeNotes(): Notes {
  let saved = notesStore.load()
  let made: Notes | null = null
  try {
    made = new Notes({ saved })
  } catch (err) {
    // A newer ekho's is left alone; anything else is kept aside.
    if (saved.format > 1) throw err
    notesStore.keep('damaged')
    notesStore.damaged = true
    saved = null
    made = new Notes()
  }
  if (notesStore.damaged) {
    starts.run(
      'notes',
      () => {
        throw new Error('the file was damaged, kept aside, starting empty')
      },
      undefined
    )
  }
  // The key first: a backup made from now on opens whatever is written.
  if (saved === null) notesStore.save(made)
  return made
}
function saveNotes(wait: number) {
  const due = Date.now() + wait
  if (notesTimer !== null && notesDue <= due) return
  if (notesTimer !== null) clearTimeout(notesTimer)
  notesDue = due
  notesTimer = setTimeout(saveNotesNow, wait)
}
function saveNotesNow() {
  if (notesTimer === null) return
  clearTimeout(notesTimer)
  notesTimer = null
  try {
    notesStore.save(notes)
    notesFailed = false
  } catch (err) {
    log.warn('notes: ' + String(err))
    // Tried again until it works, and when ekho goes off screen.
    saveNotes(10_000)
    if (!notesFailed) ui.showError("couldn't save your notes. is the storage full?")
    notesFailed = true
  }
}
Bare.on('suspend', saveNotesNow)
Bare.on('exit', () => guard('notes', saveNotesNow))
setInterval(() => guard('notes', () => notes?.check()), 60_000)
Bare.on('suspend', () => guard('secrets', () => ui.away()))
function cover(on: boolean) {
  if (secretLock !== null) guard('secrets', () => secretLock.hide((ui.root as any)._native, on))
}
function copyNotes(url: string | null) {
  notes!.setRelay(url)
  if (url !== null && relayLinks.get(url)?.state === 'on') notes!.attach(url, relaySockets.get(url))
}

function shareRooms(
  channels: { index: number; name: string | null; role: number; psk: Uint8Array | null }[]
) {
  // The phone's rooms are this one's: a radio still connecting as it linked.
  if (linker.linked) return
  const rooms: Room[] = []
  for (const c of channels) {
    const id = messenger.roomId(c.index)
    if (id !== null && isPrivate(c.psk)) {
      rooms.push([id, roomSecret(c.name ?? '', c.psk!), roomGroup(c.psk!)])
    }
  }
  sharing?.set(rooms)
}

function saveProfilesNow() {
  if (profilesTimer !== null) clearTimeout(profilesTimer)
  profilesTimer = null
  if (profiling === null) return
  try {
    profilesStore.save(profiling)
  } catch (err) {
    log.warn('profiles: ' + (err as Error).message)
  }
}
Bare.on('suspend', saveProfilesNow)
Bare.on('exit', () => guard('profiles', saveProfilesNow))

// Two phones both looking to add someone: the meeting shows on screen.
// Who linked and when it went, for the connection log: Bluetooth links come
// and go with distance and with phones leaving the screen.
const nearName = (key: string) => {
  const contact = messenger.contacts.byBle(key)
  return contact === null ? 'a phone' : contact.name
}
// The log you write in each conversation, said on every link: another than
// the one they know once ekho was restored.
let logbook: Logbook | null = null
function sayLogs(conn: unknown, by: string) {
  if (logs === null) return
  logbook ??= new Logbook(messenger, logs)
  logbook.add(conn as never, by)
}
function wireNearby() {
  if (nearby === null) return
  nearby.on('meeting', (meeting) => ui.meet(meeting as never))
  nearby.on('update', () => {
    ui.schedule()
    // Who's close by changed: linked devices show the same.
    tellLinked()
    capabilityNews?.check()
  })
  nearby.on('warning', (err) => log.warn('bluetooth: ' + (err as Error).message))
  const share = (conn: unknown) => guard('rooms', () => sharing?.links.add(conn as never))
  for (const [conn] of nearby.links()) share(conn)
  nearby.on('link', share)
  const say = (conn: unknown, by: unknown) => guard('logs', () => sayLogs(conn, by as string))
  for (const [conn, by] of nearby.links()) say(conn, by)
  nearby.on('link', say)
  nearby.on('link', (_conn, key) => log.info('bluetooth: linked to ' + nearName(key as string)))
  nearby.on('unlink', (_conn, key) => {
    log.info('bluetooth: link to ' + nearName(key as string) + ' gone')
    // Turned off, nobody is held.
    if (setup.bluetooth) steady.renew('near')
  })
}
wireNearby()
ui.bitchat = bitchat
if (setup.bitchat && onboarded) {
  startBitchat().catch((err: Error) => log.warn('bitchat: ' + err.message))
}
// The same goes over a direct connection as over one close by: your
// conversation's log, your profiles and the rooms you share.
function wireDirect() {
  if (direct === null || agreements === null) return
  const across = () => {
    const near = new Set(ui.closeBy().map((c) => c.id))
    messenger.across = new Set(direct.linked().filter((id) => !near.has(id)))
  }
  const use = (conn: unknown, by: string) =>
    guard('direct', () => {
      across()
      logs?.add(conn as never, b4a.from(by, 'hex'), { link: 'direct' })
      sayLogs(conn, by)
      sharing?.links.add(conn as never)
    })
  for (const [conn, by] of direct.links()) use(conn, by)
  direct.on('link', (conn, by) => {
    use(conn, by as string)
    log.info('direct: connected to ' + knownName(by as string))
  })
  direct.on('unlink', (_conn, by) => {
    log.info('direct: ' + knownName(by as string) + ' gone')
    steady.renew('near')
  })
  direct.on('update', () => {
    across()
    ui.schedule()
    tellLinked()
  })
  direct.on('stuck', (id, code) => {
    const name = messenger.contacts.get(id as string)?.name ?? 'someone'
    log.info('direct: no connection to ' + name + ' yet (' + (code ?? 'closed') + ')')
  })
  direct.on('failing', (id) => agreements.again(id as string))
  direct.on('warning', (err) => log.warn('direct: ' + (err as Error).message))
  nearby?.on('update', across)
  guard('direct', () => profiling?.useNearby(direct as never))
  ui.direct = direct
  ui.on('select', () => direct.check())
  messenger.on('contacts', () => direct.check())
  messenger.on('update', () => direct.check())
}
function knownName(by: string): string {
  const contact = messenger.contacts.byBle(by) ?? messenger.contacts.byNostr(by)
  return contact === null ? 'someone' : contact.name
}
wireDirect()

// Files in private chats: kept apart from the rest of the saved state, as
// what's written about one has to be on the disk before the other side hears
// it's here (lib/files.ts).
let photos: Photos | null = null
if (downloads) starts.run('files', () => wireFiles(downloads), undefined)
function wireFiles({ place, pick, choose, take, open }: Saved) {
  const folder = path.join(DATA, 'files')
  fs.mkdirSync(folder, { recursive: true })
  const list = new Store(path.join(folder, 'files.json'), { sync: true })
  const records = list.load()
  const complete = !list.damaged && (records === null || Array.isArray(records))
  if (!complete) list.keep('files')
  let known: Attachments | null = null
  const voices = sound === null ? null : starts.run('voice notes', makeVoices, null)
  files = new Files(folder, place, {
    voices,
    records: complete ? (records ?? []) : [],
    complete,
    save: (all) => list.save(all),
    say: (contact, body) => known?.say(contact, body) === true,
    relay: fileRelay,
    // Only one of their own they both said yes to, never one everyone uses.
    through: (id) => ownRelay(messenger.contacts.get(id)),
    free: () => free(folder)
  })
  // Some of them wrong: left out, with all of it kept aside.
  if (complete && files.records.length < (records?.length ?? 0)) list.keep('files')
  const near = (contact: Contact) => ui.closeBy().includes(contact)
  photos = starts.run('photos', makePhotos, null)
  known = new Attachments(messenger, files, {
    pick,
    choose,
    take,
    open,
    near,
    photos,
    voices
  })
  known.on('photo', (id) => ui.pictured(id as string))
  known.on('warning', (err) => log.warn('photos: ' + (err as Error).message))
  const link = (conn: unknown, by: unknown, kind: LinkKind) =>
    guard('files', () => known!.link(conn, by as string, kind))
  for (const [conn, by] of nearby?.links() ?? []) link(conn, by, 'bluetooth')
  for (const [conn, by] of direct?.links() ?? []) link(conn, by, 'direct')
  nearby?.on('link', (conn, by) => link(conn, by, 'bluetooth'))
  direct?.on('link', (conn, by) => link(conn, by, 'direct'))
  files.on('warning', (err) => log.warn('files: ' + (err as Error).message))
  files.on('moving', () => {
    direct?.check()
    settleLinker()
  })
  known.on('update', () => ui.schedule())
  // They're there for it now: connect, even off screen.
  known.on('wake', () => {
    direct?.wake()
    settleLinker()
  })
  ui.attachments = known
  if (voices !== null) guard('voice notes', () => wireVoice(voices))
  // Those in chats, for a linked device to show, or from the phone; and voice
  // notes, to play.
  const lend = (name: string, opts?: { voices: boolean }) => {
    const lent = new LinkedPhotos(known!, (err) => log.warn(name + ': ' + err.message), opts)
    linker.on('connected', (conn, key) =>
      guard(name, () => {
        if (linker.linked) lent.ask(conn)
        else lent.answer(conn, () => linker.shows(key as string))
      })
    )
  }
  lend('photos')
  if (voices !== null) lend('voice notes', { voices: true })
}
function makeVoices(): Voices {
  const dir = path.join(DATA, 'voice')
  if (chatsLost) setAside(dir)
  return new Voices(dir)
}
function wireVoice(voices: Voices) {
  const { speaker, mic } = sound!
  const player = new Player(speaker, { speed: ui.voiceSpeed })
  const recorder = mic === null ? null : new Recorder(mic, voices)
  ui.setVoice(player, recorder)
  player.on('speed', () => {
    ui.voiceSpeed = player.speed
    save()
  })
  // Nothing is heard off screen, and it waits there for a yes.
  Bare.on('suspend', () => guard('voice notes', () => recorder?.hold()))
}
function makePhotos(): Photos {
  const dir = path.join(DATA, 'photos')
  if (chatsLost) setAside(dir)
  // Nothing to make them with on Linux.
  const makes = Bare.platform === 'android' || Bare.platform === 'darwin'
  return new Photos(dir, makes ? shrink : null, { free: () => free(DATA) })
}

// In its chat before the first pause here, so before anything shows, with its
// photos to draw. Only now is anything drawn: once, with all it has.
const first = startsIn()
if (first !== null) ui.arrive(first)
ui.release()

// Everything saved, in one locked file, and one brought back: it waits in
// ekho's folder and takes over at the next start (lib/restore.ts).
if (downloads) {
  const { place, pick } = downloads
  ui.backups = starts.run(
    'backups',
    () =>
      new Backups({
        dir: DATA,
        saved: toBackUp,
        here: leaving,
        place,
        pick,
        strong: () => notes?.guarded === true,
        lacks: () => (notes?.vault ?? null) !== null && notesHeld === null
      }),
    null
  )
  // Saved by themselves too, to a folder of the user's.
  const { shelves } = downloads
  const inFolder = (state: BackupFolderJSON | null) =>
    new BackupFolder({
      state,
      shelves,
      saved: () => {
        const named = notes?.relay ?? null
        return {
          files: whatToSave(notes?.vault?.open ?? null),
          done: (held) => notes?.setBacked(named, held)
        }
      },
      secrets: () => notes?.vault?.public ?? null,
      key: secretKey,
      save: () => saveNow({ sync: true }),
      // A linked device's chats are its phone's to back up.
      // It takes a moment, so while nobody looks, if that comes.
      allowed: () =>
        !linker.linked &&
        ui.backups?.restoring !== 'ready' &&
        (!ui.visible || backupFolder?.late === true)
    })
  backupFolder = part(
    'backup folder',
    () => inFolder(saved?.backups ?? null),
    () => inFolder(null)
  )
  ui.backupFolder = backupFolder
  backupFolder.on('update', () => ui.schedule())
  if (Store.aside) backupFolder.forget()
  ui.backups?.on('made', () => backupFolder?.madeByHand())
  setTimeout(() => void backupFolder?.check(), 60_000)
  setInterval(() => void backupFolder?.check(), 15 * 60_000)
  // It has the key they're locked with. Never on an update: one that fails has
  // read the key too, and nothing would hold it.
  ui.backups?.on('made', () => notes?.setBacked(notesNamed, notesHeld))
  ui.backups?.on('update', () => {
    ui.schedule()
    // A restore called off: what waited for it comes in.
    void machines?.sync()
  })
}
// What opens your secrets, in hex, which only a backup may hold: null when
// there are none, or it can't be had, which the backup's page then says.
async function secretKey(): Promise<string | null> {
  const { open = null } = notes?.vault ?? {}
  if (open !== null || secrets === null || notes!.vault === null) return open
  secrets.check()
  if (secrets.standing === 'gone') return null
  let key: Uint8Array | null = null
  try {
    key = await secrets.key('Put your secrets in the backup')
  } catch (err) {
    console.warn('secrets: ' + (err as Error).message)
    return null
  }
  if (key === null) throw new Error('SECRETS_LOCKED')
  const hex = b4a.toString(key, 'hex')
  key.fill(0)
  return hex
}
// This install's push address is still with whatever wakes it: undone by the
// restored ekho, which wouldn't know of it.
function stopWaking() {
  const { on = false, undo = false, vapid = null } = waking?.state ?? saved?.wakeups ?? {}
  return on || undo || vapid !== null ? { wakeups: { on: false, undo: true, vapid: null } } : {}
}
function leaving() {
  return { ...stopWaking(), ...keepMachines() }
}
// The machines' addresses are this install's, and still good: kept, as a
// machine that only sends would never hear of new ones.
function keepMachines() {
  return machines === null || machines.state.vapid === null ? {} : { machines: machines.toJSON() }
}
async function toBackUp() {
  // Asked for first: what's saved is as it is after.
  const open = await secretKey()
  notesNamed = notes?.relay ?? null
  notesHeld = open === null ? null : notes!.vault!.public
  return whatToSave(open)
}
// `open`: the key to the secrets, if it's to be in there.
function whatToSave(open: string | null): Record<string, unknown> {
  return {
    'state.json': portable(state()),
    'profiles.json': profiling ?? profilesStore.load(),
    'rooms.json': sharing ?? roomsStore.load(),
    'notes.json': notes === null ? notesStore.load() : backedUp(notes.toJSON(), open)
  }
}
// Whatever couldn't be said yet, when it's time to try again.
setInterval(() => {
  agreements?.settle()
  added?.settle()
  messenger.matesCame()
}, 60_000)
// A room's controls say how long ago things were.
setInterval(() => {
  if (ui.page === 'controls') ui.schedule()
}, 60_000)
setInterval(() => guard('keeping to one relay', () => onlyRelays?.check()), 30_000)
// A relay that asked for less is tried again, and the radio takes the next.
setInterval(() => guard('messages', () => messenger.sendWaiting()), 30_000)

// One link per relay the user added, each retried on its own. The carrier
// answers the relay's auth and subscribes; a relay closing lets it retry.
const relayLinks = new Map<string, Link>()
const relaySockets = new Map<string, any>()

function openRelay(url: string): Promise<Connection> {
  // Far more than the carrier reads: it passes over a longer frame, where the
  // socket would close.
  const socket = track(new ws.Socket(url, { maxPayload: 1024 * 1024 }))
  socket.on('error', (err: Error) => log.info('nostr: ' + url + ': ' + err.message))
  relaySockets.set(url, socket)
  nostr!.attach(url, socket)
  guard('files', () => fileRelay.attach(url, socket))
  // One used for a contact alone has nothing of your rooms.
  if (setup.relays.includes(url)) {
    guard('rooms', () => sharing?.relays.attach(url, socket))
    guard('public profiles', () => publics?.attach(url, socket))
    guard('updates', () => updates?.attach(url, socket))
    guard('notes', () => notes?.attach(url, socket))
  }
  return Promise.resolve({
    close: () => {
      sharing?.relays.detach(url)
      publics?.detach(url)
      updates?.detach(url)
      notes?.detach(url)
      fileRelay.detach(url)
      nostr!.detach(url)
    },
    on: (event: 'close', fn: () => void) => socket.on(event, fn)
  })
}

function useRelay(url: string) {
  if (setup.relays.includes(url)) return
  setup.relays = [...setup.relays, url]
  // Used for a contact alone until now: again, for everything.
  relayLinks.get(url)?.stop()
  relayLinks.delete(url)
  syncRelays()
  syncGeo()
  save()
  ui.render()
}

// The relay links match the setup: new ones started, removed ones stopped.
function syncRelays() {
  // A linked device sends through the phone: no relays of its own.
  if (nostr === null || linker.linked) return
  const wanted = relaysWanted()
  for (const url of wanted) {
    if (relayLinks.has(url)) continue
    const link = new Link('nostr', () => openRelay(url), { retry: [0, 5_000, 15_000, 60_000] })
    link.on('change', () => {
      log.info('nostr: ' + url + ' ' + link.state)
      ui.render()
    })
    relayLinks.set(url, link)
    link.start()
  }
  for (const [url, link] of relayLinks) {
    if (wanted.includes(url)) continue
    link.stop()
    relayLinks.delete(url)
  }
}

// One agreed on with someone, or no more: said first, as this comes after.
messenger.on('contacts', () => syncRelays())

function stopRelays() {
  for (const link of relayLinks.values()) link.stop()
  relayLinks.clear()
  for (const link of geoLinks.values()) link.stop()
  geoLinks.clear()
}

// Places: Bitchat listens on the relays nearest each place, from the list
// it publishes, so we do too. Fetched once, when a place is first followed;
// until then, or if it can't be had, the user's own relays.
const GEORELAYS =
  'https://raw.githubusercontent.com/permissionlesstech/bitchat/refs/heads/main/relays/online_relays_gps.csv'
let georelayList: Georelay[] | null = null
let fetchingGeorelays = false
// When it was last asked for: not again at once when it can't be had.
let askedGeorelays = -Infinity
const geoLinks = new Map<string, Link>()

function fetchGeorelays() {
  if (fetchingGeorelays || georelayList !== null || Date.now() - askedGeorelays < 60_000) return
  fetchingGeorelays = true
  askedGeorelays = Date.now()
  fetch(GEORELAYS)
    .then((res: any) => (res.ok ? res.text() : ''))
    .then((csv: string) => {
      const listed = georelays(csv)
      if (listed.length > 0) georelayList = listed
      log.info('places: ' + listed.length + ' relays listed')
    })
    .catch((err: Error) => log.info('places: no relay list: ' + err.message))
    .finally(() => {
      fetchingGeorelays = false
      syncGeo()
    })
}

function openGeoRelay(url: string): Promise<Connection> {
  const socket = track(new ws.Socket(url, { maxPayload: 65536 }), placeSockets)
  socket.on('error', (err: Error) => log.info('places: ' + url + ': ' + err.message))
  geo!.attach(url, socket)
  return Promise.resolve({
    close: () => geo!.detach(url),
    on: (event: 'close', fn: () => void) => socket.on(event, fn)
  })
}

// The place relays match the places followed and the ones watched on the
// map: none while there are none.
function syncGeo() {
  if (geo === null || linker.linked) return
  const any = setup.places.length > 0 || watching.cells.length > 0
  if (any) fetchGeorelays()
  const { followed, aside } = placeRelays(georelayList, setup.relays, setup.places, watching.cells)
  const wanted = [...followed, ...aside]
  // Those only the map needs aren't told which places we're in, nor on
  // their way out.
  geo.aside([...aside, ...geoLinks.keys()].filter((url) => !followed.includes(url)))
  for (const url of wanted) {
    if (geoLinks.has(url)) continue
    const link = new Link('places', () => openGeoRelay(url), {
      retry: [0, 5_000, 15_000, 60_000]
    })
    link.on('change', () => {
      log.info('places: ' + url + ' ' + link.state)
      ui.schedule()
    })
    geoLinks.set(url, link)
    link.start()
  }
  for (const [url, link] of geoLinks) {
    if (wanted.includes(url)) continue
    link.stop()
    geoLinks.delete(url)
  }
  // Last, so only relays that are to know hear where the map looks: never
  // the user's own, standing in for Bitchat's until its list is had.
  geo.watch(georelayList === null ? [] : watching.cells)
}

// Presence in the places followed, about once a minute, as Bitchat does.
setInterval(() => {
  if (geo === null || linker.linked) return
  geo.announce()
  // Who's there and how long ago the last message was, kept true on screen.
  if (setup.places.length === 0 && watching.cells.length === 0) return
  ui.schedule()
  // The list of relays, if it couldn't be had before.
  if (georelayList === null) syncGeo()
}, 60_000)

// Bring back what was up last time, unless another device holds the radio
// and IRC for this one.
function startLinks() {
  if (wanted.radio) radioLink.start()
  if (wanted.irc && canConnect(setup)) ircTurn.want(true)
  syncRelays()
  syncGeo()
}
if (!linker.linked) startLinks()
steady.begin()

linker.devices.on('warning', (err: any) => log.warn('link: ' + err.message))
linker.on('change', () => {
  save()
  steady.check()
  ui.setLinking(linker.state())
  tellLinked()
})

// As the phone: what it sees around it, for a linked Mac to show the same
// channels, people and nodes. Heard times to the minute, and the battery's
// to the quarter hour, so a radio busy with telemetry doesn't change it
// every few seconds.
function tellLinked() {
  if (linker.hub === null) return
  tellRelease()
  const heard: Record<string, number> = {}
  for (const [node, at] of Object.entries(messenger.heard.toJSON())) {
    heard[node] = at - (at % 60_000)
  }
  linker.hub.around({
    answers: true,
    machines: true,
    drops: true,
    cancels: true,
    relayMachines: nostr !== null,
    notifies: true,
    me: messenger.mine.nostr,
    radioChannels,
    server: serverChannels.list,
    ...presence.toJSON(),
    heard,
    bridges: messenger.bridges(),
    locks: messenger.radioLocks(),
    near: ui.closeBy().map((c) => c.id),
    meshed: meshed(),
    across: [...messenger.across],
    battery:
      ui.battery === null ? null : { ...ui.battery, at: ui.battery.at - (ui.battery.at % 900_000) }
  })
}
// Contacts near on Bitchat's mesh.
function meshed(): string[] {
  const near = bitchat?.people().map((p) => messenger.contacts.byBitchat(p.address)?.id) ?? []
  return [...new Set(near)].filter((id) => id !== undefined)
}
function tellRelease() {
  if (updates !== null && updates.event !== null) linker.hub?.release(updates.event)
}
presence.on('change', tellLinked)
presence.on('change', () => publics?.around(() => presence.nicks()))
messenger.on('contacts', tellLinked)
// Who the radio can lock messages to changed. The feed keeps all it's told, so
// not for anything else a status says.
let locksTold = ''
messenger.on('status', () => {
  if (linker.hub === null) return
  const locks = JSON.stringify(messenger.radioLocks())
  if (locks === locksTold) return
  locksTold = locks
  tellLinked()
})
setInterval(tellLinked, 60_000)
// Where radios are takes a few KB, and the feed only grows: less often.
const tellWhere = () => linker.hub?.where(where.shared())
setInterval(tellWhere, 15 * 60_000)

// As the Mac: the same, from the phone.
linker.on('around', (around: Around) => {
  if (ui.phone !== null) ui.phone.near = []
  messenger.nameRadios(around.nodes)
  presence.load(around)
  for (const [node, at] of Object.entries(around.heard)) messenger.heard.mark(node, at)
  if (around.server === null) {
    if (serverChannels.list !== null) serverChannels.reset()
  } else serverChannels.heard(around.server)
  ui.setBattery(around.battery ?? null)
  ui.schedule()
})
linker.on('where', (spots: Record<string, Spot>) => where.load(spots))
linker.on('release', (event: unknown) => guard('updates', () => updates?.take(event)))
// As the phone: a device that runs IRC itself linked; it gets the login.
linker.on('runner', () => linker.keep(keepSetup()))
linker.on('unreadable', (name: string, err: Error) => {
  log.error('link: ' + name + "'s history can't be read: " + err.message)
})
// One connection per nick, held by whichever device has it, for all of
// them (lib/turn.ts): while a linked device has IRC up, ours doesn't try and
// sends go through it; once none has, ours connects.
messenger.on('status', () => {
  if (linker.linked) steady.check()
})
messenger.paths.on('update', () => {
  if (linker.linked) return
  ircTurn.update()
  settled()
})
// As the Mac: who a nick is, asked through the phone's IRC.
linker.on('whois', (nick: string, info: unknown) => ui.emit('whois', nick, info))
// As the phone: a linked Mac joined or left a channel.
linker.on('channel', (name: string, join: boolean) => {
  if (setup.channels.includes(name) === join) return
  ui.actions.toggleChannel(name)
})
// As the phone: it wants the server's channels.
linker.on('channels', () => {
  serverChannels.ask()
  tellLinked()
})
// As the phone: a linked device followed a place or topic, or linked a
// place into a channel.
linker.on('place', (cell: string, follow: boolean, name: string | null) => {
  if (follow) ui.actions.followPlace(cell, name ?? undefined)
  else if (setup.places.includes(cell)) ui.actions.unfollowPlace(cell)
})
linker.on('topic', (url: string, follow: boolean) => {
  if (follow) ui.actions.followTopic(url)
  else if (setup.ntfy.includes(url)) ui.actions.unfollowTopic(url)
})
linker.on('link', (channel: string, cell: string, link: boolean) => {
  if (messenger.contacts.get(channel)?.channel !== true) return
  if (link) ui.actions.linkPlace(channel, cell)
  else ui.actions.unlinkPlace(channel, cell)
})
// As the Mac: the places and topics followed are the phone's, from its
// conversations, so the screens for them show what it follows.
messenger.on('contacts', () => {
  if (!linker.linked) return
  const contacts = messenger.contacts.all().filter((c) => c.channel)
  setup.places = [
    ...new Set([
      ...contacts.filter((c) => isCell(c.id)).map((c) => c.id.slice(4)),
      ...contacts.flatMap((c) => c.places)
    ])
  ]
  setup.ntfy = contacts.filter((c) => isUrl(c.id)).map((c) => c.id)
})
// Before the phone's pictures come in, this device's own go.
linker.on('joined', () => {
  guard('rooms', () => sharing?.close())
  guard('profiles', () => profiling?.profiles.leaveGiven())
  guard('backup folder', () => backupFolder?.forget())
})
// Linked: the radio and IRC are the hub's, and our own would fight it for
// them (servers often allow one connection per nick). Unlinked: ours come
// back.
linker.on('role', (role: string) => {
  log.info('link: ' + role)
  ui.forgetPhone()
  trimmer?.role(role === 'linked')
  steady.grace = graceOf(role === 'linked')
  if (role === 'linked') {
    choice.keep()
    radioLink.stop()
    ircTurn.want(false)
    // Your profile is the phone's now, public or not.
    if (setup.publicProfile) guard('public profile', () => publics?.publish(null))
    setup.publicProfile = false
    ui.publics = null
    stopRelays()
    for (const url of setup.ntfy) ntfy?.unfollow(url)
    for (const cell of setup.places) geo?.unfollow(cell)
    // Phones close by are the phone's to link to now, and so is your
    // profile.
    bt?.stop().catch((err: Error) => log.warn('bluetooth: ' + err.message))
    nearby?.stop()
    ui.nearby = null
    guard('bitchat', () => bitchat?.stop())
    ui.bitchat = null
    if (agreements !== null) agreements.off = true
    if (onlyRelays !== null) onlyRelays.off = true
    if (added !== null) added.off = true
    if (reads !== null) reads.off = true
    if (arrivals !== null) arrivals.off = true
    direct?.check()
    if (profiling !== null) profiling.linked = true
  } else {
    unlinked()
    presence.clearIrc()
    startLinks()
    for (const url of setup.ntfy) ntfy?.follow(url)
    for (const cell of setup.places) geo?.follow(cell)
  }
  ui.render()
})

// No longer linked: the paths a device of its own has, made now if it was
// linked at start, so nothing waits for a restart.
function unlinked() {
  const had = nostr
  if (notes === null) startNotes()
  nostr ??= makeNostr()
  if (ntfy === null) {
    ntfy = makeNtfy()
    ntfy?.on('update', save)
  }
  geo ??= makeGeo()
  publics ??= makePublics()
  if (publics !== null) ui.setPublics(publics)
  messenger.addPaths({ nostr, ntfy, geo })
  if (geo !== null) geo.nick = setup.nick || null
  if (logs === null) {
    logs = makeLogs()
    useLogs()
  }
  if (nearby === null) {
    makeNearby()
    wireNearby()
    if (nearby !== null) profiling?.useNearby(nearby)
  }
  ui.nearby = nearby
  makeBitchat()
  ui.bitchat = bitchat
  if (setup.bitchat && bitchat !== null) {
    startBitchat().catch((err: Error) => log.warn('bitchat: ' + err.message))
  } else messenger.closeNear()
  agreements?.own()
  onlyRelays?.own()
  added?.own()
  if (reads !== null) reads.off = false
  if (arrivals !== null) arrivals.off = false
  messenger.dropWaiting()
  // The phone's pictures go with it; the radio brings this device's own.
  guard('rooms', () => sharing?.close())
  messenger.leftRooms(messenger.contacts.all().flatMap((c) => c.nostr))
  if (profiling !== null) {
    profiling.linked = false
    if (had === null && nostr !== null) profiling.useNostr(nostr)
    profiling.sync()
  }
  tellKeys()
  if (bt !== null && setup.bluetooth) {
    startBluetooth().catch((err: Error) => log.warn('bluetooth: ' + err.message))
  }
}
const linked = linker.ready().then(
  () => {
    log.info('link: ready' + (linker.linked ? ', linked to a phone' : ''))
    ui.setLinking(linker.state())
    // Said again now the feed is open, for linked devices that run IRC. A
    // saved device whose key won't seal costs only this, not the start.
    guard('link: keep', () => linker.keep(keepSetup()))
  },
  (err: Error) => log.error('link:', err)
)
// Linking is the last of the start to settle, either way: said on stdout,
// where the boot check (scripts/boot-linux.sh) waits for it.
linked.then(() => console.log('ekho: started'))
Bare.on('exit', () => guard('files', () => files?.close()))
Bare.on('exit', () => linker.destroy())
// Last, with everything saved, as a batch under way is finished first.
Bare.on('exit', () => {
  translator.close()
  languages.close()
})

// What ekho takes on the disk, for its page in settings.
ui.storage = starts.run(
  'storage',
  () =>
    new Storage(DATA, {
      messenger,
      previews,
      pictures,
      photos: () => photos,
      free: () => free(DATA),
      linked: () => linker.held(),
      sizes: saved?.storage ?? null,
      stop: stopTranslating
    }),
  null
)
ui.storage?.on('change', () => {
  save()
  ui.schedule()
})
// Its model goes: nothing is fetched again until someone asks for it.
async function stopTranslating(pair: string): Promise<void> {
  if (pair === 'bg-en') {
    translate = false
    await translator.stop()
  } else {
    const code = pair.slice('en-'.length)
    for (const [id, to] of Object.entries(ui.writesIn)) if (to === code) delete ui.writesIn[id]
    await languages.to(code).stop()
  }
  save()
}

// How long private chats are kept. Nothing saved is a first run: a month, with
// nothing there to ask about.
const FRESH = { kept: 'month' as const, at: null, wait: null }
trimmer = starts.run(
  'older messages',
  () =>
    new Trimmer(messenger, {
      state: saved === null && !chatsLost ? FRESH : (saved?.trimmer ?? null),
      save: () => saveNow({ sync: true })
    }),
  null
)
trimmer?.role(linker.linked)
ui.trimmer = trimmer
trimmer?.on('update', () => {
  save()
  ui.schedule()
})

// What nobody needs any more goes by itself (docs/design.md, Clean-up and storage). With
// chats that couldn't be read, nothing: what they need isn't known.
let needed: ReturnType<typeof wantedBy>
const cleaner = new Cleaner({
  'chats left': () => messenger.dropOld(),
  // Their photos and previews go with them.
  'older messages': () => trimmer?.run(),
  previews: async () => {
    needed = wantedBy(messenger.everything())
    const { links, pictures: named } = await needed
    await pictures.prune(await previews.prune(links, named))
  },
  translations: async () => {
    const { words } = await needed
    for (const kept of translations) await kept.prune((text) => words.has(text))
  },
  'map streets': () => keptStreets.trim(),
  'drawn pictures': () => dropDrawn(path.join(DATA, 'pictures')),
  'unfinished pictures': () => messenger.pictures.tidy(),
  'copies put aside': async () => {
    await dropAside(DATA)
    await dropAside(path.join(DATA, 'files'))
  },
  // Last, so its page opens on what's left.
  storage: () => ui.storage?.count()
})
cleaner.on('failed', (name: string, err: Error) =>
  log.warn('clean-up: ' + name + ': ' + err.message)
)
if (!chatsLost) {
  cleaner.start()
  messenger.on('forgotten', () => cleaner.run())
  messenger.on('cleared', () => cleaner.run())
}
Bare.on('exit', () => cleaner.close())

// Paused by the OS: linking sleeps too, unless something keeps ekho running
// in the background (on Android, the foreground service below). Then it
// stays up, so a linked Mac still gets the phone's messages while it's in
// a pocket.
// Leave the app from chats: set on Android, where it stays running if kept.
let leave = () => {}
// Asleep only while off screen with nothing keeping it up: also not while a
// file moves or someone waits for one. One change at a time, then it looks
// again.
async function settleLinker() {
  if (settlingLinker) return
  settlingLinker = true
  try {
    while (asleep !== !(onScreen || keptRunning() || direct?.holding === true)) {
      asleep = !asleep
      if (asleep) await linker.suspend()
      else await linker.resume()
      log.info('link: ' + (asleep ? 'asleep' : 'awake'))
      direct?.check()
    }
  } catch (err) {
    log.warn('link: ' + (err as Error).message)
  } finally {
    settlingLinker = false
  }
}
direct?.on('active', () => settleLinker())
Bare.on('suspend', () => {
  onScreen = false
  settleLinker()
})
Bare.on('resume', () => {
  onScreen = true
  settleLinker()
})

// Android's back button and edge swipe: back within ekho, and out of the app
// only from chats. Android only, so loaded only there; the macOS build defers
// it (scripts/build-macos.sh).
if (Bare.platform === 'android') {
  await starts.wait(
    'back button',
    async () => {
      const { default: back } = await import('bare-navigation-android')
      // Closing the activity ends the process, and Bare with it, so while
      // ekho is kept running, leaving only sends it to the background, as
      // home does.
      leave = () => back.close()
      back.on('back', () => {
        if (!ui.goBack()) leave()
      })
    },
    undefined
  )
}

// A chat or a message swiped sideways keeps the touch, which Android's lists
// would take as it drifts up or down. Without it, or once it fails, they do.
if (Bare.platform === 'android') {
  await starts.wait(
    'swiping',
    async () => {
      const { default: hold } = await import('bare-hold-touch-android')
      setHoldTouch((node, on) => {
        try {
          hold(node._native, on)
        } catch (err) {
          log.warn('swiping: ' + (err instanceof Error ? err.message : String(err)))
          setHoldTouch(() => {})
        }
      })
      setKeepEdge((node, width, height) => {
        try {
          hold.edge(node._native, width, height)
        } catch (err) {
          log.warn('swiping: ' + (err instanceof Error ? err.message : String(err)))
          setKeepEdge(() => {})
        }
      })
    },
    undefined
  )
}

// What Boldly (signed with its own key, checked on the Java side) can ask:
// what the radio hears and what's said in public chats, from the radio this
// phone already holds, and, once the person says so there, who's around and what
// was written to them (lib/capabilities.ts). Without the addon nobody can.
if (Bare.platform === 'android') {
  await starts.wait(
    'capabilities',
    async () => {
      const { default: capabilities } = await import('bare-capabilities-android')
      // Who else is around: each as ekho already knows it, none searched for.
      const around: AroundHere = {
        linked: () => nearby?.linked() ?? [],
        bitchat: () => bitchat?.people() ?? [],
        nicks: () => presence.nicks(),
        battery: () => ui.battery
      }
      const news = new CapabilityNews(
        {
          people: () => aroundNow(messenger, presence, around),
          radios: () =>
            Object.keys(messenger.heard.toJSON()).filter(
              (node) => node !== presence.self.node && messenger.heard.recent(node)
            ),
          radio: () => messenger.status().radio,
          battery: () => ui.battery?.level ?? null
        },
        (event) => capabilities.news(event),
        { guard: (fn) => guard('capabilities', fn) }
      )
      news.check()
      messenger.on('status', () => news.check())
      presence.on('change', () => news.check())
      messenger.on('message', (msg: Message, contact: Contact) =>
        guard('capabilities', () => news.message(msg, contact))
      )
      messenger.on('read', (contact: Contact) => guard('capabilities', () => news.read(contact)))
      capabilityNews = news
      capabilities.on('call', ({ id, caller, verb, params }) => {
        try {
          capabilities.answer(id, answer(messenger, presence, around, verb, params, { caller }))
        } catch (err) {
          const code =
            err instanceof Refused ? (err.code as 'unknown' | 'denied' | 'failed') : 'failed'
          capabilities.fail(id, code, err instanceof Error ? err.message : String(err))
        }
        log.info('capabilities: ' + caller + ' asked ' + verb)
      })
      capabilities.on('broken', (reason) => log.warn('capabilities: ' + reason))
      capabilities.ready()
    },
    undefined
  )
}

// Where this copy came from, so where its updates do. One from Play is told of
// them by Play, and gets them through its prompt.
if (Bare.platform === 'android' && updates !== null) {
  const android = await starts.wait(
    'updates from Google Play',
    async () => (await import('bare-play-update-android')).default,
    null
  )
  starts.run(
    'updates from Google Play',
    () => {
      if (android === null) return
      updates.source = sourceOf(android.installer())
      log.info('app: installed from ' + updates.source)
      ui.schedule()
      if (updates.source !== 'play') return
      playUpdate = android
      android.watch((state) => guard('updates', () => updates.play(state)))
      Bare.on('resume', () => guard('updates', () => android.check()))
    },
    undefined
  )
}

// Machines that message you: their addresses asked for once linking says
// whose they are, and what came while ekho was closed taken in.
if (machines !== null) {
  const current = machines
  ui.setMachines(current)
  let said: string | null = null
  current.on('change', () => {
    if (current.error !== null && current.error !== said) log.warn('machines: ' + current.error)
    said = current.error
    guard('machines: save', save)
  })
  const sync = () => void current.sync()
  linked.then(sync, sync)
  // The addon shows the picture you gave it while ekho is closed.
  profiling?.profiles.on('update', (key) => {
    if (isMachineKey(key as string)) sync()
  })
  // Unlinked, the machines of the phone this was linked to are not its own:
  // they know that phone's key, not ours.
  let was = linkedAtStart
  linker.on('role', (role: string) => {
    if (was && role !== 'linked') {
      guard('machines: unlinked', () => {
        for (const contact of current.all()) messenger.save(contact, false)
      })
    }
    was = role === 'linked'
    sync()
  })
  Bare.on('suspend', () => current.onScreen(false))
  Bare.on('resume', () => current.onScreen(true))
}

// Rooms you control: which there are, and what happens in them, said in their
// chats. A linked device has none: it's the phone that's let in.
if (fleets !== null) {
  ui.setFleets(fleets)
  const sync = () =>
    guard('controls', () => fleets.use(linker.linked ? [] : ui.roomContacts().map((c) => c.fleet!)))
  messenger.on('contacts', sync)
  // Unlinked, the rooms of the phone this was linked to are not its own:
  // nobody there let this device in.
  let was = linkedAtStart
  linker.on('role', (role: string) => {
    if (was && role !== 'linked') {
      guard('controls: unlinked', () => {
        for (const contact of ui.roomContacts()) messenger.forget(contact)
      })
    }
    was = role === 'linked'
    sync()
  })
  linked.then(sync, sync)
  fleets.on('identity', save)
  fleets.on('place', save)
  fleets.on('warning', ((err: Error) => log.warn('controls: ' + err.message)) as never)
  fleets.on('happened', ((key: string, { text, change, at }: Happened) =>
    guard('controls', () => {
      const contact = messenger.contacts.get('fleet:' + key)
      if (contact !== null) messenger.happened(contact, text, { change, at })
    })) as never)
  Bare.on('suspend', () => {
    guard('controls', () => fleets.onScreen(false))
    // What was running says it may have: written down before ekho can be ended.
    saveNow()
  })
  Bare.on('resume', () => guard('controls', () => fleets.onScreen(true)))
}

// A machine's code scanned with the camera, or its link tapped, opens ekho:
// asked about, never added by itself.
if (Bare.platform === 'android' && openUrl !== null) {
  const look = () =>
    guard('opening a link', () => {
      const url = heldLink() ?? opener
      opener = null
      if (url === null) return
      const invite = machineLink(url)
      if (invite !== null) return ui.addMachine(invite)
      const contact = chatOf(url)
      if (contact !== null && onboarded) ui.arrive(contact)
    })
  linked.then(look, look)
  Bare.on('resume', look)
}

// Shared from another app, with ekho open or closed: who it's for is asked,
// and nothing is sent by itself.
if (Bare.platform === 'android') {
  const android = await starts.wait(
    'sharing from other apps',
    async () => (await import('bare-files-android')).default,
    null
  )
  if (android !== null) {
    const look = () =>
      guard('sharing from other apps', () => {
        const given = android.shared()
        if (given === null) return
        ui.receive(shared(given, (file) => pickedFrom(file.fd, file.name, file.size)))
      })
    // Listening first, so one that comes in between isn't missed.
    const listen = () => {
      guard('sharing from other apps', () => android.onshared(look))
      look()
    }
    linked.then(listen, listen)
    Bare.on('resume', look)

    // The chats offered by name there.
    starts.run(
      'chats in the share menu',
      () => {
        const give = (offers: Offer[]) =>
          guard('chats in the share menu', () =>
            android.offer(offers.map((o) => ({ ...o, link: CHAT_LINK + encodeURIComponent(o.id) })))
          )
        const offered = new Offered(messenger, give, {
          on: saved?.offered ?? true,
          pinned: (c) => ui.isPinned(c),
          away: (c) => ui.isAway(c),
          files: (c) => ui.whyNoFile(c) === null,
          picture: facePicture
        })
        ui.on('pin', () => offered.check())
        ui.on('clear', () => offered.check())
        ui.offered = offered
        offered.check()
      },
      undefined
    )
  }
}

// Its notifications, once there's somewhere to show them (above).
messenger.on('turned-away', () => {
  log.info('bitchat: someone new turned away, too many wrote in the last hour')
})
messenger.names = () => [presence.self.nick, setup.nick, ...radioNames, ...bitchatNames()]
messenger.who = (node) => presence.who(node)
const notifier =
  notifications === null
    ? null
    : starts.run(
        'notifications',
        () =>
          new Notifier(messenger, notifications, {
            names: () => [
              setup.nick,
              ...radioNames,
              ...bitchatNames(),
              ...(messenger.node === null ? [] : [messenger.node])
            ],
            picture: facePicture,
            elsewhere: (msg) =>
              msg.via === 'ntfy-private' && machines?.here === true && !linker.linked
          }),
        null
      )

if (notifications !== null && notifier !== null) {
  const open = (id: number) => {
    const contact = notifier.contact(id)
    if (contact !== null) ui.arrive(contact)
    else if (notifier.isRequests(id)) ui.showRequests(true)
    window.show()
  }
  guard('notifications: opened', () => {
    notifications.on('open', (id: number) => guard('notifications: opened', () => open(id)))
    if (Bare.platform !== 'android') return
    // Tapped while ekho was closed, and not a chat it could start in.
    const id = tapped ?? tappedNote()
    tapped = null
    if (id !== null) open(id)
  })
  ui.on('requests', () => notifier.clearRequests())

  // One ask at a time: a second while the first is open would show the
  // dialog again, and two refusals make it permanent on Android.
  let asking = false
  askToNotify = () => {
    if (asking || askedNotifications || notifications.granted) return
    asking = true
    // Counted as asked only once answered, so a dialog that never showed is
    // asked again next time.
    notifications.request().then((granted: boolean) => {
      asking = false
      log.info('app: notifications ' + (granted ? 'on' : 'off'))
      askedNotifications = true
      save()
    })
  }
  if (onboarded) askToNotify()
}

// Woken while ekho is closed: a linked device that stays on pushes a
// wake-up through the user's push app (UnifiedPush) when a message comes,
// and the push addon shows it even if ekho isn't running. Android only.
// Off until the user turns it on: the addon isn't even loaded before then,
// and whatever it does wrong shows on the devices screen, never more
// (lib/waking.ts). The 0.54 setting (`waking`) isn't taken: it started on
// its own.
if (Bare.platform === 'android' && notifier !== null) {
  starts.run(
    'notifications when ekho is closed',
    () => {
      let push: any = null
      const current = new Waking(
        async () => {
          const loaded = (await import('bare-unifiedpush-android')).default
          loaded.on('wake', (wake: any) => guard('push: wake', () => notifier.wake(wake)))
          push = loaded
          contacts()
          return loaded
        },
        (s) => linker.push(s),
        {
          state: saved?.wakeups ?? null,
          rules: () =>
            rulesFor(messenger, [
              setup.nick,
              ...radioNames,
              ...(messenger.node === null ? [] : [messenger.node])
            ]),
          keeper: () => !linker.linked && linker.runsIrc(),
          remote: () => linker.pushState()
        }
      )
      waking = current
      const show = () =>
        guard('push: show', () => {
          const state = push === null ? null : push.state()
          ui.setWaking({
            status: current.status(),
            app: state?.distributor ?? null,
            apps: push === null ? [] : push.distributors(),
            reason: state?.reason ?? null
          })
        })
      // Names and notification ids for wake-ups shown while ekho is closed,
      // and who counts as saved, kept up to date.
      const contacts = () =>
        guard('push: contacts', () => {
          if (push === null) return
          push.conversations(notifier.directory())
          current.update()
        })
      current.on('refused', (reason: any) => log.warn('push: refused: ' + (reason ?? 'no reason')))
      let said: string | null = null
      current.on('change', () => {
        // Said once per reason, so the boot test and errors.log see it.
        if (current.error !== null && current.error !== said) log.warn('push: ' + current.error)
        said = current.error
        guard('push: save', save)
        show()
      })
      messenger.on('contacts', contacts)
      linker.on('runner', () => void current.start())
      linker.on('forgot', () => void current.renew())
      linker.on('change', show)
      // Back from installing a push app, or its settings.
      Bare.on('resume', () => {
        void current.start()
        show()
      })
      const begin = () => {
        // 0.54 handed the always-on device where to push without asking:
        // told to stop, until the user turns it on here.
        if (saved?.waking && !saved?.wakeups) guard('push: 0.54', () => linker.push(null))
        show()
        void current.start()
      }
      linked.then(begin, begin)
    },
    undefined
  )
}

// On Android, ekho is in front until paused: told apart from the
// background service, so notifications work even if that won't start.
if (Bare.platform === 'android' && notifier !== null) {
  Bare.on('suspend', () => (notifier.foreground = false))
  Bare.on('resume', () => (notifier.foreground = true))
}

// On a Mac, ekho is in front while its window is the key window.
if (Bare.platform === 'darwin' && notifier !== null) {
  notifier.foreground = window.native.keyWindow
  window.native.on('didBecomeKey', () => (notifier.foreground = true))
  window.native.on('didResignKey', () => (notifier.foreground = false))
}

// While ekho is off screen on Android, a foreground service keeps it running,
// so the radio and IRC stay connected and messages still arrive. Our own
// addon too, built for Android only.
const service =
  Bare.platform === 'android'
    ? await starts.wait(
        'running in the background',
        () => import('bare-foreground-service-android'),
        null
      )
    : null
// How to keep each phone maker's own app killer away from an app.
const DONT_KILL = 'https://dontkillmyapp.com/'

if (service !== null) {
  bars = (night) => guard('app: bars', () => service.bars(night))
  bars(look.current.night)
}

if (service !== null) {
  let shown: string | null = null
  let onScreen = true
  // Android lets only an app on screen start or change the service, so it
  // catches up on coming back.
  const keepRunning = () => {
    if (!onScreen) return
    const woken = waking?.status() === 'on' && linker.remoteIrc()
    // Started, not just wanted: refused or unsupported, nothing runs.
    const bluetooth = (bt !== null && bt.supported && bt.started) || bitchat?.active === true
    // Nostr and ntfy deliver to you too: without the service Android
    // freezes ekho off screen, and nothing arrives until it's opened.
    const relays =
      onboarded &&
      !linker.linked &&
      ((nostr !== null && relaysWanted().length > 0) || (ntfy !== null && setup.ntfy.length > 0))
    const listening = listen()
    const kept = background(
      wanted,
      { radio: radioLink.state, irc: ircLink.state },
      { woken, bluetooth, relays, listening }
    )
    const text = kept === null ? null : JSON.stringify(kept)
    if (text === shown) return
    // Short wakes to check the connections while the phone sleeps.
    guard('app: background checks', () => service.check(kept?.check ?? 0))
    try {
      if (kept === null) service.stop()
      else service.start(kept)
      shown = text
    } catch (err) {
      log.warn('app: background service: ' + (err as Error).message)
    }
    // Battery optimisation, Doze and vendors' app killers end a backgrounded
    // app even with a foreground service, so ask once to be left alone.
    guard('app: battery', () => {
      if (kept !== null && onboarded && !askedUnrestricted && !service.unrestricted()) {
        askedUnrestricted = true
        save()
        service.askUnrestricted()
      }
    })
  }
  // Direct messages while ekho is closed: a listener of its own that
  // carries on after a swipe, a reboot or an update. Told again each start,
  // so it knows ekho runs and keeps quiet.
  let listened: string | null = null
  const listenConfig = () =>
    listenFor({
      onboarded,
      linked: linker.linked,
      nostr: setup.nostr,
      pub: nostr?.publicKey ?? null,
      secret: nostr === null ? null : b4a.toString(nostrSecret, 'hex'),
      relays: relaysWanted(),
      contacts: messenger.contacts.all(),
      others: messenger.letIn(sharing?.everyone() ?? []),
      offered: files?.records.filter((r) => r.way === 'in').map((r) => r.id),
      picture: facePicture
    })
  const listen = () => {
    let on = false
    guard('app: listening while closed', () => {
      const config = listenConfig()
      const text = JSON.stringify(config)
      if (text !== listened) {
        service.listen(config)
        listened = text
      }
      on = config !== null
    })
    return on
  }
  keptRunning = () => shown !== null
  endService = () => {
    onScreen = false
    guard('app: background service', () => service.stop())
  }
  // Why ekho ended since the last start, oldest first, for the log only.
  guard('app: last exits', () => {
    for (const exit of service.exits().reverse()) {
      guard('app: a last exit', () => {
        const trace = exit.trace === undefined ? null : fs.readFileSync(exit.trace)
        if (exit.trace !== undefined) fs.unlinkSync(exit.trace)
        const said = 'app: ' + lastExit(exit, trace as Uint8Array | null)
        if (isFault(exit)) log.error(said)
        else log.info(said)
      })
    }
  })
  // Why ekho went last time it was listening: said once it's open again,
  // with what helps.
  guard('app: last stop', () => {
    // A feature that didn't start, or devices to link again, is said first;
    // this can wait.
    if (starts.failed.length > 0 || linker.devices.dropped) return
    const notice = stopNotice(service.lastStop(), service.unrestricted())
    if (notice === null) return
    log.info('app: ' + notice.text)
    ui.showError(
      notice.text,
      notice.action === 'battery'
        ? { label: 'allow', fn: () => guard('app: battery', () => service.askUnrestricted()) }
        : notice.action === 'how'
          ? { label: 'how', fn: () => ui.actions.openUrl(DONT_KILL) }
          : undefined
    )
  })
  // Relays and topics turned on or off are saved, so checked then.
  setupChanged = keepRunning
  const close = leave
  leave = () => (keptRunning() ? service.background() : close())
  radioLink.on('change', keepRunning)
  ircLink.on('change', keepRunning)
  waking?.on('change', keepRunning)
  // The always-on device's IRC coming and going changes whether to stay
  // awake for it.
  linker.on('change', keepRunning)
  // Bluetooth turned on or off.
  bt?.on('update', keepRunning)
  // Who the listener names or leaves out: contacts saved, renamed, muted
  // (mutes say so as contacts). Off screen only the file is written, to be
  // read when a message comes, as nothing can be started then.
  const relisten = () => {
    if (onScreen) return keepRunning()
    if (listened === null || listened === 'null') return
    guard('app: listening while closed', () => {
      const config = listenConfig()
      const text = JSON.stringify(config)
      if (text === listened) return
      service.listenWrite(config)
      listened = text
    })
  }
  messenger.on('contacts', relisten)
  ui.attachments?.files.on('offered', relisten)
  // A new picture is a new file, and the old one goes.
  profiling?.profiles.on('update', relisten)
  keepRunning()

  Bare.on('suspend', () => {
    onScreen = false
    // Not kept running, ekho may be frozen off screen and hear nothing: the
    // listener tells of messages meanwhile.
    if (!keptRunning() && listened !== null && listened !== 'null') {
      guard('app: listening while closed', () => service.listen(JSON.parse(listened!), false))
    }
  })
  Bare.on('resume', () => {
    onScreen = true
    // Told again: bound once more, and started if it went.
    listened = null
    keepRunning()
    probeSockets('a while off screen', true)
    retryRelays()
  })
  // No stop on exit: the system restarts a service whose process died, and
  // it then says ekho stopped and how to start it again.
}

function noop() {}

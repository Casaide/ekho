import native from 'bare-native'
import EventEmitter from 'bare-events'
import type Messenger from '../messenger.ts'
import type { Contact, Message, RadioChannel } from '../types.ts'
import Log from '../log.ts'
import Link from '../link.ts'
import Presence, { networkOf } from '../presence.ts'
import type { Person } from '../presence.ts'
import { overview, linkedOverview } from '../overview.ts'
import Steady from '../steady.ts'
import { LOADING, NOBODY } from './role.ts'
import type { Role } from './role.ts'
import type { Battery } from '../battery.ts'
import type { Waited } from './icons.ts'
import type Watching from '../watching.ts'
import Where from '../where.ts'
import type { Overview } from '../overview.ts'
import type { Square } from '../crop.ts'
import type Previews from '../previews.ts'
import type Translator from '../translator.ts'
import { parseLink, whoisRadio } from '../radio-link.ts'
import { parsePosition } from '../position.ts'
import type { Position } from '../position.ts'
import type { NodeUser } from '../radio-link.ts'
import { parseChannels, same } from '../channel-link.ts'
import { isWhois } from '../irc.ts'
import type { Whois } from '../irc.ts'
import { fresh } from '../setup.ts'
import theme, { turned } from '../theme.ts'
import style, { wear } from './style.ts'
import type { Setup as Choices, Server } from '../setup.ts'
import {
  avatar,
  colors,
  view,
  text,
  link,
  swipeable,
  setSwipeBack,
  clear,
  detach,
  whenUntouched,
  enter,
  drawings,
  restyle
} from './kit.ts'
import { DeviceCard, IrcForm } from './parts.ts'
import { roomOf } from './room.ts'
import { displayName, isAsked, onlyInPlaces, onlyNear, waysTo } from '../contacts.ts'
import type { Called } from '../networks.ts'
import { called, calledIn } from '../networks.ts'
import { isNear, isPlace, isTopic, NEAR, PREFER } from '../messenger.ts'
import type { Status } from '../messenger.ts'
import type { Via } from '../types.ts'
import { isRadioRoom } from '../radio-rooms.ts'
import { seedOf, keysSeed } from '../sigil.ts'
import traits from '../cards/traits.ts'
import { ground } from '../cards/colour.ts'
import { sceneHeight } from '../cards/draw.ts'
import { skyOf, FAINT } from './banner.ts'
import Chats from './chats.ts'
import Thread from './thread.ts'
import ContactScreen from './contact.ts'
import { unsendable } from './unsendable.ts'
import type { Unsendable } from './unsendable.ts'
import RadioScreen from './radio.ts'
import Settings from './settings.ts'
import MessageSettings from './message-settings.ts'
import LookSettings from './look-settings.ts'
import About from './about.ts'
import Devices from './devices.ts'
import BackupScreen from './backup.ts'
import StorageScreen from './storage.ts'
import NostrScreen from './nostr.ts'
import NtfyScreen from './ntfy.ts'
import Feed from './feed.ts'
import MachinesScreen from './machines.ts'
import ControlsScreen, { roomLine } from './controls.ts'
import type Fleets from '../fleets.ts'
import NodeScreen from './node.ts'
import SwapScreen from './swap.ts'
import ChannelScreen from './channel.ts'
import RadioSetupScreen from './radio-setup.ts'
import type { Setup as RadioWhat } from './radio-setup.ts'
import RadioSetup from '../radio-setup.ts'
import { parseSettings } from '../radio-plan.ts'
import type { RadioChange } from '../radio-settings.ts'
import type { ChannelKey } from '../channel-link.ts'
import type { Channels } from './channel.ts'
import type Machines from '../machines.ts'
import type { Invite } from 'anypath/ways'
import PlacesScreen from './places.ts'
import MapScreen from './map.ts'
import MeetScreen from './meet.ts'
import BluetoothScreen from './bluetooth.ts'
import NearScreen from './near.ts'
import ProfileScreen from './profile.ts'
import type { WakingStatus } from '../waking.ts'
import type Sharing from '../rooms.ts'
import type Profiling from '../profiling.ts'
import type PublicProfiles from '../public-profiles.ts'
import type { Shown } from '../public-profiles.ts'
import type Updates from '../updates.ts'
import type Nearby from '../nearby.ts'
import type BitchatNear from '../bitchat-near.ts'
import RadioChoice from '../radio-choice.ts'
import type { Found } from '../radio-choice.ts'
import type Direct from '../direct.ts'
import type Attachments from '../attachments.ts'
import type Offered from '../offered.ts'
import type Reads from '../reads.ts'
import type Arrivals from '../arrivals.ts'
import type Player from '../player.ts'
import type Recorder from '../recorder.ts'
import RecordingBar from './recording.ts'
import VoiceNotes from './voice.ts'
import type { Photo } from '../photos.ts'
import PhotoScreen from './photo.ts'
import GalleryScreen from './gallery.ts'
import KeptScreen from './kept.ts'
import NotesScreen from './notes.ts'
import NotesInfo from './notes-info.ts'
import SecretsScreen from './secrets.ts'
import type Secrets from '../secrets.ts'
import type Notes from '../notes.ts'
import { LONGEST as LONGEST_NOTE, length } from '../notes.ts'
import type Backups from '../backups.ts'
import type Trimmer from '../trimmer.ts'
import type BackupFolder from '../backup-folder.ts'
import type Storage from '../storage.ts'
import { biggest } from '../files.ts'
import type { FileRecord, Picked } from '../files.ts'
import { drop } from '../shared.ts'
import type { Shared } from '../shared.ts'
import type Languages from '../languages.ts'
import type GroundFile from '../ground-file.ts'
import type Streets from '../streets.ts'
import type { Code } from '../qr-image.ts'
import type Meeting from '../meet.ts'
import type { Card } from '../meet.ts'
import Setup from './setup.ts'
import FindChannels from './find-channels.ts'
import type { Listed, Listing } from '../server-channels.ts'
import LogScreen from './log.ts'
import MutedScreen from './muted.ts'
import WhatsNew from './whats-new.ts'
import ShareScreen from './share.ts'
import Onboarding from './onboarding.ts'
import { LinkCard } from './linking.ts'
import type { LinkState } from './linking.ts'

const { Clipboard, Image, Keyboard } = native

export interface UiActions {
  // A picture chosen by the user, cut square, small and as JPEG; null if
  // they cancelled. Throws where pictures can't be picked.
  // A picture picked whole (lib/crop.ts), or null if cancelled.
  pickPicture(): Promise<Uint8Array | null>
  // The square chosen of it, made small enough to send, or null if it won't
  // go that small.
  cropPicture(picture: Uint8Array, square: Square): Promise<Uint8Array | null>
  // Now by night, or by day.
  wore(night: boolean): void
  connectRadio(): void
  // Lists the radios around to pick from; one picked; or the list closed,
  // staying with the one already chosen.
  chooseRadio(): void
  pickRadio(radio: Found): void
  keepRadio(): void
  disconnectRadio(): void
  connectIrc(opts: { server: Server; nick: string; password: string; register: boolean }): void
  logOutIrc(): void
  // The paths turned on in onboarding, and the radio's channels shown or not.
  setPaths(paths: { lora: boolean; irc: boolean }): void
  setMesh(on: boolean): void
  // One of the radio's channels, by its conversation's id.
  showRoom(id: string, on: boolean): void
  finishOnboarding(): void
  toggleChannel(name: string): void
  // Ask for the server's channels, through whichever device is on IRC.
  listChannels(): void
  // Private messages over the internet, on or off; off keeps the relays.
  setNostr(on: boolean): void
  // Nostr relays, as wss:// URLs.
  addRelay(url: string): void
  // Keep what's on screen out of screenshots, or let it be in them again.
  cover(on: boolean): void
  // Your notes, copied to this relay from now on, or to none.
  copyNotes(url: string | null): void
  removeRelay(url: string): void
  // ntfy topics, as URLs.
  followTopic(url: string): void
  unfollowTopic(url: string): void
  // Bitchat location channels, as geohash cells.
  followPlace(cell: string, name?: string): void
  // Whether the map counts who's in the places on it.
  setMapPeople(on: boolean): void
  setStreets(on: boolean): void
  setPublicProfile(on: boolean): void
  unfollowPlace(cell: string): void
  // One conversation for a place and the channel a bridge copies it onto,
  // or apart again.
  linkPlace(channel: string, cell: string): void
  unlinkPlace(channel: string, cell: string): void
  // Not offered as one chat again this run.
  keepApart(cell: string): void
  // Linking devices (lib/ui/linking.ts).
  // `keeper`: for an always-on device.
  openLink(keeper?: boolean): void
  closeLink(): void
  joinLink(code: string): void
  unlink(): void
  forgetDevice(name: string): void
  // Open a link in the browser.
  openUrl(url: string): void
  // A page of the phone's own settings; null where they can't be opened.
  phoneSettings: ((page: 'bluetooth' | 'lock' | 'app') => void) | null
  // A position in the phone's own maps app, or a map in the browser.
  openMaps(position: Position): void
  // Being woken while ekho is closed (lib/waking.ts): the push app to use,
  // or off.
  pushOn(): void
  usePushApp(id: string): void
  pushOff(): void
  // Translating Bulgarian messages into English, on or off.
  toggleTranslate(): void
  // Phones close by, over Bluetooth, on or off.
  setBluetooth(on: boolean): void
  // Bitchat's chat with everyone near, over Bluetooth, and your name in it.
  setBitchat(on: boolean): void
  nameBitchat(name: string): void
  // Get the newer ekho there is, or restart into one that's here.
  update(): void
  // Close ekho, for a restore to take over when it's opened again.
  quit(): void
}

// Taps on the app's name that turn developer options on or off.
const TAPS = 7

// A carrier's way to send: a linked device's IRC is IRC.
function networkName(carrier: { name: string }): string {
  return (carrier as { network?: string }).network ?? carrier.name
}

// What a linked device last knew of its phone.
export interface Phone {
  status: Status | null
  // Contacts close by it or connected to it, by id.
  near: string[]
}

// The ways that could say someone's around, or that a room is live.
function waysSeen(contact: Contact): string[] {
  if (isPlace(contact)) return ['geo']
  if (isNear(contact)) return ['bitchat']
  if (isTopic(contact)) return ['ntfy']
  if (contact.channel) {
    if (isRadioRoom(contact)) return ['lora']
    return ['lora', 'irc', ...(contact.places.length > 0 ? ['geo'] : [])]
  }
  return [
    // A radio may show as a bridged nick on IRC too.
    ...(contact.nodes.length > 0 ? ['lora', 'irc'] : []),
    ...(contact.nicks.length > 0 ? ['irc'] : []),
    ...(contact.conversations.length > 0 ? ['near'] : []),
    ...(contact.bitchat.length > 0 ? ['bitchat'] : [])
  ]
}

// Paths as settings names them.
const LABELS: Record<string, string> = { geo: 'places', log: 'bluetooth' }

const PAGES = [
  'onboarding',
  'chats',
  'settings',
  'profile',
  'radio',
  'devices',
  'backup',
  'storage',
  'messages',
  'look',
  'about',
  'nostr',
  'ntfy',
  'machines',
  'controls',
  'node',
  'swap',
  'channel',
  'radio-setup',
  'photo',
  'gallery',
  'kept',
  'chat-kept',
  'notes',
  'secrets',
  'notes-info',
  'places',
  'map',
  'bluetooth',
  'bitchat',
  'meet',
  'thread',
  'contact',
  'setup',
  'channels',
  'log',
  'muted',
  'whats-new',
  'share'
] as const

export type Page = (typeof PAGES)[number]

// The two screens at the bottom of the stack: chats, the home, and settings.
const TABS: Page[] = ['chats', 'settings']

// What someone, or a room of machines, opens on.
const CHAT: Page[] = ['thread', 'controls']

// Every screen about whoever is selected.
const ABOUT: Page[] = [...CHAT, 'contact', 'gallery', 'chat-kept']

const NOTES: Page[] = ['notes', 'secrets', 'notes-info']

// Being woken while ekho is closed, as the devices screen shows it: where
// it stands, the push app in use, and those installed.
export interface Waking {
  status: WakingStatus
  app: string | null
  apps: { id: string; name: string }[]
  // Why the push app refused, as it said it (`refused`).
  reason?: string | null
}

// A screen to go back to, and who its conversation or info was with.
interface Below {
  page: Page
  contact: string | null
  // The radio's link that was open.
  link?: Ui['link']
  // What the radio channel screen was for.
  channel?: Channels
  // Which of the radio's settings.
  radioWhat?: RadioWhat
}

// What the radio told us about itself, for the radio screen.
export interface RadioInfo {
  longName: string | null
  shortName: string | null
  region: string | null
  preset: string | null
  channels: RadioChannel[]
}

// The version in package.json, which only a release's build changes.
const UNRELEASED = '0.1.0'

// Pages with a bar at the foot, besides chats.
const FOOTED: Page[] = [...CHAT, 'notes']
// Pages under your own landscape.
const BANNERED: Page[] = ['chats', 'settings']
// Pages with something being written or chosen on them, which a page built anew
// would lose.
const MAKING: Page[] = [
  'backup',
  'bitchat',
  'devices',
  'profile',
  'channel',
  'radio-setup',
  'contact',
  'swap',
  'secrets',
  'map',
  'nostr',
  'ntfy',
  'machines',
  'places',
  'share',
  'node',
  'meet',
  'radio',
  'kept',
  'chat-kept'
]
// How long a channel joined through the phone may take, and still open.
const JOINS = 15_000
// How long a nick's radio is waited for before IRC is asked again.
const ASK_AGAIN = 60_000
// And until it's asked again who somebody on IRC is.
const REAL_AGAIN = 60 * 60_000

// How long after coming back on screen the keyboard opening is Android
// putting it back.
const RETURNING = 1000

// How soon something new is drawn, and the longest it waits while more keeps
// coming, both in ms.
const SOON = 100
const SLOWEST = 1000
// How long between two drawings of a room, in ms.
const ROOM = 100

// Below this width, one screen at a time; above, panes side by side.
const COMPACT = 700

// Events: select (contact | null), when the open conversation changes; whois
// (nick, info), a linked device's answer from the phone; clear
// (contact), when one is swiped off the chats list; requests, when message
// requests are opened.
//
// The whole app view, after the mockups. On a phone: one screen at a time,
// chats at the bottom, with settings, conversation, contact, each path's
// screen and the log on top of it. No tab bar: settings opens from chats. On a desktop: the tab's list on the left, the
// open screen in the middle, and the contact on the right when there's room.
// Where each page's screen is kept.
const SCREENS = {
  onboarding: '_onboarding',
  chats: '_chats',
  settings: '_settings',
  messages: '_messages',
  look: '_look',
  about: '_about',
  radio: '_radio',
  devices: '_devices',
  backup: '_backup',
  storage: '_storage',
  nostr: '_nostr',
  ntfy: '_ntfy',
  machines: '_machines',
  controls: '_controls',
  node: '_node',
  swap: '_swap',
  photo: '_photo',
  gallery: '_gallery',
  kept: '_kept',
  'chat-kept': '_chatKept',
  notes: '_notes',
  'notes-info': '_notesInfo',
  secrets: '_secrets',
  channel: '_channel',
  'radio-setup': '_radioSetup',
  places: '_places',
  map: '_map',
  bluetooth: '_bluetooth',
  bitchat: '_near',
  profile: '_profile',
  meet: '_meet',
  contact: '_contact',
  setup: '_setup',
  channels: '_findChannels',
  log: '_log',
  muted: '_muted',
  'whats-new': '_whatsNew',
  share: '_share',
  thread: '_thread'
} as const satisfies Record<Page, string>

type Built = { root: any; render(): void }
type Later = (typeof SCREENS)[Page] | '_feed' | '_side' | 'device' | 'form' | 'linkCard'

export default class Ui extends EventEmitter {
  messenger: Messenger
  actions: UiActions
  log: Log
  radio: Link
  // Which radio is this device's, and those to pick from.
  choice: RadioChoice
  irc: Link
  presence: Presence
  // The channels the IRC server lists, null until it has, and whether the list
  // is on its way (lib/server-channels.ts).
  serverList: Listed[] | null
  listing: Listing
  // A channel being joined through the phone, to open once it is.
  _opening: { id: string; page: Page; selected: Contact | null; until: number } | null
  // Link previews, where links can be fetched; null in tests and offline.
  previews: Previews | null
  translator: Translator | null
  // Conversations swiped off the chats list, by id, with when: each comes
  // back with a newer message.
  cleared: Record<string, number>
  // The chats pinned to the top of the list, by contact id. Saved (`pin`).
  pinned: string[]
  // What you write can go out in these, where translators run.
  languages: Languages | null
  // Draws the map's background; null where it can't be.
  ground: GroundFile | null
  // Streets for a close look at it; null where they can't be.
  streets: Streets | null
  // Draws a QR code to a file; null where it can't be.
  code: (value: string) => Code | null
  // The language each chat's goes out in, by contact id; none, as typed.
  // Saved (`writesIn`).
  writesIn: Record<string, string>
  // A translated message shows both: the Bulgarian, and the English under
  // it, to learn from. Saved (`originals`).
  originals: boolean
  // How fast voice notes play. Saved (`speed` on their player).
  voiceSpeed: number
  // Links people send show what they lead to by themselves, which tells each
  // site our address; off, each waits for a tap. Saved (`loadLinks`).
  loadLinks: boolean
  // Whether this device is on any network (lib/internet.ts); set by the app.
  onNetwork: () => boolean
  // Names show without the ending a bridge gives them (`lena|mt`), an icon of
  // the network in its place. Saved (`networkIcons`).
  networkIcons: boolean
  // A colour for every name in a room, or only for contacts'. Saved (`nameColors`).
  nameColors: boolean
  // Ticks by our messages in place of words. Saved (`ticks`).
  ticks: boolean
  // Telling each other what was read (lib/reads.ts), on a device that sends.
  reads: Reads | null
  // Telling contacts what came (lib/arrivals.ts), the same.
  arrivals: Arrivals | null
  // Chats in Android's share menu (lib/offered.ts), where there is one.
  offered: Offered | null
  // Phones close by, where Bluetooth is: null in tests and elsewhere.
  nearby: Nearby | null
  // Bitchat's Bluetooth chat, where this device can join it.
  bitchat: BitchatNear | null
  // What's shown as on or off, without flickering while things connect.
  steady: Steady
  // As last known, on a linked device, until the phone says.
  phone: Phone | null
  // Who's around, during `_recheck` only.
  _people: Person[] | null
  // Direct connections over the internet, on a device with paths of its own.
  direct: Direct | null
  attachments: Attachments | null
  // Playing voice notes, and recording them, where this device does.
  voices: VoiceNotes | null
  recording: RecordingBar | null
  // The photo looked at, its message, and whether it was opened away from its
  // chat.
  looking: { msg: Message; photo: Photo; away: boolean } | null
  // Backing up and restoring; null until it's started, and on a linked device.
  backups: Backups | null
  // Those saved by themselves, and when the last one was.
  backupFolder: BackupFolder | null
  // How long private chats are kept; null until it's started.
  trimmer: Trimmer | null
  // What ekho takes on the disk; the app sets it once it starts.
  storage: Storage | null
  // Your notes, once they've loaded; null on a linked device.
  notes: Notes | null
  // Those behind the screen lock; null where there's none to keep them.
  secrets: Secrets | null
  radioInfo: RadioInfo
  // A change to its settings, and which of them its screen is for.
  radioSetup: RadioSetup
  radioWhat: RadioWhat
  // The radio's battery, or the phone's radio's when linked; null while
  // there's none to say.
  battery: Battery | null
  // Where radios last said they were, for the map.
  where: Where
  watching: Watching | null
  // How the user set ekho up; changed through actions, read here.
  setup: Choices
  // The window's, in points.
  width: number
  compact: boolean
  // On screen: off while Android has the app paused.
  visible: boolean
  // In front: off on a desktop while another window is, as nobody reads this one.
  front: boolean
  // When it last came back on screen.
  _returned: number
  // The info pane beside a conversation: only once asked for, then until closed.
  info: boolean
  page: Page
  // False until onboarding is finished, by its last step or by leaving it.
  onboarded: boolean
  tab: Page
  selected: Contact | null
  // Adding someone in person, while it lasts.
  meeting: Meeting | null
  // Profiles and pictures, once they've loaded; null while they're off.
  profiling: Profiling | null
  // What's shared with everyone in a private channel, once it's loaded.
  sharing: Sharing | null
  // Profiles anyone may see, on a device with relays of its own; null on a
  // linked one.
  publics: PublicProfiles | null
  // Whether there's a newer ekho, once that's started.
  updates: Updates | null
  // The theme on, by name (lib/theme.ts).
  theme: string
  // Whose colours the pages are in: your own card's seed.
  _worn: string
  // Developer options (the log) shown: hidden from everyone else, turned on
  // by tapping the app's name in settings seven times.
  developer: boolean
  // Machines that message you, on a device with paths of its own; and the one
  // being added, until you say yes.
  machines: Machines | null
  adding: Invite | null
  // The key of a room's Master Control, pasted, waiting for the same.
  addingFleet: string | null
  // The rooms you control, once their feature started.
  fleets: Fleets | null
  // The radio in a Meshtastic link that's open, who sent it, by id, and
  // whether that's proven.
  link: { user: NodeUser; from: string | null; proven: boolean } | null
  // What the radio channel screen is for.
  channel: Channels
  // Shared from another app, until you say who it's for.
  incoming: Shared | null
  // This build's version; a build that isn't a release has none to give.
  version: string | null
  root: any

  // Built by _build, from the constructor and again on a theme change.
  device!: DeviceCard
  form!: IrcForm
  linkCard!: LinkCard
  linking: LinkState
  // Being woken while ekho is closed, on Android; null elsewhere.
  waking: Waking | null

  // The screens below this one, to go back to.
  _history: Below[]
  // The conversation last opened, to open again on starting: someone's info
  // isn't one.
  reading: string | null
  // How deep the screen last shown was, to slide the next one the right way.
  _depth: number
  // Shown without sliding in (`arrive`).
  _still: boolean
  // The radio behind each IRC nick a whois was asked about, by nick
  // lowercase, null when it isn't one; and when each not answered yet was
  // asked about.
  _radios: Map<string, { id: string; takes: boolean } | null>
  _asked: Map<string, number>
  // When each nick's real name was asked for.
  _reals: Map<string, number>
  // Taps on the app's name in settings, towards developer options.
  _taps: number
  _banner: any
  _typing: boolean
  // The phone went dark or light while something was being written.
  _late: boolean
  _error: { message: string; action?: { label: string; fn: () => void } } | null
  _stage: any
  _pages: any
  // Room under them for the phone's own bar, or its keyboard.
  _below: string | number
  _scene: any
  _sceneKey!: string
  _left: any
  _center: any
  _right: any
  _panes: any
  _hint: any
  _pending: ReturnType<typeof setTimeout> | null
  // How long the last scheduled redraw waited, and when it was drawn.
  _gap: number
  _drawn: number
  _held: boolean
  _redraw: () => void
  _darken: () => void
  // The next drawing of the room looked at, and when the last was.
  _room: ReturnType<typeof setTimeout> | null
  _roomDrawn: number
  // Somebody's public profile came.
  _found: () => void

  // Built by _build too.
  // The town they said is theirs, by its area, while ekho is open: where the
  // map starts with nothing better.
  town: string | null = null
  // Those built so far, by name (`_later`).
  _made!: Map<string, Built>
  _chats!: Chats
  _thread!: Thread
  // An ntfy topic's alerts, in the conversation's place.
  _feed!: Feed
  _contact!: ContactScreen
  _side!: ContactScreen
  _settings!: Settings
  _messages!: MessageSettings
  _look!: LookSettings
  _about!: About
  _radio!: RadioScreen
  _devices!: Devices
  _backup!: BackupScreen
  _storage!: StorageScreen
  _nostr!: NostrScreen
  _ntfy!: NtfyScreen
  _machines!: MachinesScreen
  _controls!: ControlsScreen
  _node!: NodeScreen
  _swap!: SwapScreen
  _photo!: PhotoScreen
  _gallery!: GalleryScreen
  _kept!: KeptScreen
  _chatKept!: KeptScreen
  _notes!: NotesScreen
  _notesInfo!: NotesInfo
  _secrets!: SecretsScreen
  _covered: boolean
  _channel!: ChannelScreen
  _radioSetup!: RadioSetupScreen
  _places!: PlacesScreen
  _map!: MapScreen
  _meet!: MeetScreen
  _bluetooth!: BluetoothScreen
  _near!: NearScreen
  _profile!: ProfileScreen
  _setup!: Setup
  _findChannels!: FindChannels
  _log!: LogScreen
  _muted!: MutedScreen
  _whatsNew!: WhatsNew
  _share!: ShareScreen
  _onboarding!: Onboarding

  constructor(
    messenger: Messenger,
    actions: UiActions,
    opts: {
      compact?: boolean
      setup?: Choices
      log?: Log
      onboarded?: boolean
      radio?: Link
      choice?: RadioChoice
      irc?: Link
      presence?: Presence
      previews?: Previews
      translator?: Translator
      cleared?: Record<string, number>
      pinned?: string[]
      languages?: Languages
      ground?: GroundFile
      streets?: Streets
      code?: (value: string) => Code | null
      writesIn?: Record<string, string>
      originals?: boolean
      voiceSpeed?: number
      loadLinks?: boolean
      networkIcons?: boolean
      nameColors?: boolean
      ticks?: boolean
      where?: Where
      watching?: Watching
      nearby?: Nearby
      steady?: Steady
      phone?: Phone | null
      // The theme by name; the first one when not given.
      theme?: string
      developer?: boolean
      version?: string
      // Nothing drawn before `release`, or this turn ends: as ekho starts, what
      // it's given would each draw the page again.
      held?: boolean
    } = {}
  ) {
    super()

    this._held = opts.held ?? false
    if (this._held) setTimeout(() => this.release(), 0)

    this.messenger = messenger
    this.actions = actions
    this.log = opts.log ?? new Log()
    // Idle links stand in where none are given.
    this.radio = opts.radio ?? new Link('radio', () => new Promise(() => {}))
    this.choice = opts.choice ?? new RadioChoice()
    this.irc = opts.irc ?? new Link('irc', () => new Promise(() => {}))
    this.presence = opts.presence ?? new Presence(messenger.heard)
    this.serverList = null
    this._opening = null
    this.listing = 'none'
    this.previews = opts.previews ?? null
    this.translator = opts.translator ?? null
    this.cleared = opts.cleared ?? {}
    this.pinned = opts.pinned ?? []
    this.languages = opts.languages ?? null
    this.ground = opts.ground ?? null
    this.streets = opts.streets ?? null
    this.code = opts.code ?? (() => null)
    this.writesIn = opts.writesIn ?? {}
    this.originals = opts.originals ?? false
    this.voiceSpeed = opts.voiceSpeed ?? 1
    this.loadLinks = opts.loadLinks ?? true
    this.onNetwork = () => true
    this.networkIcons = opts.networkIcons ?? true
    this.nameColors = opts.nameColors ?? true
    this.ticks = opts.ticks ?? false
    this.reads = null
    this.arrivals = null
    this.offered = null
    this.where = opts.where ?? new Where()
    this.watching = opts.watching ?? null
    this.nearby = opts.nearby ?? null
    this.bitchat = null
    this.steady = opts.steady ?? new Steady()
    this.phone = opts.phone ?? null
    this._people = null
    this.direct = null
    this.attachments = null
    this.voices = null
    this.recording = null
    this.looking = null
    this.backups = null
    this.backupFolder = null
    this.trimmer = null
    this.storage = null
    this.notes = null
    this.secrets = null
    this._covered = false
    this.radioSetup = new RadioSetup()
    this.radioSetup.on('change', () => this.schedule())
    this.radioWhat = 'country'
    this.radioInfo = { longName: null, shortName: null, region: null, preset: null, channels: [] }
    this.battery = null
    this.setup = opts.setup ?? fresh()
    this.width = 390
    this.compact = opts.compact ?? false
    this.visible = true
    this.front = true
    this._returned = 0
    this.info = false
    this.onboarded = opts.onboarded !== false
    this.page = this.onboarded ? 'chats' : 'onboarding'
    this.tab = 'chats'
    this.selected = null
    this.meeting = null
    this.profiling = null
    this.publics = null
    this.updates = null
    this.sharing = null
    this.machines = null
    this.adding = null
    this.addingFleet = null
    this.fleets = null
    this.link = null
    this.channel = null
    this._radios = new Map()
    this._asked = new Map()
    this._reals = new Map()
    this.incoming = null

    this.linking = {
      role: 'alone',
      code: null,
      devices: [],
      keeper: null,
      joining: false,
      online: false,
      error: null
    }
    this.waking = null

    this._history = []
    this.reading = null
    this._depth = 0
    this._still = false
    this._pending = null
    this._gap = 0
    this._drawn = 0
    this._redraw = () => this.render()
    this._darken = () => this.darkened()
    this._room = null
    this._roomDrawn = 0
    this._found = () => this.schedule()
    setSwipeBack(() => this.swipeBack())
    this._worn = this.ownSeed()
    wear(opts.theme, traits(this._worn).paper)
    this.theme = theme.current.theme.name
    this._typing = false
    this._late = false
    this._error = null
    this.developer = opts.developer ?? false
    this.version = opts.version === undefined || opts.version === UNRELEASED ? null : opts.version
    this._taps = 0
    this.root = view({
      flex: 1,
      flexDirection: 'column-reverse',
      backgroundColor: colors.ground,
      paddingTop: 'env(safe-area-inset-top)'
    })
    this._below = 'env(safe-area-inset-bottom)'
    this._build()

    // Lift everything above the on-screen keyboard while it's open. On
    // Android the window itself stays put (`adjustNothing` in the manifest):
    // moved by both, the row with the lock and send ends up under the keys.
    // Before Android 15 it hears of the keyboard only edge to edge
    // (EdgeToEdge.java).
    Keyboard.on('change', ({ height }: { height: number }) => this._keyboard(height))

    // Events come in bursts (a busy channel, people joining and leaving the
    // bridge): redraw once for each burst, not once for each event.
    messenger.on('contacts', () => {
      this._if('_thread')?.moved()
      this.schedule()
    })
    messenger.on('message', (_msg: Message, contact: Contact) => {
      // A message arriving in the open conversation is read already.
      if (this._reading(contact)) this.messenger.markRead(contact)
      // Swiped away until now, whenever the message says it was sent.
      delete this.cleared[contact.id]
      this.schedule()
    })
    messenger.on('update', () => this.schedule())
    // Two people joined into one: what was being written to one is the other's.
    messenger.on('merged', (from: string, to: string) => {
      this._if('_thread')?.joined(from, to)
      this._if('_contact')?.joined(from, to)
      this._if('_side')?.joined(from, to)
      if (this.selected?.id === from) this.selected = messenger.contacts.get(to)
      if (this.reading === from) this.reading = to
    })
    messenger.on('forgotten', (id: string) => this._if('_thread')?.forget(id))
    messenger.on('parted', (id: string) => this._chats.left(id))
    messenger.on('status', () => this.schedule())
    messenger.on('read', () => this.schedule())
    messenger.on('hidden', () => this.schedule())
    // A new state shows at once, as it's often a button just tapped; how far
    // it is, in its turn.
    let radio = this.radio.state
    this.radio.on('change', () => {
      const changed = this.radio.state !== radio
      radio = this.radio.state
      if (changed) this.render()
      else this.schedule()
    })
    // Connected anew, perhaps to another server: nicks may be others there.
    let irc = this.irc.state
    this.irc.on('change', () => {
      const changed = this.irc.state !== irc
      irc = this.irc.state
      if (changed && irc === 'on') {
        this._radios.clear()
        this._asked.clear()
      }
      if (changed) this.render()
      else this.schedule()
    })
    this.presence.on('change', () => {
      this._if('_thread')?.moved()
      this.schedule()
    })
    this.steady.on('change', () => this.schedule())
    // Only while it shows: a busy mesh says where it is all day.
    this.where.on('change', () => {
      const shows = this.page === 'map' || (this.page === 'thread' && this._thread.placed)
      if (shows) this.schedule()
    })
    this.languages?.on('change', () => this._if('_thread')?.renderCompose())
    this.languages?.on('translated', () => this._if('_thread')?.renderCompose())
    this.translator?.on('change', () => this.schedule())
    this.translator?.on('translated', () => {
      this._if('_thread')?.invalidate(null)
      this.schedule()
    })
    this.previews?.on('preview', (url: string) => {
      this._if('_thread')?.invalidate(url)
      this.schedule()
    })
    this.previews?.on('cleared', () => this.schedule())
    this.previews?.on('held', () => {
      if (this.page === 'gallery') this.schedule()
    })
    this.log.on('entry', () => {
      // Its log shows there to developers; a server says hundreds of lines.
      if (this.page === 'setup' && this.developer) this.schedule()
    })

    this.render()
  }

  _keyboard(height: number): void {
    this._typing = height > 0
    this._below = height > 0 ? height : 'env(safe-area-inset-bottom)'
    this._pages.style = { ...this._pages.style, paddingBottom: this._below }
    // Typing a reply: the conversation moves up with the keyboard. Just back
    // on screen, Android opened it again, not the reader: they stay where
    // they were reading.
    const typing = Date.now() - this._returned > RETURNING
    if (height > 0 && typing && this._screenFor(this.page) === this._thread) this._thread.toEnd()
    if (height > 0 && typing && this.page === 'notes' && !this._notes.searching) this._notes.toEnd()
  }

  // A screen built the first time it's asked for: all of them at once is most of
  // what ekho does as it opens.
  _later(name: Later, make: () => Built): void {
    Object.defineProperty(this, name, {
      configurable: true,
      enumerable: true,
      get: () => {
        const screen = make()
        Object.defineProperty(this, name, {
          configurable: true,
          enumerable: true,
          writable: true,
          value: screen
        })
        this._made.set(name, screen)
        return screen
      }
    })
  }

  // One of them, or null while nothing has asked for it.
  _if<K extends Later>(name: K): Ui[K] | null {
    return (this._made.get(name) as Ui[K] | undefined) ?? null
  }

  // Those opened most, built once ekho is up, so a tap on one doesn't wait.
  warm(): void {
    const next = (['_thread', '_contact', '_settings', '_notes', '_map'] as const).find(
      (name) => !this._made.has(name)
    )
    if (next === undefined) return this._chats.warm()
    void this[next]
    setTimeout(() => this.warm(), 100)
  }

  // Every screen and the frame around them, built in the theme's colours.
  _build(): void {
    this._made = new Map()
    this._later('device', () => new DeviceCard(this))
    this._later('form', () => new IrcForm(this))
    this._later('linkCard', () => new LinkCard(this))
    this._chats = new Chats(this)
    this._made.set('_chats', this._chats)
    this._later('_thread', () => {
      const thread = new Thread(this)
      if (this.recording !== null) thread.setRecording(this.recording)
      return thread
    })
    this._later('_feed', () => new Feed(this))
    this._later('_contact', () => new ContactScreen(this))
    this._later('_side', () => new ContactScreen(this, { side: true }))
    this._later('_settings', () => new Settings(this))
    this._later('_messages', () => new MessageSettings(this))
    this._later('_look', () => new LookSettings(this))
    this._later('_about', () => new About(this))
    this._later('_radio', () => new RadioScreen(this))
    this._later('_devices', () => new Devices(this))
    this._later('_backup', () => new BackupScreen(this))
    this._later('_storage', () => new StorageScreen(this))
    this._later('_nostr', () => new NostrScreen(this))
    this._later('_ntfy', () => new NtfyScreen(this))
    this._later('_machines', () => new MachinesScreen(this))
    this._later('_controls', () => new ControlsScreen(this))
    this._later('_node', () => new NodeScreen(this))
    this._later('_swap', () => new SwapScreen(this))
    this._later('_photo', () => new PhotoScreen(this))
    this._later('_gallery', () => new GalleryScreen(this))
    this._later('_kept', () => new KeptScreen(this, false))
    this._later('_chatKept', () => new KeptScreen(this, true))
    this._later('_notes', () => new NotesScreen(this))
    this._later('_notesInfo', () => new NotesInfo(this))
    this._later('_secrets', () => new SecretsScreen(this))
    this._later('_channel', () => new ChannelScreen(this))
    this._later('_radioSetup', () => new RadioSetupScreen(this))
    this._later('_places', () => new PlacesScreen(this))
    this._later('_map', () => new MapScreen(this))
    this._later('_meet', () => new MeetScreen(this))
    this._later('_bluetooth', () => new BluetoothScreen(this))
    this._later('_near', () => new NearScreen(this))
    this._later('_profile', () => new ProfileScreen(this))
    this._later('_setup', () => new Setup(this))
    this._later('_findChannels', () => new FindChannels(this))
    this._later('_log', () => new LogScreen(this))
    this._later('_muted', () => new MutedScreen(this))
    this._later('_whatsNew', () => new WhatsNew(this))
    this._later('_share', () => new ShareScreen(this))
    this._later('_onboarding', () => new Onboarding(this))

    // Errors show here, above an app that keeps working.
    this._banner = view({ display: 'none' })
    // Swiping right on empty space goes back, as on any pressable thing.
    this._stage = swipeable(view({ flex: 1 }))
    this._left = view({ width: 320 })
    this._center = swipeable(view({ flex: 1 }))
    this._right = view({ width: 320 })
    this._hint = text(style.say('pick a chat'), { color: colors.muted, fontSize: 15, padding: 24 })
    this._panes = view({ flex: 1, flexDirection: 'row' }, [
      this._left,
      view({ width: 1, backgroundColor: colors.line }),
      this._center,
      view({ width: 1, backgroundColor: colors.line }),
      this._right
    ])

    // The landscape every page stands on, behind all of it.
    this._scene = new Image()
    this._scene.style = { position: 'absolute', right: 0, display: 'none' }
    this._sceneKey = ''
    this._pages = view({ flex: 1, backgroundColor: colors.ground, paddingBottom: this._below }, [
      this._scene,
      this._stage,
      this._panes
    ])

    // Drawn last, as a page's landscape reaches up past its own top; the root
    // stacks upwards, so it's over the page all the same.
    this.root.appendChild(this._pages)
    this.root.appendChild(this._banner)
  }

  // A tap on the app's name in settings: the seventh turns developer
  // options on or off, as on Android. `developer` tells whoever saves it.
  tapName(): void {
    this._taps++
    if (this._taps < TAPS) return
    this._taps = 0
    this.developer = !this.developer
    if (!this.developer) {
      this._history = this._history.filter(({ page }) => page !== 'log')
      if (this.page === 'log') {
        this.page = this.tab
        this._history = []
      }
    }
    this.emit('developer', this.developer)
    this.render()
  }

  // By day, by night or as the phone, by name. `theme` tells whoever saves it.
  setTheme(name: string): void {
    this._wear(name)
    this.emit('theme', this.theme)
  }

  // The phone went dark or light.
  darkened(): void {
    if (this.theme !== 'auto' || !turned() || whenUntouched(this._darken)) return
    // Something being written or chosen would be gone: once it's left, then.
    if (this._making()) return void (this._late = true)
    this._late = false
    this._wear(this.theme)
  }

  _making(): boolean {
    return this._typing || MAKING.includes(this.page)
  }

  // Put it on, and build every screen again in it: each reads the colours as
  // it's built. Where you are stays: the page and how far down settings, the
  // open conversation, what IRC listed, the step of the first run.
  _wear(name: string): void {
    this._worn = this.ownSeed()
    wear(name, traits(this._worn).paper)
    this.theme = theme.current.theme.name
    this.actions.wore(theme.current.night)
    const old = [...this._made.values()]
    const { requests, connected } = this._chats
    const drafts = this._if('_thread')?.drafts()
    const settings = this._if('_settings')?.at
    const past = this._if('_backup')?.kept()
    const first = this._if('_onboarding')?.kept()
    const login = this._if('form')?.kept()
    const channel = this._if('_setup')?.typed
    const writing = this._if('_notes')?.kept()
    this._if('_log')?.close()
    this._if('_thread')?.close()
    this._if('_feed')?.close()
    this._if('_notes')?.close()
    this._if('_secrets')?.close()
    this._if('_map')?.close()
    clear(this.root)
    for (const screen of old) if (!screen.root.destroyed) screen.root.destroy()
    this.root.style = { ...this.root.style, backgroundColor: colors.ground }
    this._build()
    // What was being recorded goes on under a new one.
    const bar = this.recording
    if (bar !== null) {
      bar.close()
      this.recording = new RecordingBar(this, bar.recorder)
      this.recording.to = bar.to
      this.recording.told = bar.told
    }
    if (drafts !== undefined) this._thread.restore(drafts)
    if (writing !== undefined) this._notes.restore(writing)
    this._chats.requests = requests
    this._chats.connected = connected
    if (first !== undefined) this._onboarding.restore(first)
    if (login !== undefined) this.form.restore(login)
    if (channel) this._setup.typed = channel
    if (this._error !== null) this.showError(this._error.message, this._error.action)
    if (settings !== undefined) this._settings.at = settings
    if (past !== undefined) this._backup.restore(past)
    this.render()
  }

  // Navigation.

  open(page: Page): void {
    // Opened to look at, whatever was being chosen on it.
    if (page === 'map' && this.page === 'map') this._if('_map')?.left()
    if (TABS.includes(page)) {
      this.tab = page
      this._history = []
    } else if (page !== this.page) {
      this._history.push(this._here())
    }
    // The log, setting up the radio and adding someone in person sit over
    // onboarding, and go back to it. Anything else (a conversation, from
    // meeting someone) leaves it, so it's finished: saved, it never shows
    // again after a restart.
    const over = page === 'log' || page === 'meet' || page === 'radio-setup'
    if (over && this.page === 'onboarding') {
      this._history = [{ page: 'onboarding', contact: null }]
    } else if (!this.onboarded && page !== 'onboarding' && !over) {
      this.onboarded = true
      this.actions.finishOnboarding()
      this.page = page
      return this._waited()
    }
    this.page = page
    this.render()
  }

  // The first run is over: a machine's link, or a share, that came meanwhile.
  _waited(): void {
    // The link over the share, which is let go once nothing leads back to it.
    if (this.incoming !== null) this.open('share')
    if (this.adding !== null) this.open('machines')
    this.render()
  }

  // Message requests in place of chats, or chats again. Opening them counts
  // as seeing them: `requests` tells whoever notified of them.
  showRequests(on: boolean): void {
    this._chats.requests = on
    this._chats.connected = false
    if (on) this.emit('requests')
    if (this.page !== 'chats') this.open('chats')
    else this.render()
  }

  // Same as open, by the name the tests and app used before.
  show(page: Page): void {
    this.open(page)
  }

  // Back, from a swipe or Android's back gesture: from a screen on top to the
  // one below, to the step before in onboarding, or to chats from another
  // tab. False when there's nowhere to go back to (chats, the first step of
  // onboarding), so Android can leave the app.
  goBack(): boolean {
    if (this.page === 'onboarding') return this._onboarding.back()
    if (this.page === 'meet') {
      this._leaveMeet()
    }
    if (this.page === 'chats' && this._chats.searching) {
      this._chats.search(false)
      return true
    }
    if (this.page === 'chats' && this._chats.connected) {
      this._chats.connect(false)
      return true
    }
    if (this.page === 'chats' && this._chats.requests) {
      this.showRequests(false)
      return true
    }
    if (this.page === 'chats') return false
    // Not now: it isn't asked again later.
    if (this.page === 'machines') this.adding = this.addingFleet = null
    if (this.page === 'controls' && this._controls.asking) {
      this._controls.cancel()
      return true
    }
    if (this.page === 'storage' && this._storage.chat !== null) {
      this._storage.look(null)
      return true
    }
    if (this.page === 'share') this._unshare()
    if (this.page === 'profile' && this._profile.form.pick.cropping) {
      this._profile.form.pick.cancel()
      return true
    }
    if (this.page === 'contact' && this._contact.pick.cropping) {
      this._contact.pick.cancel()
      return true
    }
    if (this.page === 'thread' && this._thread.menu.open) {
      this._thread.menu.back()
      return true
    }
    if (this.page === 'thread' && this._thread.offers.open) {
      this._thread.offers.dismiss()
      return true
    }
    if (this.page === 'thread' && this._thread.dismiss()) return true
    if (this.page === 'notes' && this._notes.dismiss()) return true
    if (this.page === 'secrets' && this._secrets.dismiss()) return true
    if (TABS.includes(this.page)) this.open('chats')
    else this.back()
    return true
  }

  swipeBack(): void {
    this.goBack()
  }

  // A conversation or info comes back with who it was with; one with someone
  // who's gone since is passed over.
  back(): void {
    this._down()
    this.render()
  }

  // To what's below, past anyone gone meanwhile.
  _down(): void {
    const below = this._step()
    if (below !== undefined && below.contact !== null) {
      this._return(this.messenger.contacts.get(below.contact)!)
    }
  }

  // The page below in place of this one, its chat not opened: nobody reads it
  // on the way past.
  _step(): Below | undefined {
    const { contacts } = this.messenger
    let below = this._history.pop()
    while (below !== undefined && below.contact !== null && contacts.get(below.contact) === null) {
      below = this._history.pop()
    }
    this.page = below?.page ?? this.tab
    if (below?.link !== undefined) this.link = below.link
    if (below?.channel !== undefined) this.channel = below.channel
    if (below?.radioWhat !== undefined) this.radioWhat = below.radioWhat
    return below
  }

  _return(contact: Contact): void {
    if (this.selected?.id !== contact.id) {
      this.selected = contact
      this.emit('select', contact)
    }
    if (CHAT.includes(this.page)) this.reading = contact.id
    if (this.page !== 'thread') return
    if (this._thread.shows(contact)) this._thread.keep()
    else this._thread.opened(contact)
    this.messenger.markRead(contact)
  }

  // This screen, to come back to.
  _here(): Below {
    const contact = ABOUT.includes(this.page) ? (this.selected?.id ?? null) : null
    return {
      page: this.page,
      contact,
      ...(this.page === 'node' ? { link: this.link } : {}),
      ...(this.page === 'channel' ? { channel: this.channel } : {}),
      ...(this.page === 'radio-setup' ? { radioWhat: this.radioWhat } : {})
    }
  }

  // Someone's info over whatever is open, without opening their conversation:
  // back is where you were.
  showInfo(contact: Contact): void {
    const here = this._here()
    if (here.page !== 'contact' || here.contact !== contact.id) this._history.push(here)
    this.selected = contact
    this.page = 'contact'
    this.render()
  }

  // From a list beside what's open: nothing it was over is below it.
  pick(contact: Contact): void {
    if (!this.compact && ABOUT.includes(this.page)) {
      this._history = []
      this.page = this.tab
    }
    this.goTo(contact)
  }

  // From a tap: its page at once, and what's in it straight after.
  goTo(contact: Contact): void {
    this.select(contact, true)
  }

  // From a notification, or as ekho starts: in its place at once, with
  // nothing before it sliding away.
  arrive(contact: Contact): void {
    this._still = true
    this.select(contact)
    this._still = false
  }

  select(contact: Contact | null, soon = false): void {
    // Nothing to write to them alone: who they are, and where they're met.
    if (contact !== null && onlyInPlaces(contact)) return this.showInfo(contact)
    // Over whoever's info or chat what was shared was opened from.
    while (this.page === 'gallery') this._step()
    this.selected = contact
    this.reading = contact?.id ?? null
    this.emit('select', contact)
    if (contact === null) {
      this.page = this.tab
      this._history = []
      return this.render()
    }
    // From someone's info: over the conversation it was opened from, unless
    // that's this one.
    if (this.page === 'contact') {
      let below = this._history.pop()
      while (below?.page === 'contact') below = this._history.pop()
      this.page = below?.page ?? this.tab
      if (below?.link !== undefined) this.link = below.link
      if (below?.channel !== undefined) this.channel = below.channel
      if (below && CHAT.includes(below.page) && below.contact !== contact.id) {
        this._history.push(below)
      }
    }
    // One in place of the other, never over it: a room's log is over its
    // controls, and both go by who's selected.
    const first = this.controlled(contact) ? 'controls' : 'thread'
    if (CHAT.includes(this.page)) {
      this.page = first
      while (this._history.at(-1)?.contact === contact.id) this._history.pop()
    }
    // Only the screen it's on has anything to wait for: what the others hold
    // is still theirs.
    const feed = isTopic(contact)
    this._thread.opened(contact, soon && first === 'thread' && !feed)
    if (feed) this._feed.opened(contact, soon)
    if (first === 'controls') this._controls.opened(contact, soon)
    this.messenger.markRead(contact)
    // Nothing else reaches them now: look whether they're close by.
    if (this.messenger.routeFor(contact) === 'log' && !this.closeBy().includes(contact)) {
      this.nearby?.glance()
    }
    this.open(first)
  }

  // Whether it's a room of machines controlled from here: that's what it opens
  // on.
  controlled(contact: Contact): boolean {
    return contact.fleet !== null && this.fleets !== null && this.linking.role !== 'linked'
  }

  // What happened in a room, over its controls.
  openLog(): void {
    this._thread.opened(this.selected!)
    this.open('thread')
  }

  // A note above the message box, in place of the options it came from.
  say(note: string | null, names: string[] = []): void {
    this._thread.menu.show(false)
    this._thread.say(note, names)
  }

  // Have the user pick a file for a contact.
  sendFile(contact: Contact): void {
    this.say(null)
    this.attachments!.send(contact).catch((err) => this.unsent(err as Error))
  }

  // Have them choose photos they have: each is offered as it's copied.
  async sendPhotos(contact: Contact): Promise<void> {
    this.say(null)
    const told = this.attachments!.connects(contact)
    try {
      const { to, files, left } = await this.attachments!.choose(contact)
      if (left > 0) this.say((left === 1 ? 'one photo' : left + ' photos') + " couldn't be opened")
      if (to !== null) await this.sendFiles(to, files, told)
    } catch (err) {
      this.unsent(err as Error)
    }
  }

  // Have them take a photo, and send it: the camera asks whether it's good.
  sendPhoto(contact: Contact): void {
    this.say(null)
    this.attachments!.take(contact).catch((err) => this.unsent(err as Error))
  }

  // Files the user chose in another app, one after another: each is copied
  // first, and needs the room. `told`: that it means connecting directly was on
  // screen, as it is over the message box.
  async sendFiles(
    contact: Contact,
    files: Picked[],
    told = this.attachments!.connects(contact, null, biggest(files))
  ): Promise<void> {
    const { messenger } = this
    let id = contact.id
    // Joined with someone while one is copied: the rest are theirs.
    const merged = (from: string, to: string) => {
      if (from === id) id = to
    }
    messenger.on('merged', merged)
    let left = 0
    for (const file of files) {
      const now = messenger.contacts.get(id)
      // Deleted, or can't be sent any, since.
      if (now === null || this.attachments!.why(now) !== null) {
        file.close()
        left++
        continue
      }
      try {
        await this.attachments!.offer(now, file, told)
      } catch (err) {
        this.unsent(err as Error)
      }
    }
    messenger.off('merged', merged)
    if (left === 0) return
    const those = left + ' of ' + files.length + (left === 1 ? " wasn't" : " weren't")
    const note = those + " sent: files can't go to them any more"
    // Their chat may be gone, or another one open by now.
    const here = messenger.contacts.get(id) !== null && this.selected?.id === id
    if (here && this.page === 'thread') this.say(note)
    else this.showError(note)
    this.schedule()
  }

  // Voice notes are played here, and recorded where there's a microphone for it.
  // After `attachments`.
  setVoice(player: Player, recorder: Recorder | null): void {
    const say = (words: string | null) => this.say(words)
    this.voices = new VoiceNotes(player, this.attachments!, this.messenger, say)
    player.on('progress', () => this._if('_thread')?.played())
    for (const event of ['change', 'speed']) player.on(event, () => this._if('_thread')?.played())
    if (recorder === null) return
    this.recording = new RecordingBar(this, recorder)
    this.voices.recording = () => recorder.state === 'recording'
    this._if('_thread')?.setRecording(this.recording)
  }

  get records(): boolean {
    return this.recording !== null
  }

  // Whether the microphone is there in place of SEND: only where a note can go,
  // and else the options say why it can't.
  canRecord(contact: Contact): boolean {
    return this.records && this.whyNoFile(contact) === null
  }

  // Whether there's something to know before a note goes to them: that everyone
  // close by hears it, or that it takes connecting directly.
  asksFirst(contact: Contact): boolean {
    if (this.whyNoFile(contact) !== null || contact.channel) return true
    return this.attachments!.connects(contact)
  }

  askNote(): void {
    this._thread.askNote()
  }

  recordNote(contact: Contact, told = false): void {
    this.say(null)
    this.recording!.begin(contact, told)
  }

  unsent({ message }: Error): void {
    if (message === 'EMPTY') this.say('that file is empty')
    else if (message === 'NO_SPACE') this.say('not enough space to send that')
    else if (message === 'TOO_BIG') this.say('too big for bitchat')
    else if (message === 'NO_COPY') this.say("couldn't make that photo small enough")
    else if (message === 'NOBODY') this.say("not sent: files can't go to them any more")
    else if (message === 'NO_MIC') this.say("couldn't save that voice note")
    else if (message === 'NO_CAMERA') this.say('no camera app found')
    else if (message === 'NO_PHOTO') this.say("couldn't get that photo. take it again")
    else this.say("couldn't open that file")
    this.schedule()
  }

  // Why no file can go to a contact, or null when one can.
  whyNoFile(contact: Contact): Unsendable | null {
    const why = this.attachments === null ? 'off' : this.attachments.why(contact)
    return why === null ? null : unsendable(this, contact, why)
  }

  // Shared from another app: who it's for is asked first. During the first
  // run it waits for its end, as leaving it would skip the rest.
  receive(shared: Shared): void {
    this._unshare()
    if (shared.text === '' && shared.files.length === 0) {
      if (this.page === 'share') this.back()
      return this.showError("couldn't open what was shared")
    }
    this.incoming = shared
    if (!this.onboarded) return
    // Picked in Android's share menu already, unless it can't go there: then
    // it's asked, with why by its name.
    const to = shared.to === undefined ? null : this.messenger.contacts.get(shared.to)
    if (to !== null && this._share.takes(to)) return this.shareWith(to)
    if (this.page === 'share') this.render()
    else this.open('share')
  }

  // Into that chat's message box, or a topic's, with chats behind it. Nothing is sent.
  shareWith(contact: Contact): void {
    const { text: words, files } = this.incoming!
    this.incoming = null
    this.tab = 'chats'
    this.page = 'chats'
    this._history = []
    // A topic has no message box: into its details, where posting is.
    if (isTopic(contact)) {
      this.select(contact)
      this._contact.write(contact, words)
      return this.open('contact')
    }
    this._thread.add(contact, words, files)
    this.select(contact)
  }

  _unshare(): void {
    if (this.incoming !== null) drop(this.incoming.files)
    this.incoming = null
    this._history = this._history.filter(({ page }) => page !== 'share')
  }

  // One that was saved, in whichever app opens its kind.
  openFile(record: FileRecord): void {
    try {
      this.attachments!.open(record)
    } catch {
      // Said in the chat, under the photo.
      this._toChat()
      this.say("can't open that. look in your downloads")
    }
  }

  // A photo in a chat, large.
  showPhoto(msg: Message, photo: Photo): void {
    this.looking = { msg, photo, away: this.page === 'gallery' }
    this.attachments?.look(msg, photo)
    this.open('photo')
  }

  setNotes(notes: Notes): void {
    this.notes = notes
    const changed = () => {
      if (NOTES.includes(this.page)) this.schedule()
    }
    notes.on('change', changed)
    notes.on('update', changed)
    this.schedule()
  }

  setSecrets(secrets: Secrets): void {
    this.secrets = secrets
    secrets.on('update', () => this.schedule())
    this.schedule()
  }

  // ekho is off the screen.
  away(): void {
    this._if('_secrets')?.away()
    this._if('_backup')?.hide()
    if (this.page === 'backup') this.render()
  }

  // What opens a backup, on the clipboard: as a secret is where there's a way
  // to, as it opens them all.
  copyWords(said: string): void {
    if (this.secrets === null) Clipboard.setString(said)
    else this.secrets.copy(said)
  }

  // Out of screenshots and the list of recent apps: secrets, and the words that
  // open a backup.
  _cover(on: boolean): void {
    if (on === this._covered) return
    this._covered = on
    this.actions.cover(on)
  }

  // This page in place of the one shown, with the same way back.
  swap(page: Page): void {
    this.page = page
    this.render()
  }

  // A linked device has none: the phone's stay on the phone.
  get keepsNotes(): boolean {
    return this.notes !== null && this.linking.role !== 'linked'
  }

  showNotes(): void {
    this._notes.opened()
    this.open('notes')
    this._notes.toEnd()
  }

  // A message kept among your notes, with whose it was.
  keepMessage(msg: Message, text: string): void {
    const notes = this.notes!
    const from = this._whose(msg)
    // A second tap keeps no second copy.
    const there = notes.list().some((note) => note.text === text && note.from === from)
    if (!there && notes.full) return this.say('your notes are full. delete some to keep this.')
    if (length(text) > LONGEST_NOTE) return this.say('too long for a note')
    if (!there) notes.add(text, from)
    this.say('saved to your notes')
  }

  _whose(msg: Message): string {
    const contact = this.selected!
    const chat = this.called(contact).name
    if (msg.state !== 'received') return 'you, to ' + chat
    if (!contact.channel || msg.from === null) return chat
    return this.calledIn(contact, msg, this._thread._named(contact, msg)).name + ' in ' + chat
  }

  // Words from another app, into the box they're written in.
  shareToNotes(): void {
    const { text: words } = this.incoming!
    this.incoming = null
    this.tab = 'chats'
    this.page = 'chats'
    this._history = []
    this._notes.addWords(words)
    this.showNotes()
  }

  // The photos, files and links in a chat with someone.
  showGallery(): void {
    this._gallery.opened()
    this.open('gallery')
  }

  // Whether how long chats are kept is chosen here: a linked device leaves that
  // to its phone.
  get trims(): boolean {
    return this.trimmer !== null && this.linking.role !== 'linked'
  }

  // How long one chat is kept.
  openKept(contact: Contact): void {
    this.selected = contact
    this.open('chat-kept')
  }

  // From one of those to the message it came in.
  showMessage(msg: Message): void {
    // Held, the finger is still down, and nothing is drawn until it lifts.
    if (whenUntouched(() => this.showMessage(msg))) return
    this._toChat()
    // Unless who it's from is gone since.
    if (this.page === 'thread') this._thread.goTo(msg)
  }

  // Out of a photo, or what was shared, to the chat it's from.
  _toChat(): void {
    while (this.page === 'photo' || this.page === 'gallery') this._down()
    if (this.page === 'thread') this.render()
    else this.select(this.selected)
  }

  // One can be shown now, by its file's id.
  pictured(id: string): void {
    this._if('_thread')?.pictured(id)
    // The one looked at, large now.
    const { looking } = this
    if (looking !== null && looking.msg.file!.id === id) {
      looking.photo = this.attachments!.photo(looking.msg) ?? looking.photo
      this._photo.pictured()
    }
    this.schedule()
  }

  // Saved contacts whose phone is linked over Bluetooth now.
  closeBy(): Contact[] {
    const { contacts } = this.messenger
    // Linked: the phone's, as it last said.
    if (this.linking.role === 'linked') {
      return [...this.messenger.near]
        .map((id) => contacts.get(id))
        .filter((c): c is Contact => c !== null && c.saved)
    }
    if (this.nearby === null) return []
    const near = new Set<Contact>()
    for (const key of this.nearby.linked()) {
      const contact = contacts.byBle(key)
      if (contact !== null && contact.saved) near.add(contact)
    }
    return [...near]
  }

  // What stops Bluetooth working though it's on in ekho, in a few words;
  // null when nothing does.
  bluetoothProblem(): string | null {
    if (this.nearby === null || !this.setup.bluetooth) return null
    const radio = this.nearby.radio
    if (radio === 'waiting') return "your phone's bluetooth is off"
    if (radio === 'unauthorized') return "ekho isn't allowed to use bluetooth"
    return null
  }

  // The same for Bitchat's.
  bitchatProblem(): string | null {
    const state = this.bitchat?.state
    if (state === 'waiting') return "your phone's bluetooth is off"
    if (state === 'unsupported') return "this device can't"
    return null
  }

  // What others see you as in Bitchat's chat when you've given no name.
  nearName(): string {
    const { setup, radioInfo, bitchat } = this
    if (setup.nick !== '') return setup.nick
    return radioInfo.longName ?? 'ekho ' + (bitchat?.carrier.address.slice(0, 4) ?? '')
  }

  // The chat everyone near is in.
  openNear(): void {
    this.goTo(this.messenger.openNear())
  }

  // Looking for someone to add, over Bluetooth: turned on if it wasn't,
  // and any phone may link until you leave the screen. Theirs must be
  // looking too; then the meeting shows here.
  lookNearby(): void {
    // On, and started if it wasn't yet (as on the first run), asking for
    // the permission if it's needed.
    this.actions.setBluetooth(true)
    this.meeting?.close()
    this.meeting = null
    this.open('meet')
    this.nearby?.look()
  }

  // Off that screen, whichever way: the search and any meeting end.
  _leaveMeet(): void {
    this.meeting?.close()
    this.meeting = null
    this.nearby?.stop()
    // Back never returns to a search that has ended.
    this._history = this._history.filter(({ page }) => page !== 'meet')
  }

  // Someone next to you, met over Bluetooth or a typed code: their name and
  // the words show, and once both confirm they're saved and their
  // conversation opens. Back ends it, with nothing saved.
  meet(meeting: Meeting): void {
    this.meeting?.close()
    this.meeting = meeting
    meeting.on('words', () => this.schedule())
    meeting.on('card', () => this.schedule())
    meeting.on('update', () => this.schedule())
    meeting.on('refused', () => this.schedule())
    meeting.on('close', () => {
      if (meeting.state !== 'met') this.nearby?.forget(meeting)
      this.schedule()
    })
    meeting.on('met', (card: Card) => {
      if (this.meeting !== meeting) return
      this.meeting = null
      // Saved first, so their phone stays linked once looking stops.
      const contact = this.saveMet(card, meeting.log, { nostrProven: meeting.nostrProven })
      this.nearby?.stop()
      // Their chat, with chats behind it, whatever led here; met on the
      // first run, opening it ends that.
      this.tab = 'chats'
      this.page = 'chats'
      this._history = []
      this.select(contact)
    })
    this.open('meet')
  }

  // Saved from their card. Only what the meeting proved picks an existing
  // contact: their phone's key, or a Nostr key that signed the meeting. A
  // node or nick on the card is only a claim, so it never decides who gets
  // verified: it's added where nobody else has it, and "same person as" on
  // their info joins the rest, as the user decides. With their phone's key
  // and their log, in the conversation started for the meeting (`log`), you
  // can talk over Bluetooth.
  saveMet(card: Card, log: string | null = null, opts: { nostrProven?: boolean } = {}): Contact {
    const { messenger } = this
    const { contacts } = messenger
    const ble = card.ble ?? null
    const nostr = opts.nostrProven === true ? card.nostr : null
    const known =
      (ble === null ? null : contacts.byBle(ble)) ??
      (nostr === null ? null : (contacts.byNostr(nostr) ?? messenger.farHolder(nostr)))
    const free = <T>(value: T | null, holder: Contact | null): T | null =>
      value === null || (holder !== null && holder !== known) ? null : value
    const node = free(card.node, card.node === null ? null : contacts.byNode(card.node))
    const nick = free(card.nick, card.nick === null ? null : contacts.byNick(card.nick))
    // A Nostr key that signed the meeting is theirs, like their phone's key:
    // whoever else holds it is them, and joins them.
    const key = nostr ?? free(card.nostr, card.nostr === null ? null : contacts.byNostr(card.nostr))
    const contact =
      known === null
        ? messenger.addContact({
            name: card.name,
            nodes: node === null ? [] : [node],
            nicks: nick === null ? [] : [nick],
            nostr: key === null ? [] : [key],
            ble: ble === null ? [] : [ble]
          })
        : messenger.link(known, { node, nick, nostr: key, ble })
    if (log !== null && card.log) messenger.addLog(contact, log, card.log)
    messenger.met(contact, { nostr, ble, log: card.log?.key ?? null, irc: card.irc ?? null })
    messenger.save(contact, true)
    return contact
  }

  // Swiped off the chats list until a newer message. Saved (`clear`).
  clear(contact: Contact): void {
    // A pinned chat stays: unpin it first.
    if (this.isPinned(contact)) return
    this.cleared[contact.id] = this.messenger.thread(contact).at(-1)?.time ?? 0
    if (this.selected !== null && this.selected.id === contact.id) this.select(null)
    this.emit('clear', contact)
    this.render()
  }

  // Back in the list, as it was before `clear`.
  putBack(contact: Contact, was: number | undefined): void {
    if (was === undefined) delete this.cleared[contact.id]
    else this.cleared[contact.id] = was
    this.emit('clear', contact)
    this.render()
  }

  // Pinned to the top of chats, or not. Saved (`pin`).
  pin(contact: Contact, on: boolean): void {
    this.pinned = this.pinned.filter((id) => id !== contact.id)
    if (on) this.pinned.push(contact.id)
    // Back in the list, if it was swiped away.
    if (on) delete this.cleared[contact.id]
    this.emit('pin', contact)
    this.render()
  }

  // A channel, place or topic you left, joined again: its messages are back.
  rejoin(id: string): void {
    if (id === NEAR) {
      if (this.linking.role === 'linked') this.say('turn it on from your phone')
      else this.actions.setBitchat(true)
    } else if (id.startsWith('geo:')) this.actions.followPlace(id.slice(4))
    else if (id.startsWith('#')) this.actions.toggleChannel(id)
    else this.actions.followTopic(id)
  }

  // What ekho takes on the disk, counted anew.
  showStorage(): void {
    this._storage.opened()
    this.open('storage')
  }

  // The language what you type in a chat goes out in; null as typed.
  languageOf(contact: Contact): string | null {
    return this.languages === null ? null : (this.writesIn[contact.id] ?? null)
  }

  // Kept by the chat, and saved (`writesIn`). Picked the first time, its
  // model is fetched.
  writeIn(contact: Contact, code: string | null): void {
    if (code === null) delete this.writesIn[contact.id]
    else this.writesIn[contact.id] = code
    if (code !== null) this.languages!.start(code)
    this.emit('writesIn', contact)
    this.render()
    this._if('_thread')?.renderCompose()
  }

  // Show the original with each translation, or only the translation.
  showOriginals(on: boolean): void {
    this.originals = on
    this._if('_thread')?.showOriginals()
    this.emit('originals')
    this.schedule()
  }

  setLoadLinks(on: boolean): void {
    this.loadLinks = on
    this.emit('loadLinks')
    this.render()
  }

  setTicks(on: boolean): void {
    this.ticks = on
    this.emit('ticks')
    this.render()
  }

  setOffered(on: boolean): void {
    this.offered!.set(on)
    this.emit('offered')
    this.render()
  }

  setReads(on: boolean): void {
    this.reads!.set(on)
    this.emit('reads')
    this.render()
  }

  // For one person, whatever it is for everyone.
  setReadsWith(contact: Contact, on: boolean): void {
    this.reads!.setWith(contact, on)
    this.render()
  }

  setArrivals(on: boolean): void {
    this.arrivals!.set(on)
    this.emit('arrivals')
    this.render()
  }

  setNameColors(on: boolean): void {
    this.nameColors = on
    this.emit('nameColors')
    this.render()
  }

  setNetworkIcons(on: boolean): void {
    this.networkIcons = on
    this.emit('networkIcons')
    this.render()
  }

  // A contact's name as shown, and the network to mark beside it.
  called(contact: Contact): Called {
    return this.networkIcons ? called(contact) : { name: displayName(contact), network: null }
  }

  // Who a received line in a channel is from, and the network it was written
  // on. Not where everyone is on one, a place or a channel only on the radio.
  calledIn(channel: Contact, msg: Message, name = msg.from!): Called {
    const mixed = roomOf(this.messenger, channel).paths.some((p) => p.network === 'irc')
    if (!this.networkIcons || !mixed) return { name, network: null }
    const sender = this.messenger.sender(msg)
    const nick =
      name === msg.from
        ? msg.via === 'irc'
        : sender !== null && sender.alias === null && sender.nicks.includes(name)
    return calledIn(msg, name, { nick, bridged: channel.places.length > 0 })
  }

  // Swiped off the list: gone until a newer message comes in.
  isAway(contact: Contact): boolean {
    const last = this.messenger.thread(contact).at(-1)?.time ?? 0
    return (this.cleared[contact.id] ?? -1) >= last
  }

  isPinned(contact: Contact): boolean {
    return this.pinned.includes(contact.id)
  }

  // A conversation's info: its own page on a phone; on a desktop, a pane
  // beside the conversation, as it was left.
  toggleInfo(): void {
    if (!this.compact) {
      this.info = !this.info
      return this.render()
    }
    if (this.page === 'contact') this.back()
    else this.open('contact')
  }

  get onboarding(): Onboarding {
    return this._onboarding
  }

  // The radio's channels: shown, each in its own conversation, or hidden.
  toggleMesh(): void {
    this.actions.setMesh(!this.setup.mesh)
    this.render()
  }

  finishOnboarding(): void {
    this.onboarded = true
    this.actions.finishOnboarding()
    this._history = []
    this.page = 'chats'
    this.tab = 'chats'
    this._waited()
  }

  // Layout.

  setCompact(compact: boolean): void {
    this.compact = compact
    this.render()
  }

  // Back on screen, the open conversation's new messages are read.
  setVisible(visible: boolean): void {
    if (visible && !this.visible) this._returned = Date.now()
    this.visible = visible
    // Nobody looks at the map now; back on it, it's asked for again.
    if (!visible) {
      this.watching?.stop()
      this.streets?.rest()
    } else if (this.page === 'map' || (this.page === 'chats' && this._chats.starting)) {
      this.schedule()
    }
    this._readOpen()
  }

  // In front again, as back on screen.
  setFront(front: boolean): void {
    this.front = front
    this._readOpen()
  }

  _readOpen(): void {
    if (this.selected !== null && this._reading(this.selected)) {
      this.messenger.markRead(this.selected)
    }
  }

  _reading(contact: Contact): boolean {
    return (
      this.visible &&
      this.front &&
      this.page === 'thread' &&
      this.selected !== null &&
      contact.id === this.selected.id
    )
  }

  setWidth(width: number): void {
    this.width = width
    this.compact = width < COMPACT
    this.render()
  }

  // Data from the app.

  // Linked to a phone: how its radio and IRC stand, as its feed last said,
  // for the cards that would show this device's own. Null otherwise.
  proxied(): { on: boolean; state: string } | null {
    if (this.linking.role !== 'linked') return null
    const status = this._phoneStatus()
    if (!this._phoneShows()) return { on: false, state: 'phone offline' }
    if (status === null) return { on: false, state: 'syncing' }
    const paths =
      status.live === undefined
        ? [status.radio ? 'radio' : '', status.irc ? 'irc' : ''].filter(Boolean)
        : status.live.map((via) => (via === 'lora' ? 'radio' : (LABELS[via as string] ?? via)))
    return {
      on: paths.length > 0,
      state: paths.length > 0 ? paths.join(' + ') : 'nothing can send'
    }
  }

  // How messages go out now, in one line: the phone's route when linked.
  overview(): Overview {
    if (this.linking.role === 'linked') {
      return linkedOverview({
        online: this._phoneShows(),
        remote: this._phoneStatus(),
        battery: this.battery,
        held: this._phoneShows() && !this.linking.online,
        loading: this._phoneLoading()
      })
    }
    const paths = this.messenger.paths
    const own = paths.get('irc')!.live()
    const via = own ? null : this.ircVia()
    const shown = this._waysUp()
    const others = shown
      .filter((name) => !['lora', 'irc'].includes(name))
      .map((name) => LABELS[name] ?? name)
    const held = shown.filter((name) => !this._wayLive(name)).map((name) => LABELS[name] ?? name)
    return overview({
      radio: this.radio.state,
      choosing: this.choice.asking,
      irc: this.irc.state,
      lora: shown.includes('lora'),
      ircLive: shown.includes('irc'),
      via,
      others,
      heard: this.messenger.heard.count(),
      near: this._nearShown(),
      battery: this.battery,
      held
    })
  }

  // Linked, with the phone everything goes through out of reach.
  get phoneAway(): boolean {
    return this.linking.role === 'linked' && !this._phoneShows()
  }

  // The ways shown as up, in the order tried, IRC once whoever holds it: as
  // they were until it's sure (lib/steady.ts).
  wayUp(name: string): boolean {
    // A linked device's are its phone's.
    if (this.linking.role === 'linked') {
      return this._phoneShows() && (this._phoneStatus()?.live?.includes(name as Via) ?? false)
    }
    return this._waysUp().includes(name)
  }

  _waysUp(): string[] {
    const { paths } = this.messenger
    const names = paths.list().map((c) => networkName(paths.get(c.name)!))
    return [...new Set(names)].filter((name) =>
      this.steady.shows('way ' + name, this._wayLive(name), [name])
    )
  }

  // How many contacts show as close by.
  _nearShown(): number {
    const near = this.closeBy()
    return this.messenger.contacts
      .all()
      .filter((c) => c.saved && !c.channel)
      .filter((c) => this.steady.shows('near ' + c.id, near.includes(c), ['near'])).length
  }

  _wayLive(name: string): boolean {
    return this.messenger.paths.carriers.some((c) => networkName(c) === name && c.live())
  }

  // The phone's status for the screen: a way of its own that's connecting
  // shows as it was. How a message goes is asked of Messenger.
  _phoneStatus(): Status | null {
    const status = this.messenger.remote ?? this.phone?.status ?? null
    if (status === null) return null
    const now = status.live ?? []
    const live = PREFER.filter((way) =>
      this.steady.shows('way ' + way, now.includes(way as Via), [way])
    ) as Via[]
    const lora = live.includes('lora')
    return {
      ...status,
      radio: status.radio || lora,
      irc: status.irc || live.includes('irc'),
      route: lora ? 'lora' : status.route,
      ...(status.live === undefined ? {} : { live })
    }
  }

  // Ways shown as up on the phone that it says aren't yet.
  _phoneLoading(): string[] {
    // Online with nothing new said, what was saved still stands.
    const now = (this.messenger.remote ?? this.phone?.status)?.live ?? []
    return (this._phoneStatus()?.live ?? []).filter((way) => !now.includes(way)) as string[]
  }

  // The phone's status and who's near it, to show from next time.
  phoneNow(): Phone | null {
    const { remote, near, across } = this.messenger
    if (this.linking.role !== 'linked') return this.phone
    return {
      status: remote ?? this.phone?.status ?? null,
      near: [...new Set([...near, ...across, ...(this.phone?.near ?? [])])]
    }
  }

  // Unlinked: nothing of that phone is shown again.
  forgetPhone(): void {
    this.phone = null
    this.steady.forget('phone')
  }

  // Drop what's no longer on where it isn't on screen to be noticed, or it
  // would come back as last known hours later.
  _recheck(): void {
    this.overview()
    // Built once for them all: it's slow with hundreds around.
    this._people = this.presence.people()
    for (const key of this.steady.toJSON()) {
      if (!key.startsWith('here ')) continue
      const contact = this.messenger.contacts.get(key.slice(5))
      if (contact !== null) this.isHere(contact)
    }
    this._people = null
  }

  // What's shown as on, to start from next time: nothing of someone deleted.
  shown(): string[] {
    const { contacts } = this.messenger
    this._recheck()
    return this.steady
      .toJSON()
      .filter((key) => !key.startsWith('nick ') || contacts.byNick(key.slice(5)) !== null)
      .filter((key) => !/^(here|near) /.test(key) || contacts.get(key.slice(5)) !== null)
  }

  // Linked: whether the phone shows as reachable.
  _phoneShows(): boolean {
    return this.steady.shows('phone', this.linking.online, ['phone'])
  }

  // The name to start your profile with, until you type one: your radio's,
  // else your nick, and which it was. A radio nobody has named yet
  // (`Meshtastic a910`) has no name to offer.
  suggestedName(): { name: string; from: 'radio' | 'irc' } | null {
    const radio = this.radioInfo.longName
    if (radio !== null && !/^meshtastic [0-9a-f]{4}$/i.test(radio)) {
      return { name: radio, from: 'radio' }
    }
    return this.setup.nick === '' ? null : { name: this.setup.nick, from: 'irc' }
  }

  // The linked device whose IRC is up for us (`pi`), or null.
  ircVia(): string | null {
    const remote = this.messenger.paths.carriers.find((c) => this._remote(c) && c.live())
    return remote === undefined ? null : remote.name.replace(/^irc via /, '')
  }

  _remote(carrier: { name: string }): boolean {
    return carrier.name !== 'irc' && (carrier as { network?: string }).network === 'irc'
  }

  // What a path is doing, in a word or two (lib/ui/role.ts).
  role(name: string): Role {
    if (name === 'log') return this._bluetoothRole()
    if (name === 'bitchat') return this._bitchatRole()
    const carrier = this.messenger.paths.get(name)
    if (name === 'lora' && this.messenger.radio !== null && !carrier!.live()) return NOBODY
    if (name === 'lora' && this.radio.state === 'connecting' && !this.choice.asking) return LOADING
    if (carrier === null || !carrier.live()) return this.steady.coming(name) ? LOADING : 'off'
    return this.messenger.route() === name ? 'in use' : 'ready'
  }

  // Bluetooth never sets the route for everyone: it's in use while a
  // saved contact is close by, ready while on.
  _bluetoothRole(): 'in use' | 'ready' | 'off' {
    if (this.closeBy().length > 0) return 'in use'
    if (!this.setup.bluetooth || this.nearby === null) return 'off'
    const state = this.nearby.bt.state ?? 'on'
    return state === 'on' || state === 'starting' ? 'ready' : 'off'
  }

  // It never sets the route either: in use while someone is near.
  _bitchatRole(): Role {
    const state = this.bitchat?.state ?? 'off'
    if (this._wayLive('bitchat')) return 'in use'
    return state === 'on' ? 'ready' : state === 'starting' ? LOADING : 'off'
  }

  setLinking(state: LinkState): void {
    this.linking = state
    // Linked during the first run: set up already, as the other device is.
    if (state.role === 'linked' && this.page === 'onboarding') return this.finishOnboarding()
    this.schedule()
  }

  setWaking(state: Waking | null): void {
    this.waking = state
    this.schedule()
  }

  setRadioInfo(info: RadioInfo): void {
    this.radioInfo = info
    this.render()
  }

  setBattery(battery: Battery | null): void {
    this.battery = battery
    this.schedule()
  }

  // Who a nick is, asked of IRC: this device's, the phone's when linked, or
  // that of the device holding the nick (a Pi). False when there's no IRC
  // to ask; `then` gets the answer, null when there was none.
  whois(nick: string, then: (info: Whois | null) => void): boolean {
    const done = (info: Whois | null) => {
      // Only of someone around: who has the nick later isn't known.
      if (info !== null && this.online(nick)) this.publics?.seen(nick, info.realname)
      if (info !== null) this._radios.set(nick.toLowerCase(), whoisRadio(info))
      then(info)
    }
    const { messenger } = this
    const irc = messenger.irc
    const linked = messenger.relay !== null
    if (!linked && (irc === null || !irc.ready)) {
      const remote: any = messenger.paths.carriers.find((c) => this._remote(c) && c.live())
      if (remote === undefined) return false
      remote
        .query('whois', nick)
        .then((answer: { ok: boolean; value?: unknown }) =>
          done(answer.ok && isWhois(answer.value) ? answer.value : null)
        )
      return true
    }
    const from: any = linked ? this : irc
    const wanted = nick.toLowerCase()
    const answer = (got: string, info: Whois | null) => {
      if (got.toLowerCase() !== wanted) return
      from.off('whois', answer)
      done(info)
    }
    from.on('whois', answer)
    if (linked) messenger.relay!({ type: 'whois', nick })
    else irc!.whois(nick)
    return true
  }

  // The server's channels, as it last listed them.
  get serverChannels(): Listed[] {
    return this.serverList ?? []
  }

  setServerChannels(list: Listed[] | null, listing: Listing = 'none'): void {
    this.serverList = list
    this.listing = listing
    this.schedule()
  }

  // The IRC channels you're in. A linked device has the
  // phone's, as chats.
  ircChannels(): string[] {
    if (this.linking.role !== 'linked') return this.setup.channels
    const rooms = this.messenger.contacts.all().filter((c) => c.channel)
    return rooms.map((c) => c.id).filter((id) => id.startsWith('#'))
  }

  // A channel you're in by any spelling of its name, as you joined it, or null.
  inChannel(name: string): string | null {
    const lower = name.toLowerCase()
    return this.ircChannels().find((c) => c.toLowerCase() === lower) ?? null
  }

  // Whether the server can be asked: a linked device asks the phone.
  canList(): boolean {
    return this.messenger.relay !== null || this.messenger.ircUp()
  }

  // The server's channels to pick from.
  findChannels(): void {
    this.actions.listChannels()
    this.open('channels')
  }

  setIrcNotice(value: string): void {
    this.form.notice(value)
  }

  // A short plain line over the working app, never a stack: what went
  // wrong in a few words, dismissed with a tap. The details are in the log.
  showError(message: string, action?: { label: string; fn: () => void }): void {
    this._error = { message, action }
    clear(this._banner)
    this._banner.style = {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: colors.panel
    }
    this._banner.appendChild(
      text(style.say(message), { color: colors.soft, fontSize: 14, lineHeight: 20, flex: 1 }, 4)
    )
    if (action !== undefined) {
      this._banner.appendChild(
        link(
          action.label,
          () => {
            this.hideError()
            action.fn()
          },
          { color: colors.accent }
        )
      )
    }
    this._banner.appendChild(link('ok', () => this.hideError(), { color: colors.accent }))
  }

  hideError(): void {
    this._error = null
    clear(this._banner)
    this._banner.style = { display: 'none' }
  }

  copyLog(): void {
    this._log.copy()
  }

  // Words shared by screens.

  // Under a name: a channel's paths, or a person `online` or `offline`,
  // one word for every path and nothing else. How they're reached, and on
  // which, is a tap away in their info.
  reachLine(contact: Contact): string {
    if (contact.channel) return roomOf(this.messenger, contact).reach
    if (contact.fleet !== null) return roomLine(this, contact).words
    // Nothing says whether a machine is on.
    if (contact.machine !== null && waysTo(contact).length === 1) return 'machine'
    // Only by a key, and they haven't added yours.
    if (isAsked(contact) && waysTo(contact).length === 1) return 'asked'
    if (onlyInPlaces(contact)) return 'on bitchat'
    if (onlyNear(contact)) return this.isOnline(contact) ? 'close by' : 'not close by'
    return this.isOnline(contact) ? 'online' : 'offline'
  }

  // Whether a chat waits for our radio: it's only ever there, and the radio is
  // still being connected, or has yet to say its channels.
  arriving(contact: Contact): boolean {
    const { messenger, radio } = this
    if (messenger.relay !== null || !isRadioRoom(contact)) return false
    if (radio.state === 'connecting' || radio.state === 'waiting') return true
    return radio.state === 'on' && !messenger.channelsKnown
  }

  // What a room waits for before anything can come or go there, or null.
  waitsFor(contact: Contact): Waited | null {
    if (this.arriving(contact)) return 'radio'
    if (!contact.channel || contact.machine !== null || contact.fleet !== null) return null
    if (this.linking.role === 'linked' || isRadioRoom(contact) || isNear(contact)) return null
    if (this.isLive(contact)) return null
    if (isTopic(contact)) return 'internet'
    if (isPlace(contact)) return this.setup.nostr ? 'internet' : null
    // Only what's on its way: off, or refused, it isn't coming.
    const coming = ({ state }: Link) => state === 'connecting' || state === 'waiting'
    const { paths } = roomOf(this.messenger, contact)
    if (paths.some(({ network }) => network === 'lora') && coming(this.radio)) return 'radio'
    return coming(this.irc) ? 'irc' : null
  }

  // A link in a message, or typed: a radio's shows here whose it is, and any
  // other opens in the browser. `from`: who sent it.
  openLink(url: string, from: Contact | null = null, proven = true): void {
    const channels = parseChannels(url)
    if (channels !== null) {
      const settings = parseSettings(url)
      return this.openChannels({ channels, from: from?.id ?? null, proven, settings })
    }
    const change = parseSettings(url)
    if (change !== null) return this.setUpRadio({ change, from: from?.id ?? null, proven })
    const position = parsePosition(url)
    if (position !== null) return this.showPosition(position)
    const user = parseLink(url)
    if (user === null) return this.actions.openUrl(url)
    const adds =
      from !== null &&
      !from.channel &&
      from.machine === null &&
      !onlyInPlaces(from) &&
      !this.messenger.isBridge(from)
    this.link = { user, from: adds ? from.id : null, proven }
    if (this.page === 'node') this.render()
    else this.open('node')
  }

  // Your key to give someone far away, or null where it isn't yours to give: on
  // a device linked to a phone.
  swapKey(): string | null {
    const { nostr, relay } = this.messenger
    return relay === null ? ((nostr as { publicKey?: string } | null)?.publicKey ?? null) : null
  }

  // Adding someone far away, by the key they gave you: `key` if it's here already.
  openSwap(key: string): void {
    this._swap.opened(key)
    if (this.page === 'swap') this.render()
    else this.open('swap')
  }

  // A position on the map: one someone sent, `by` them as the chat says it.
  showPosition(position: Position, by: string | null = null): void {
    this._map.showSent(position, by)
    this._openMap()
  }

  // Where a radio last said it was.
  showRadio(id: string): void {
    this._map.showRadio(id)
    this._openMap()
  }

  // Picking a position on the map, to send in a conversation.
  choosePosition(contact: Contact): void {
    this.say(null)
    this.open('map')
    this._map.choose(contact)
    this.render()
  }

  _openMap(): void {
    if (this.page === 'map') this.render()
    else this.open('map')
  }

  // The radio a message came from: over the radio by its number, and over a
  // bridge by what IRC says of the nick, else by its name.
  radioFrom(contact: Contact, msg: Message): string | null {
    if (msg.via === 'lora') return msg.address?.startsWith('!') === true ? msg.address : null
    const nick = contact.channel ? msg.from : msg.address
    if (msg.via !== 'irc' || nick === null) return null
    return this.radioOf(nick)?.id ?? this.presence.nodeOf(nick)
  }

  // The radio channel screen: to make one, to put one from a link on the
  // radio, or to hand on the one of a conversation.
  openChannels(channel: Channels): void {
    this.channel = channel
    this._channel.opened()
    if (this.page === 'channel') this.render()
    else this.open('channel')
  }

  // One of the radio's settings, or all of them for a country or from a link.
  setUpRadio(what: RadioWhat): void {
    this.radioWhat = what
    if (this.page === 'radio-setup') this.render()
    else this.open('radio-setup')
    this._radioSetup.opened()
  }

  // Channels it adds have their chats, as one added by hand.
  async changeRadio(change: RadioChange): Promise<void> {
    const { radio } = this.messenger
    // It can go between the screen and the tap.
    if (radio?.change === undefined) return this.render()
    const slotOf = (wanted: ChannelKey) =>
      [...radio.channels!.values()].find((slot) => slot.role !== 0 && same(slot, wanted))
    const added = (change.channels ?? []).filter((channel) => slotOf(channel) === undefined)
    await this.radioSetup.start(radio, change)
    for (const slot of added.map(slotOf)) if (slot !== undefined) this.showChannel(slot.index)
  }

  // A channel just put on the radio has its chat, and only it: turning the
  // radio's channels on for it leaves the others hidden.
  showChannel(index: number): Contact | null {
    const { messenger } = this
    const id = messenger.roomId(index)!
    if (!this.setup.mesh) {
      for (const room of messenger.radioRooms()) {
        if (room.id !== id && room.channel !== null) this.actions.showRoom(room.id, false)
      }
      this.actions.setMesh(true)
    }
    this.actions.showRoom(id, true)
    return messenger.contacts.get(id)
  }

  // Whether anyone reads what's sent to a radio, as it says itself or as
  // ours knows it.
  takesMessages(node: { id: string; takes: boolean }): boolean {
    return node.takes && this.messenger.radio?.users?.get(node.id)?.takes !== false
  }

  // Whether it's our own radio, connected now or last time.
  isOwn(node: string): boolean {
    return node === (this.presence.self.node ?? this.where.own)
  }

  // The radio a bridge shows on IRC as `nick`, asked of IRC once, and again
  // while there's no answer; null until then, or when it isn't one.
  radioOf(nick: string): { id: string; takes: boolean } | null {
    const key = nick.toLowerCase()
    const now = this.messenger.now()
    const waiting = now - (this._asked.get(key) ?? -Infinity) < ASK_AGAIN
    if (!this._radios.has(key) && !waiting && networkOf(nick) === 'meshtastic') {
      if (this.whois(nick, () => this.schedule())) this._asked.set(key, now)
    }
    return this._radios.get(key) ?? null
  }

  machineContacts(): Contact[] {
    return this.messenger.contacts.all().filter((c) => c.machine !== null && c.saved)
  }

  // Rooms with things to control.
  roomContacts(): Contact[] {
    return this.messenger.contacts.all().filter((c) => c.fleet !== null && c.saved)
  }

  // Whether one can be added here: on Nostr relays by any device with a Nostr
  // of its own, on ntfy by a phone, or either by a device linked to one.
  // Without `invite`, whether any can.
  takesMachines(invite: Invite | null = null): boolean {
    if (this.linking.role === 'linked') return true
    if (this.machines === null) return false
    const onRelays = invite === null || 'relays' in invite
    return this.machines.here || (onRelays && this.messenger.nostr !== null)
  }

  // Our key as machines see it: the phone's, when linked.
  ownKey(): string | null {
    if (this.linking.role === 'linked') return this.messenger.phone
    return this.machines?.carrier.publicKey ?? null
  }

  // A machine's link, opened or pasted: asked about first. One opened during
  // the first run waits for its end, which leaving it would skip.
  addMachine(invite: Invite): void {
    this.adding = invite
    if (!this.onboarded) return
    if (this.page === 'machines') this.render()
    else this.open('machines')
  }

  setFleets(fleets: Fleets): void {
    this.fleets = fleets
    fleets.on('change', () => this._changed())
    // One opened as ekho started, before there was anything to control it by.
    if (this.page === 'thread' && this.selected !== null && this.controlled(this.selected)) {
      this.select(this.selected)
    }
    this.schedule()
  }

  // In the room looked at, at once: it draws only what changed, and a button's
  // answer is waited for. Many changes in a row are drawn together.
  _changed(): void {
    if (this.page !== 'controls' || !this.compact) this.schedule()
    if (this.page !== 'controls' || this._room !== null) return
    // No longer than that, whatever the clock does.
    const wait = Math.min(ROOM, Math.max(0, this._roomDrawn + ROOM - Date.now()))
    this._room = setTimeout(() => {
      this._room = null
      this._roomDrawn = Date.now()
      if (this.page !== 'controls' || whenUntouched(this._redraw)) return
      this._controls.render()
    }, wait)
  }

  setMachines(machines: Machines): void {
    this.machines = machines
    machines.on('change', () => this.schedule())
    this.schedule()
  }

  // Profiles loaded: pictures show from now on, and as they change.
  setProfiles(profiling: Profiling): void {
    this.profiling = profiling
    profiling.profiles.on('update', () => this.schedule())
    profiling.profiles.on('mine', () => this.schedule())
    this.schedule()
  }

  // The file of someone's picture, if they're saved and sent one, else the one
  // on their card in a private channel you share, or of the one set for
  // everyone in a channel, or the one you gave a machine or topic; null for
  // none.
  picture(contact: Contact): string | null {
    if (this.profiling === null) return null
    if (contact.channel && !isTopic(contact)) return this.profiling.room(contact)
    const theirs = this.profiling.picture(contact)
    if (theirs !== null) return theirs
    for (const key of contact.nostr) {
      const found = this.sharing?.member(key) ?? null
      if (found !== null) return this.profiling.member(found.member)
    }
    // Not a contact's by a nick, which anyone can take: their picture is what
    // chats and notifications show them by. Their info says whose words it has.
    if (contact.saved && contact.nostr.length === 0) return null
    return this.shownBy(this.publicOf(contact))
  }

  setUpdates(updates: Updates): void {
    this.updates = updates
    updates.on('change', () => this.schedule())
    this.schedule()
  }

  setPublics(publics: PublicProfiles): void {
    this.publics = publics
    publics.off('update', this._found)
    publics.on('update', this._found)
    this.schedule()
  }

  // The public profile of someone who hasn't sent you one: by their Nostr key,
  // else by the nick they have on IRC. Never by a nick for someone whose key
  // is known, as anyone can take a nick. The relays aren't asked for a contact's
  // unless `ask`, as when their info is open, so that opening ekho doesn't tell
  // them who your contacts are; and never for one kept to a single relay.
  publicOf(contact: Contact, { ask = !contact.saved }: { ask?: boolean } = {}): Shown | null {
    if (this.publics === null || contact.channel || contact.onlyRelay) return null
    if (contact.machine !== null || contact.fleet !== null) return null
    // What they sent you, a picture or none, is what they want you to see.
    if (this.profiling?.from(contact)) return null
    for (const key of contact.nostr) {
      const found = this.publics.of(key, { ask })
      if (found !== null) return found
    }
    if (contact.nostr.length > 0) return null
    for (const nick of contact.nicks) {
      const found = this.publics.ofNick(nick, { ask })
      if (found !== null) return found
    }
    return null
  }

  // Ask IRC for the real names of someone's nicks, where the key to their
  // public profile is: not known when another device of ours holds IRC.
  askReal(contact: Contact): void {
    if (this.publics === null || !this.setup.nostr || contact.nostr.length > 0) return
    const now = this.messenger.now()
    for (const nick of contact.nicks) {
      const key = nick.toLowerCase()
      if (!this.online(nick) || now - (this._reals.get(key) ?? -Infinity) < REAL_AGAIN) continue
      if (this.whois(nick, () => this.schedule())) this._reals.set(key, now)
    }
  }

  // The file of the picture in a public profile, or null for none.
  shownBy(found: Shown | null): string | null {
    return found === null ? null : (this.profiling?.shown(found) ?? null)
  }

  // Someone's square: their picture, else their signal, drawn from their key
  // or nick. A channel's signal is in its path's colour: a place's, a
  // topic's, irc's when the radio can't reach it.
  face(contact: Contact, size = 38): any {
    const picture = this.picture(contact)
    const mast = contact.machine !== null || contact.fleet !== null
    return avatar(seedOf(contact), size, { picture, mast })
  }

  // Your own signal, as the people you meet see it: drawn from your phone's
  // key. Your picture until you pick one, and if you never do.
  ownSeed(): string {
    const { ble, nostr, irc } = this.messenger.mine
    return keysSeed({ ble, nostr, nick: irc?.nick || this.setup.nick || null })
  }

  // Around now on any path: their radio heard lately, a nick of theirs in
  // our channels, or their phone close by over Bluetooth or connected
  // directly. Nostr can't say
  // who's there; it keeps messages until they're back. As last known while
  // the ways to see them are connecting.
  isOnline(contact: Contact): boolean {
    return this.steady.shows('here ' + contact.id, this._around(contact), waysSeen(contact))
  }

  _around(contact: Contact): boolean {
    if (contact.fleet !== null) {
      return (this.fleets?.shown(contact.fleet) ?? null) !== null
    }
    // Nobody can be seen from here without the phone.
    if (this.linking.role === 'linked') {
      if (!this._phoneShows()) return false
      if (this.phone?.near.includes(contact.id)) return true
    }
    const { heard } = this.messenger
    if (contact.nodes.some((n) => heard.since(n) < heard.window)) return true
    if (contact.nicks.some((n) => this.online(n))) return true
    // Seen as someone presence joins to them: a bridged `name|mt` nick for
    // their node, say.
    const seen = (this._people ?? this.presence.people()).filter(
      (p) => this.messenger.contacts.of(p) === contact
    )
    if (seen.some((p) => p.nicks.length > 0 || p.nodes.some((n) => n.heard < heard.window))) {
      return true
    }
    return this.reached(contact) || this.isMeshed(contact)
  }

  // Near on Bitchat's mesh: us, or the phone this is linked to.
  isMeshed(contact: Contact): boolean {
    if (this.messenger.relay !== null) return this.messenger.meshed.has(contact.id)
    return this.bitchat?.people().some((p) => contact.bitchat.includes(p.address)) ?? false
  }

  // Whether one of their devices is linked now, close by or directly.
  reached(contact: Contact): boolean {
    return this.closeBy().includes(contact) || this.messenger.across.has(contact.id)
  }

  // A room is live when one of its paths could carry a line now: the
  // radio connected for a radio channel, IRC up for a channel there, the
  // relays for a place, the server for a topic.
  isLive(contact: Contact): boolean {
    const carrier: Record<string, string> = {
      lora: 'lora',
      irc: 'irc',
      bitchat: isNear(contact) ? 'bitchat' : 'geo'
    }
    // Linked, by the phone's paths.
    const phone = this.linking.role === 'linked'
    const theirs = (phone && this._phoneShows() && this._phoneStatus()?.live) || []
    const live = roomOf(this.messenger, contact).paths.some((path) => {
      const name = carrier[path.network] ?? path.network
      return phone ? theirs.includes(name as Via) : this._wayLive(name)
    })
    return this.steady.shows('here ' + contact.id, live, waysSeen(contact))
  }

  // Someone online, or a room live: lit in the chats list.
  isHere(contact: Contact): boolean {
    return contact.channel ? this.isLive(contact) : this.isOnline(contact)
  }

  // Channels to open: the server's list once logged in, busiest first, or
  // just the ones joined before that.
  channels(): { name: string; users: number; joined: boolean }[] {
    const joined = this.messenger.contacts.all().filter((c) => c.channel)
    const isJoined = (name: string) => joined.some((c) => c.id.toLowerCase() === name.toLowerCase())
    const list = this.serverList
    if (list === null) return joined.map((c) => ({ name: c.id, users: 0, joined: true }))
    // It has the busiest only: yours may not be among them.
    const listed = new Set(list.map((c) => c.name.toLowerCase()))
    return [
      ...list.map((c) => ({ name: c.name, users: c.users, joined: isJoined(c.name) })),
      ...joined
        .filter((c) => !listed.has(c.id.toLowerCase()))
        .map((c) => ({ name: c.id, users: 0, joined: true }))
    ]
  }

  // Open a channel's conversation, joining it first if need be.
  openChannel(name: string): void {
    const id = this.inChannel(name) ?? name
    if (this.messenger.contacts.get(id) === null) this.actions.toggleChannel(id)
    this._openOnce(id)
  }

  // Join a channel on IRC, if you're not in it there, and open it.
  joinChannel(name: string): void {
    if (this.inChannel(name) === null) this.actions.toggleChannel(name)
    this._openOnce(this.inChannel(name) ?? name)
  }

  // Now, or once the phone says it's joined, on a linked device: unless you
  // went elsewhere meanwhile.
  _openOnce(id: string): void {
    const contact = this.messenger.contacts.get(id)
    this._opening = null
    if (contact !== null) return this.select(contact)
    const { page, selected } = this
    this._opening = { id, page, selected, until: Date.now() + JOINS }
  }

  _openJoined(): void {
    const { id, page, selected, until } = this._opening!
    const contact = this.messenger.contacts.get(id)
    const stayed = page === this.page && selected === this.selected && Date.now() < until
    if (contact === null && stayed) return
    this._opening = null
    if (contact !== null && stayed) this.select(contact)
  }

  online(nick: string): boolean {
    const lower = nick.toLowerCase()
    const people = this._people ?? this.presence.people()
    const here = people.some((p) => p.nicks.some((n) => n.nick.toLowerCase() === lower))
    return this.steady.shows('nick ' + lower, here, ['irc'])
  }

  // Drawing.

  // Redraw soon, once, however many times this is called meanwhile. While
  // it keeps being called, each redraw waits twice as long as the last, up to
  // a second. A redraw builds the screen anew, and Android ends an app that
  // holds too many views (51,200 references) before the old ones are
  // collected: a radio sending its list, settings open, once redrew 16 times
  // a second and closed ekho.
  schedule(): void {
    if (this._pending !== null) return
    const quiet = Date.now() - this._drawn > SLOWEST
    this._gap = quiet ? SOON : Math.min(SLOWEST, this._gap * 2)
    this._pending = setTimeout(() => {
      this._pending = null
      this._drawn = Date.now()
      this.render()
    }, this._gap)
  }

  // On a screen where a backup is restored: left, it's called off, so none
  // takes over days later, unsaid.
  _restoring(): boolean {
    if (this.page === 'onboarding') return this._onboarding.step === 'restore'
    // The one picked for the secrets' key is theirs.
    return this.page === (this.backups?.forKey ? 'secrets' : 'backup')
  }

  // What was held back is drawn, once.
  release(): void {
    if (!this._held) return
    this._held = false
    this.render()
  }

  render(): void {
    if (this._held) return
    if (this._opening !== null) this._openJoined()
    // Your keys came, or changed, and your card with them.
    if (this.ownSeed() !== this._worn && !this._making()) {
      if (whenUntouched(this._redraw)) return
      return this._wear(this.theme)
    }
    if (this._late && !this._making()) {
      this._late = false
      if (this.theme === 'auto' && turned()) return this._wear(this.theme)
    }
    if (this._pending !== null) clearTimeout(this._pending)
    this._pending = null
    if (this.page !== 'meet' && this.nearby?.looking) this._leaveMeet()
    if (this.page !== 'contact') this._if('_contact')?.left()
    // Beside the others it stays as it is.
    if (this.page !== 'chats' && this.compact) this._if('_chats')?.away()
    if (this.page !== 'map') {
      if (this.page !== 'chats' || !this._chats.starting) this.watching?.stop()
      this._if('_map')?.left()
    }
    // Left some other way than back, with no way back to it.
    const asking = this.page === 'share' || this._history.some(({ page }) => page === 'share')
    if (this.onboarded && !asking) this._unshare()
    if (!this._restoring()) this.backups?.cancel()
    // Not under a finger: drawn once it lifts.
    if (whenUntouched(this._redraw)) return

    this.recording?.left(this.page === 'thread' ? this.selected : null)

    // As it is now: a linked device gets each contact anew from the phone.
    // One deleted no longer exists.
    if (this.selected !== null) {
      this.selected = this.messenger.contacts.get(this.selected.id)
      if (this.selected === null && ABOUT.includes(this.page)) {
        this._down()
      }
    }
    if (this.selected === null && ABOUT.includes(this.page)) {
      this.page = this.tab
    }
    if (this.page !== 'gallery' && this.page !== 'photo') this._if('_gallery')?.left()
    // Linked to a phone since: its notes stay on it.
    const noted =
      NOTES.includes(this.page) || (this.page === 'share' && this.incoming?.note === true)
    if (noted && !this.keepsNotes) {
      this.incoming = null
      this.page = this.tab
    }
    if (this.page !== 'secrets') this._if('_secrets')?.left()
    if (this.page !== 'backup') this._if('_backup')?.left()
    if (this.page !== 'kept') this._if('_kept')?.left()
    if (this.page !== 'chat-kept') this._if('_chatKept')?.left()
    // Linked to a phone since: it's the phone's to choose.
    if (this.page === 'kept' && !this.trims) this.page = this.tab
    if (this.page === 'chat-kept' && !this.trims) this.page = 'contact'
    this._cover(this.page === 'secrets' || this.page === 'backup' || this._restoring())
    // Linked to a phone since, or found to be only now: that's who controls it.
    if (this.page === 'controls' && !this.controlled(this.selected!)) this.page = 'thread'

    // Each only on the screens it's on: every tap anywhere comes by here.
    const first = this.page === 'onboarding'
    if (first || this.page === 'radio') this.device.render()
    if (first || this.page === 'setup') this.form.render()
    if (this.compact && this.page !== 'chats') this._recheck()

    const split = !this.compact && !first

    this._dress(split)
    this._stage.style = { flex: 1, display: split ? 'none' : 'flex' }
    this._panes.style = { flex: 1, flexDirection: 'row', display: split ? 'flex' : 'none' }

    if (this.page === 'log') this._log.show(true)
    else this._if('_log')?.show(false)

    // What goes where. Views move only when this changes: moving a view
    // cancels a touch on it.
    const side = split && this.info && CHAT.includes(this.page) && this.selected !== null
    const detail = TABS.includes(this.page) ? null : this._screenFor(this.page)
    const layout: [any, any[]][] = split
      ? [
          [this._left, [this._screenFor(this.tab).root]],
          [this._center, [detail === null ? this._hint : detail.root]],
          [this._right, side ? [this._side.root] : []],
          [this._stage, []]
        ]
      : [
          [this._stage, [this._screenFor(this.page).root]],
          [this._left, []],
          [this._center, []],
          [this._right, []]
        ]
    // What comes into view slides in: from the right going deeper, from the
    // left coming back.
    const showing = split ? this._center : this._stage
    const before = showing.children[0] ?? null
    this._place(layout)
    const after = showing.children[0] ?? null
    const moves = after !== null && before !== null && after !== before && after !== this._hint
    if (moves && !this._still) {
      enter(after, this._history.length >= this._depth ? 1 : -1)
    }
    this._depth = this._history.length
    this._right.style = { width: 320, display: side ? 'flex' : 'none' }

    if (split) this._screenFor(this.tab).render()
    if (detail !== null) detail.render()
    else if (!split) this._screenFor(this.page).render()
    if (side) this._side.render()
    else this._if('_side')?.left()
    // Rows are enough to look at: a page of them has the landscape only while it's empty.
    const { starting, searching } = this._chats
    const said =
      this.page === 'thread' &&
      this.selected !== null &&
      this.messenger.thread(this.selected).length > 0
    const rows =
      said || this.page === 'notes' || (!split && this.page === 'chats' && !starting && !searching)
    restyle(this._scene, { opacity: rows ? 0 : 1 })
  }

  // The page in its colours: a conversation in those of whoever it's with,
  // everything else in yours. Over a landscape, its sky goes on up behind the
  // phone's status bar.
  _dress(split: boolean): void {
    const { selected } = this
    const about = ABOUT.includes(this.page) && selected !== null && !split
    const banner = CHAT.includes(this.page) || (this.page === 'contact' && selected?.channel)
    const seed = about ? seedOf(selected) : this._worn
    const mast = about && (selected.machine !== null || selected.fleet !== null)
    const { night } = theme.current
    const under = ground(traits(seed).paper, night, !about)
    theme.current.page = under
    const finding = this.page === 'chats' && this._chats.searching
    const landscape = !split && (about ? banner : BANNERED.includes(this.page) && !finding)
    const sky = skyOf(seed, this.page === 'chats' ? FAINT : 1, !about)
    this.root.style = { ...this.root.style, backgroundColor: landscape ? sky : under }
    this._pages.style = { flex: 1, backgroundColor: under, paddingBottom: this._below }

    this._stand(split)
    const width = Math.min(this.width, 480)
    const key = [seed, mast, width, night, about].join()
    if (key === this._sceneKey) return
    this._sceneKey = key
    // One not drawn before takes a moment: the page first, then that.
    const ready = drawings()?.sceneReady(seed, night, false, width, mast, !about) ?? true
    const show = () =>
      this._setScene(drawings()?.scene(seed, night, false, width, mast, !about), width)
    if (ready) return show()
    this._setScene(null, width)
    setTimeout(() => {
      if (key === this._sceneKey && !this.root.destroyed) show()
    }, 60)
  }

  // The landscape stands on the bar at a page's foot, where there is one, and
  // the bar's colour goes on down to the edge of the phone.
  _stand(split: boolean): void {
    const barred = !split && FOOTED.includes(this.page)
    restyle(this._scene, {
      bottom: barred ? 'env(safe-area-inset-bottom)' : 0
    })
  }

  _setScene(file: string | null | undefined, width: number): void {
    const none = file === null || file === undefined
    this._scene.style = {
      ...this._scene.style,
      width,
      height: sceneHeight(false),
      display: none ? 'none' : 'flex'
    }
    if (!none) this._scene.source = file
  }

  // Put each container's children in place, touching only those that differ.
  _place(layout: [any, any[]][]): void {
    const same = layout.every(
      ([container, children]) =>
        container.children.length === children.length &&
        children.every((child, i) => container.children[i] === child)
    )
    if (same) return
    for (const [container] of layout) {
      for (const child of [...container.children]) detach(child)
    }
    for (const [container, children] of layout) {
      for (const child of children) container.appendChild(child)
    }
  }

  _screenFor(page: Page): { root: any; render(): void } {
    if (page === 'thread' && this.selected !== null && isTopic(this.selected)) return this._feed
    return this[SCREENS[page]]
  }
}

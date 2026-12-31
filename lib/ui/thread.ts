import native from 'bare-native'
import type Ui from './index.ts'
import type { Contact, LinkKind, Message, Reaction, Via } from '../types.ts'
import { displayName, isPassing, otherNames } from '../contacts.ts'
import {
  EACH,
  RELAY_SEES,
  hostOf,
  namesIn as askNames,
  whatConnects,
  whyConnect
} from './contact.ts'
import { standing } from '../agreements.ts'
import { roomLine } from './controls.ts'
import { standing as relayStanding } from '../only-relay.ts'
import { waitsFor, waysOut } from '../waits.ts'
import type { Way as WayOut } from '../waits.ts'
import { rings } from './echo.ts'
import type { Reach } from '../waits.ts'
import { changed, doubted, explain, signed } from '../trust.ts'
import { roomOf, codeOf, bridgedPlaces } from './room.ts'
import { isNear, isPlace, isTopic, isWaiting, senderKey, SEALED } from '../messenger.ts'
import { isEmoji, loneReaction } from '../reactions.ts'
import { question } from 'anypath/choices'
import { withoutSource } from 'anypath/source'
import { answer, read } from 'anypath/replies'
import type { AskStands } from '../messenger.ts'
import { isRadioRoom } from '../radio-rooms.ts'
import { privacy, privacyOf, lineLock, wentPrivate, UNKNOWN } from './privacy.ts'
import type { Privacy } from './privacy.ts'
import { opensHere } from '../gallery.ts'
import { parts, links, site, media, fileName, lines, without } from '../links.ts'
import type { Media } from '../links.ts'
import { parseLink } from '../radio-link.ts'
import { PIN, parsePosition, saysShared } from '../position.ts'
import type { Position } from '../position.ts'
import { parseReport, reportLine, reportSignal } from '../signal-report.ts'
import type { Spot } from '../where.ts'
import { withoutTags } from '../bridge-tags.ts'
import { parseSettings } from '../radio-plan.ts'
import { presetName, regionName } from '../radio-words.ts'
import { holdsKey, parseChannels, withoutKeys } from '../channel-link.ts'
import { isPrivate } from '../psk.ts'
import { named } from './node.ts'
import { read as readMentions } from 'anypath/mentions'
import {
  fill,
  labels,
  lead,
  mentionable,
  namesIn,
  nearest,
  ourNames,
  pick,
  shownAs,
  spots,
  suggest
} from '../mentions.ts'
import type { Marked } from '../networks.ts'
import { bare, unmarked } from '../nicks.ts'
import type { Somebody } from '../mentions.ts'
import { nameSeed, seedOf } from '../sigil.ts'
import { command, goesOut, literal, completions, COMMANDS, USAGE } from '../commands.ts'
import type { Command } from '../commands.ts'
import { whoisText } from './whois.ts'
import type { Part as Mention } from 'anypath/mentions'
import Composer from './composer.ts'
import MessageOptions from './options.ts'
import Offers from './offers.ts'
import type { Offer } from './offers.ts'
import { awayOf, placeOf } from './position.ts'
import {
  attachment,
  attachmentKey,
  progress,
  says as standsNow,
  word,
  wordColor
} from './attachment.ts'
import { isPhoto } from '../photos.ts'
import { size } from '../sizes.ts'
import { image } from './image.ts'
import type { Now } from './attachment.ts'
import type RecordingBar from './recording.ts'
import { voiceNote } from './voice.ts'
import type { Sounds } from './voice.ts'
import { biggest } from '../files.ts'
import type { FileRecord, Picked } from '../files.ts'
import { drop } from '../shared.ts'
import { filesLine } from './share.ts'
import { languageName } from '../languages.ts'
import type Translator from '../translator.ts'
import { icon, glyph, labelled, networkMark, coming as waited, ticks } from './icons.ts'
import type { Kind, Waited } from './icons.ts'
import { busyLine } from '../busy.ts'
import style from './style.ts'
import { why as automatedWhy } from '../automated.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  button,
  chip,
  drawings,
  link,
  press,
  fitted,
  clear,
  cover,
  covered,
  placeholder,
  detach,
  restyle,
  whenUntouched,
  label,
  clock,
  dayLabel,
  dayIndex,
  bytes,
  back,
  lock as padlock,
  Reads,
  primary,
  avatar,
  cardHeight,
  redraw,
  ruled
} from './kit.ts'
import type { Content } from './kit.ts'
import { nostrFix } from './parts.ts'
import Down from './down.ts'
import Banner from './banner.ts'
import theme, { nameColor } from '../theme.ts'
import { sceneHeight } from '../cards/draw.ts'

const { Image } = native

// The most a LoRa text can hold (bare-meshtastic's MAX_PAYLOAD is 233 bytes),
// with room to spare, and what motaba passes on to the mesh from IRC.
const LIMIT = { lora: 200, irc: 150 }
// Over Nostr or a log, private and with no radio in the way: a link of any
// usual length fits.
const LONG = 2000
// The most a failed one can be to go over IRC instead: a few lines there.
const LONGEST_IRC = 400

// Why a line is hidden, in words.
const WHY: Record<string, string> = {
  muted: 'muted',
  fast: 'too fast',
  flood: 'part of a flood',
  repeat: 'said already',
  packet: 'radio data'
}

// Failure reasons, in words.
const REASONS: Record<string, string> = {
  MAX_RETRANSMIT: 'no answer after 3 tries',
  NO_RESPONSE: 'no response',
  TIMEOUT: 'timed out',
  RADIO_OFFLINE: 'radio not connected',
  NO_NODE: "their radio hasn't been heard",
  NO_LOCK: "your radio can't lock it to theirs now",
  PKI_FAILED: "your radio couldn't lock it to theirs",
  PKI_SEND_FAIL_PUBLIC_KEY: "your radio doesn't have their radio's key yet",
  PKI_UNKNOWN_PUBKEY: "their radio doesn't have your key yet. try again in a minute",
  NO_CHANNEL: 'the radios have no channel or key in common',
  IRC_OFFLINE: 'irc not connected',
  NO_NICK: 'no irc nick for them',
  NO_RADIO_CHANNEL: 'not a channel on the radio',
  INTERRUPTED: 'interrupted',
  CANCELLED: 'you stopped it',
  REFUSED: "your phone couldn't send it",
  NOSTR_OFFLINE: 'no internet or no relay',
  BLE_OFFLINE: 'bluetooth is off',
  BITCHAT_OFFLINE: 'nobody close by with bitchat',
  NOT_NEAR: "they're not close by now",
  NO_ANSWER: "their phone didn't answer",
  NO_FILES: "their app doesn't take files privately",
  NOT_SENT: "couldn't send. try again",
  TOO_LONG: 'too long to send this way',
  BUSY: 'too many waiting. try again soon',
  NO_KEY: 'no nostr key for them',
  NTFY_OFFLINE: 'ntfy server not connected',
  NTFY_UNREACHABLE: 'ntfy server unreachable',
  NTFY_403: 'the ntfy server refused it',
  NTFY_401: 'the ntfy server refused it',
  NTFY_429: 'the ntfy server is busy. try again later',
  NO_WAY: 'save it to your contacts first',
  'NTFY-PRIVATE_OFFLINE': 'restart ekho to message machines',
  NO_TOPIC: 'not an ntfy topic',
  GEO_OFFLINE: 'no internet or no relay',
  NO_CELL: 'not a place',
  RELAY_CLOSED: 'connection lost before it went',
  RELAY_OFFLINE: "couldn't reach the relay you both use",
  NOT_FOLLOWED: 'not met in person yet'
}

const { Clipboard, Keyboard, TextFragment, WebView } = native

// A way to send a message that failed again: what its button says, whether only
// the two of you, or those in the channel, can read it, and what sends it.
type Way = { word: string; send: () => void }

// The reactions offered first; any other can be typed.
const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '✅', '👎', '📡']
// How many of them show at once.
const FIRST = 6
// As tall as its details get before they scroll.
const FACTS = 240
// As wide as a row of things to do with a message gets.
const REACH = 420
// A button that takes the room there is, with its word in the middle; and one
// that's only a drawing over its word. As tall as each other.
const WIDE = { flexGrow: 1, alignItems: 'center', justifyContent: 'center', height: 46 } as const
// How many of those leave the main button beside them room for its word, on a
// narrow phone too.
const FITTING = 4
// How wide and tall a button in the line over or under a message is.

// Someone's picture beside what they say in a channel.
interface Face {
  seed: string
  // Someone you saved, and nothing says it isn't them.
  known: boolean
  // A machine: its card has a mast.
  mast: boolean
  picture: string | null
}

// What shows of a tapped message, by its id: every reaction, and its details.
interface Sheet {
  id: number | null
  emoji: boolean
  facts: boolean
  // How far down its details are scrolled, and the box they scroll in.
  down: number
  box: any
}

const closed = (): Sheet => ({
  id: null,
  emoji: false,
  facts: false,
  down: 0,
  box: null
})

// What a state means, for the details of a message.
export function meaning(msg: Message): string {
  if (msg.state === 'received') return 'received over ' + over(msg)
  if (msg.read === true) return 'they read it'
  if (msg.bridged !== undefined) {
    return 'you wrote this in ' + msg.bridged + ', copied here by the gateway'
  }
  if (msg.via === 'log') {
    if (msg.state === 'delivered') return 'one of their devices has it'
    if (msg.state === 'relayed') {
      return 'another device in this chat passes it on'
    }
    if (msg.state === 'sending') return 'on its way to one of their devices'
  }
  if (msg.via === 'nostr' && msg.state === 'sending') return 'on its way over the internet'
  if (msg.via === 'nostr' && msg.state === 'delivered') {
    return 'their phone has it'
  }
  if (msg.via === 'bitchat' && msg.state === 'delivered') return 'their phone has it'
  if (msg.via === 'bitchat' && msg.state === 'sending') return 'waiting for their phone to confirm'
  if (msg.state === 'delivered') return 'their radio confirmed it'
  if (msg.state === 'relayed') return 'another radio passed it on'
  if (msg.state === 'sending') {
    return msg.address?.startsWith('channel')
      ? 'waiting for another radio to pass it on'
      : 'waiting for their radio to confirm'
  }
  if (msg.reason === 'CANCELLED') return REASONS.CANCELLED
  if (msg.state === 'failed') return 'not delivered: ' + (REASONS[msg.reason ?? ''] ?? msg.reason)
  if (msg.via === 'irc') {
    return "irc doesn't confirm delivery"
  }
  if (msg.via === 'ntfy' || msg.via === 'ntfy-private') {
    return "ntfy doesn't confirm delivery"
  }
  if (msg.via === 'geo') return 'anyone in the place can read it'
  if (msg.via === 'bitchat') return 'anyone near can read it'
  if (msg.via === 'nostr') {
    return 'only they can read it'
  }
  return 'sent on the channel'
}

// What's typed was typed as private, SEND has asked about it since, or
// neither.
type Meant = 'private' | 'asked' | null

// Whether a bare `@name` is someone's.
type Knows = (name: string) => boolean

// What's typed and not sent, by conversation, with the message it answers
// and the files that go with it.
type Drafts = Map<string, { text: string; meant: Meant; answers: Message | null; files: Picked[] }>

// A conversation, log style: one line per message with time, who, the path
// it took and its state, then the text. The composer shows whether the
// next message is private, and how much room is left.
export default class Thread {
  ui: Ui
  root: any

  _back: any
  _title: any
  // Beside it while it's pinned to the top of chats.
  _pin: any
  // That our radio is being connected, where nothing goes without it.
  _waited: any
  // Beside the name, the network they're on, and which is drawn.
  _network: any
  _networkOf: Marked | null
  _code: any
  _controls: any
  _about: any
  _sub: any
  _banner: Banner
  // Above the messages, in a message request: what can be done with it.
  _request: any
  _requestKey: string
  // Who asked to connect and was put off, until ekho starts again.
  _later: Set<string>
  _list: any
  // In the bar at the top: ekho's lock, and `private` or `not private`.
  _reads: Reads
  // Who can read it and why it goes that way, under the bar on tapping that.
  _told: any
  // What it says as drawn, so it's drawn again only when that changes.
  _toldAs: string
  _explained: string | null
  _drafts: Drafts
  _writing: string | null
  _meant: Meant
  _askedAt: number
  _drawn: { id: string; locked: boolean } | null
  _input: any
  _composer: any
  // A chat with nothing in it yet: its landscape, large, and a few words.
  _empty: any
  _land: any
  _landOf: string
  _hello: any
  menu: MessageOptions
  offers: Offers
  // The box around the message input, lit while typing, and how many
  // characters fit on one of its lines.
  _perLine: number
  // Whether a line shows a position, so it's drawn again as radios move.
  placed: boolean
  // The list's width, to break links to fit it.
  _width: number
  _detail: any
  _open: Message | null
  // Of the open message: whether every reaction shows, and its details.
  _sheet: Sheet
  // The message being answered, and the line saying so above the box.
  _replyTo: Message | null
  _replying: any
  _replyingTo: string
  // Files shared from another app, to go with the next SEND, and their line
  // above the box.
  _adding: Picked[]
  _added: any
  _addedKey: string
  // What the list shows, to rebuild it only when that changes.
  _shown: string
  // The files drawn, by their message.
  _files: Map<Message, any>
  _recording: RecordingBar | null
  // The conversation and its length when last scrolled to the end, and until
  // when a scroll to the end is still settling.
  // The last line drawn, and the last one the reader was down at.
  _last: number | null
  _lastIn: string
  _seen: number | null
  // Just opened, so to its end; and for a moment after coming back to it.
  _fresh: boolean
  _backAt: number
  // The last message drawn while there are more below than are drawn at once.
  _held: number | null
  _arrow: Down
  // The same, and how long the last one was, when translations were last asked for.
  _wanted: string
  _settling: number
  // Kept at the end while the reader is there: through late layout, an
  // app opening on the conversation, previews and translations coming in.
  // Lost when they scroll up, back when they scroll down to it.
  _stick: boolean
  // Back to it: stay where the reader was.
  _kept: boolean
  // Each message's view, by what it shows: reused when the list is rebuilt,
  // so sending one builds one, not the whole conversation.
  _built: Map<string, any>
  // How many of the latest are shown, and what's above and below them: a
  // way to show earlier ones, and room under the last. Just opened (0), it's
  // as many as fill the screen, then the rest of the page a few at a time
  // above them, out of view (`_laying`), so it opens at once.
  _page: number
  // How many more to a screenful, just opened.
  _filling: boolean
  _laying: ReturnType<typeof setTimeout> | null
  // The chat a tap just opened, whose page shows with nothing in it yet, and
  // what's over the list until a screenful is (`_bring`).
  _opening: string | null
  _cover: any
  _under: any
  _earlier: any
  _pad: any
  _contentHeight: number
  _viewHeight: number
  // Until when scroll events are ours, from placing it, not the reader's.
  _quiet: number
  // Where we last put the list, to tell the reader's own scrolling from it.
  _put: number
  // Where the list was last scrolled to, by us or by hand.
  _scrolled: number
  // While we're putting it somewhere.
  _placing: boolean
  // Each message's view, by its id, and the one the reader is at, with how
  // far down it began: kept there when the list is laid out again.
  _views: Map<number, any>
  // Where each line's own lock goes, by its message's id, and what it shows.
  _locks: Map<number, { node: any; locked: boolean | null }>
  // The time under each message drawn that has one there.
  _times: Map<number, any>
  // Null once it's there.
  _anchor: { id: number; from: number } | null
  // What lights up in a message's view when a reply leads to it, and what's
  // lit now, with the colour it goes back to.
  _bubbles: WeakMap<any, any>
  // What's said over each message, whose name each stranger's is like, and how
  // each shows, for one redraw: any can change with the next.
  _saying: Map<Message, string>
  _alikes: Map<string, Contact | null>
  _faces: Map<Message, Face>
  // Emoji sent as lines of their own, by the message they're on, and those
  // lines, which aren't shown.
  _reacted: { on: Map<Message, Reaction[]>; lines: Map<Message, Message> }
  _lit: { node: any; was: any; timer: ReturnType<typeof setTimeout> } | null
  // How many more times to try, while the platform's own list is too short.
  _tries: number
  // Runs once scrolling stops; a translation that came in meanwhile waits
  // for it, as moving the list under a fling would throw it back.
  _rest: ReturnType<typeof setTimeout> | null
  _late: boolean
  _timers: ReturnType<typeof setTimeout>[]
  _emoji: any
  // Sounds and videos playing, by link, in this conversation: kept across
  // redraws so a message arriving doesn't stop one.
  _playing: Map<string, { player: any; id: number; made: number }>
  // How many were made, so a new one in an old one's place is told apart.
  _made: number
  _playingIn: string | null
  // Those of them that came up by themselves, waiting to be played.
  _waiting: Set<string>
  // Strangers' lines whose links the reader chose to open up, and the
  // "hidden" rows opened, by the message they follow ('' for the top).
  _unlocked: Set<number>
  _unhidden: Set<string>
  // Sending translated: what will go out, above the box, what that says
  // now, the text last asked for, and the wait before translating.
  _preview: any
  _previewKey: string
  _asked: string
  _askedOf: Translator | null
  _typing: ReturnType<typeof setTimeout> | null
  // Who can be mentioned in the conversation, and which names are someone's:
  // worked out when first needed, until someone comes, goes or writes.
  _here: { contact: Contact; last: Message | null; people: Somebody[]; knows: Knows } | null
  // Those picked for a message not sent yet, by conversation: still who's
  // meant if they leave, or another of that name comes.
  _picked: Map<string, Somebody[]>
  // What a command said, above the box, for you only; tapped away.
  _note: any
  _noteText: any

  constructor(ui: Ui) {
    this.ui = ui

    this._back = back(() => this.ui.back())
    this._title = text('', { color: colors.text, fontSize: 19, fontWeight: '600' }, 1)
    this._network = view({ display: 'none' })
    this._networkOf = null
    this._code = text('', { color: colors.geo, fontSize: 15 }, 1)
    this._sub = text('', { color: colors.failed, fontSize: 14 }, 1)
    this._request = view({})
    this._requestKey = ''
    this._later = new Set()
    this._list = scroll({ padding: PADDING, gap: 14 })
    this._width = 390
    this._list.on('layout', (frame: { width: number; height: number }) => {
      this._viewHeight = frame.height
      if (this._stick) this._toBottom()
      if (Math.abs(frame.width - this._width) < 1) return
      this._width = frame.width
      this._shown = ''
      this.ui.schedule()
    })
    this._reads = new Reads()
    this._told = view({ display: 'none' })
    this._toldAs = ''
    this._explained = null
    this._drafts = new Map()
    this._writing = null
    this._meant = null
    this._askedAt = 0
    this._drawn = null
    // A message's details, when one is tapped.
    this._detail = view({ display: 'none' })
    this._open = null
    this._sheet = closed()
    this._replyTo = null
    this._replying = view({ display: 'none' })
    this._replyingTo = ''
    this._adding = []
    this._added = view({ display: 'none' })
    this._addedKey = ''
    this._shown = ''
    this._files = new Map()
    this._recording = null
    this._last = null
    this._lastIn = ''
    this._fresh = true
    this._seen = null
    this._backAt = 0
    this._held = null
    this._arrow = new Down(() => this.toEnd())
    this._wanted = ''
    this._settling = 0
    this._stick = true
    this._kept = false
    this._built = new Map()
    this._page = 0
    this._filling = false
    this._laying = null
    this._opening = null
    this._cover = cover()
    this._earlier = link('show earlier messages', () => this.earlier(), {
      color: colors.accent,
      fontSize: 14,
      textAlign: 'center'
    })
    this._pad = view({ height: 20 })
    this._contentHeight = 0
    this._viewHeight = 0
    this._quiet = 0
    this._put = 0
    this._scrolled = 0
    this._bubbles = new WeakMap()
    this._saying = new Map()
    this._alikes = new Map()
    this._faces = new Map()
    this._reacted = { on: new Map(), lines: new Map() }
    this._lit = null
    this._placing = false
    this._views = new Map()
    this._locks = new Map()
    this._times = new Map()
    this._anchor = null
    this._tries = 0
    this._rest = null
    this._late = false
    this._list.content.on('layout', (frame: { height: number }) => {
      this._contentHeight = frame.height
      if (this._stick) this._toBottom()
      else this._stay()
    })
    this._list.on('scroll', (offset: { y: number }) => {
      // Off screen, or just back on: the platform's, not the reader's.
      if (this.ui.page !== 'thread') return
      if (Date.now() < this._backAt && offset.y < 1 && this._scrolled > this._viewHeight / 2) {
        return this._restore()
      }
      // Going to the end only ever goes down, so up is the reader's finger,
      // even while that settles: it's let go. Counted from where we put it, so
      // a slow drag adds up, and the least of it stops us going there again.
      const up = offset.y < this._put - 4
      if (!this._placing && offset.y < this._put - 1) {
        this._drop()
        this._list.nudge(0)
      }
      // Where we put it, now or last, isn't the reader moving on.
      if (!this._placing && Math.abs(offset.y - this._scrolled) >= 1) {
        this._anchor = null
        this._list.nudge(0)
      }
      this._scrolled = offset.y
      if (this._rest !== null) clearTimeout(this._rest)
      this._rest = setTimeout(() => this._rested(), REST)
      if (Date.now() < this._quiet && !up) return
      // The end of what's drawn is no end while more is held back (`_rested`).
      this._stick = this._held === null && offset.y >= this._contentHeight - this._viewHeight - 40
      this._point()
      if (this._stick) return
      this._settling = 0
      this._drop()
    })
    this._timers = []
    this._playing = new Map()
    this._made = 0
    this._playingIn = null
    this._waiting = new Set()
    this._unlocked = new Set()
    this._unhidden = new Set()
    this._preview = view({ display: 'none' })
    this._previewKey = ''
    this.placed = false
    this._asked = ''
    this._askedOf = null
    this._here = null
    this._picked = new Map()
    // As the lock's words are: marked at its side, with a cross to put it away.
    const note = style.composer.note()
    this._noteText = text('', note.words)
    this._note = press(
      view({ ...note.box, display: 'none' }, [
        view(note.bar),
        this._noteText,
        view(note.close, [glyph('clear', colors.muted)])
      ]),
      () => this.say(null)
    )
    this._typing = null
    // Lives across redraws, so a message arriving doesn't wipe what's typed.
    this._emoji = input('or type any emoji')
    this._emoji.returnKeyType = 'send'
    this._emoji.on('submit', () => {
      const emoji = this._emoji.value.trim()
      const msg = this._open
      if (emoji === '' || msg === null) return
      // Words are for the message box, which says who can read them.
      if (!isEmoji(emoji)) return this.say('emoji only. to write more, use reply')
      this._act(() => this.ui.messenger.react(msg, emoji))
    })

    // On a phone the box grows as the message does, up to a few lines; on a
    // desktop it's one line, Return sending.
    const phone = Bare.platform === 'android' || Bare.platform === 'ios'
    this._input = input('message', { multiline: phone })
    // A message, unlike a nick or a code: the keyboard's suggestions and
    // capitals help.
    this._input.autoCorrect = true
    this._input.autoCapitalize = 'sentences'
    this._input.returnKeyType = 'send'
    // The cursor in it says enough.
    this._input.focusRing = false
    this._perLine = 0
    this._input.on('submit', () => this._return())
    this._input.on('change', (value: string) => {
      // A message is one line: Return sends, on a phone too.
      if (value.includes('\n')) {
        this._input.value = value.replace(/\n$/, '').replace(/\n/g, ' ')
        // The last letter can come with the Return, or the text around it.
        this._renderCompletions()
        return this._return()
      }
      this._follow()
      this._redrawRoute()
      this._renderCount()
      this._grow()
      this._renderCompletions()
      this._renderPreview()
      this._translateSoon()
    })
    this._input.on('layout', (frame: { width: number }) => {
      const text = frame.width - INPUT_LEFT - INPUT_RIGHT
      const perLine = Math.max(1, Math.floor(text / (INPUT_SIZE * INPUT_CHAR)))
      if (perLine === this._perLine) return
      this._perLine = perLine
      this._grow()
      this._mark(this._input.value)
    })
    this.menu = new MessageOptions(this.ui)
    // Back to writing: the keyboard takes the room the options were in.
    this._input.on('focus', () => {
      if (this.menu.open) this.menu.show(false)
    })
    this.offers = new Offers()
    this._composer = new Composer(
      this._input,
      () => this._send(),
      () => this._clearDraft(),
      () => this._toggleMenu()
    )
    this._composer.root.on('layout', ({ height }: { height: number }) => this.offers.over(height))
    const above = [this._replying, this._added, this._note, this._preview]
    for (const node of above) this._composer.above.appendChild(node)
    this._grow()

    this._about = icon('info', () => this.ui.toggleInfo())
    this._controls = button('controls', () => this.ui.goTo(this.ui.selected!), chip(colors.accent))
    this._pin = view({ display: 'none' }, [glyph('pin', colors.soft)])
    this._waited = view({ display: 'none' })
    // A room to control has no way of its own to explain.
    const explain = () => (this.ui.selected?.fleet ? this.ui.toggleInfo() : this._explainRoute())
    this._banner = new Banner([
      this._back,
      // Their name, and the lock: a tap shows who can read it and how they're
      // reached, under it.
      press(
        view({ flexShrink: 1, height: 48, justifyContent: 'center', cursor: 'pointer' }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 9 }, [
            view({ flexShrink: 1 }, [this._title]),
            this._network,
            this._code,
            this._waited,
            this._pin,
            this._reads.root
          ]),
          this._sub
        ]),
        explain
      ),
      press(view({ flex: 1, height: 48, cursor: 'pointer' }), explain),
      this._controls,
      this._about
    ])
    // Behind the messages, until there are any.
    this._land = new Image()
    this._hello = text('', {
      color: colors.text,
      fontSize: 21,
      fontWeight: '600',
      textAlign: 'center',
      paddingHorizontal: 40
    })
    this._landOf = ''
    this._empty = view(
      {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        paddingTop: 72,
        display: 'none'
      },
      [this._land, this._hello]
    )
    this._under = view({ flex: 1 }, [this._empty, this._list, this._arrow.root])
    this.root = view({ flex: 1 }, [
      this._banner.root,
      this._told,
      this._request,
      view({ flex: 1 }, [this._under, this._cover]),
      this._composer.root,
      this.offers.root,
      this.menu.root
    ])
  }

  // A message request: replying accepts it; saving makes them a contact;
  // deleting drops them and what they sent.
  _renderRequest(contact: Contact): void {
    const { messenger } = this.ui
    const request = messenger.isRequest(contact)
    // Someone from a private channel who wrote first, until you answer.
    const thread = messenger.thread(contact)
    const mate =
      !request &&
      messenger.isForgettable(contact) &&
      !contact.answered &&
      thread.length > 0 &&
      thread.every((m) => m.state === 'received')
    const cell = isPlace(contact) ? contact.id.slice(contact.id.indexOf(':') + 1) : null
    const ask = this.ui.setup.nostr ? messenger.asking(contact) : null
    // The newest message has its button on its card: said here too once others
    // came after it.
    const asking = ask !== null && ask !== thread.at(-1) && !this._later.has(contact.id)
    // Not while a file of theirs waits: saying yes to that says yes to this.
    const direct =
      !asking && standing(contact) === 'asks' && this.ui.attachments?.offered(contact) !== true
    // On a linked device it's the phone's to answer.
    const relay =
      !asking && !direct && messenger.relay === null && relayStanding(contact) === 'asks'
    const bridged = cell === null ? null : messenger.bridgedTo(cell)
    const key =
      request || mate || asking || direct || relay
        ? contact.id +
          (mate ? '\u0000mate' : '') +
          (asking ? '\u0000' + ask.id : '') +
          (direct ? '\u0000direct' : '') +
          (relay ? '\u0000relay' + contact.onlyRelay!.theirs!.url : '')
        : bridged !== null
          ? contact.id + '\u0000' + bridged
          : ''
    if (key === this._requestKey) return
    this._requestKey = key
    clear(this._request)
    if (bridged !== null) {
      return this._renderBridge(contact, cell!, bridged)
    }
    if (asking) return this._renderAsking(contact, ask)
    if (direct) return this._renderDirect(contact)
    if (relay) return this._renderRelay(contact)
    if (!request && !mate) return
    this._request.appendChild(
      ruled(
        view(
          {
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 14
          },
          [
            text(
              mate
                ? style.say('in ' + contact.room + ' with you · not in your contacts', [
                    contact.room!
                  ])
                : style.say('message request · not in your contacts · reply to accept'),
              { color: colors.muted, fontSize: 13 }
            ),
            view({ flexDirection: 'row', gap: 8 }, [
              button('save to contacts', () => messenger.save(contact, true), primary()),
              mate
                ? button(
                    'mute and delete',
                    () => messenger.muteRoommate(contact),
                    chip(colors.failed)
                  )
                : button('delete', () => messenger.forget(contact), chip(colors.failed))
            ])
          ]
        )
      )
    )
  }

  // Someone you know from IRC or the radio asks to connect on ekho.
  _renderAsking(contact: Contact, ask: Message): void {
    const { messenger } = this.ui
    const who = this.ui.called(contact).name
    this._request.appendChild(
      ruled(
        view(
          {
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 14
          },
          [
            text(style.say(who + ' wants to connect on ekho', [who]), {
              color: colors.text,
              fontSize: 14
            }),
            text(style.say(whatConnects(messenger, ask), askNames(messenger, ask)), {
              color: colors.muted,
              fontSize: 13,
              lineHeight: 19
            }),
            view({ flexDirection: 'row', gap: 8 }, [
              button('connect', () => messenger.connect(contact, ask), primary()),
              button('not now', () => this._putOff(contact), chip(colors.muted)),
              ...(messenger.isRequest(contact)
                ? [button('delete', () => messenger.forget(contact), chip(colors.failed))]
                : [])
            ])
          ]
        )
      )
    )
  }

  // Someone in your contacts wants to connect directly over the internet.
  _renderDirect(contact: Contact): void {
    const { messenger } = this.ui
    const who = this.ui.called(contact).name
    this._request.appendChild(
      ruled(
        view(
          {
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 14
          },
          [
            text(style.say(who + ' wants to send photos and files directly', [who]), {
              color: colors.text,
              fontSize: 14
            }),
            text(style.say(EACH), { color: colors.muted, fontSize: 13, lineHeight: 19 }),
            view({ flexDirection: 'row', gap: 8 }, [
              button('allow', () => messenger.setDirect(contact, true), primary()),
              button('not now', () => messenger.setDirect(contact, false), chip(colors.muted))
            ])
          ]
        )
      )
    )
  }

  // Someone in your contacts wants to keep your messages to one relay.
  _renderRelay(contact: Contact): void {
    const { messenger } = this.ui
    const url = contact.onlyRelay!.theirs!.url!
    const { name } = this.ui.called(contact)
    this._request.appendChild(
      ruled(
        view(
          {
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 14
          },
          [
            text(style.say(name + ' wants your messages to use only this relay', [name]), {
              color: colors.text,
              fontSize: 14
            }),
            text(hostOf(url), { color: colors.nostr, fontSize: 14 }),
            text(style.say(RELAY_SEES), { color: colors.muted, fontSize: 13, lineHeight: 19 }),
            view({ flexDirection: 'row', gap: 8 }, [
              button('allow', () => messenger.setOnlyRelay(contact, url), primary()),
              button('not now', () => messenger.setOnlyRelay(contact, null), chip(colors.muted))
            ])
          ]
        )
      )
    )
  }

  _putOff(contact: Contact): void {
    this._later.add(contact.id)
    this.ui.schedule()
  }

  // A place a bridge copies onto a channel: what that means, and the offer
  // to read and write them as one chat.
  _renderBridge(contact: Contact, cell: string, channel: string): void {
    this._request.appendChild(
      ruled(
        view(
          {
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 14
          },
          [
            text(
              style.say(
                'a gateway shares messages between this place and the irc channel ' + channel + '.',
                [channel]
              ),
              { color: colors.soft, fontSize: 14, lineHeight: 20 }
            ),
            text(
              style.say(
                'join them to see each message once. you can split them again in ' +
                  channel +
                  "'s details.",
                [channel]
              ),
              { color: colors.muted, fontSize: 13, lineHeight: 19 }
            ),
            view({ flexDirection: 'row', gap: 8 }, [
              button('show as one chat', () => this.ui.actions.linkPlace(channel, cell), primary()),
              button('keep apart', () => this.ui.actions.keepApart(cell), chip(colors.muted))
            ])
          ]
        )
      )
    )
  }

  render(): void {
    const contact = this.ui.selected
    if (contact === null) return
    this._saying.clear()
    this._alikes.clear()
    this._faces.clear()

    this._takeDraft(contact)
    restyle(this._back, { display: this.ui.compact ? 'flex' : 'none' })
    const { name, network } = this.ui.called(contact)
    if (this._title.text !== name) this._title.text = name
    if (this._networkOf !== network) {
      this._networkOf = network
      clear(this._network)
      if (network !== null) this._network.appendChild(networkMark(network))
      this._network.style = { display: network === null ? 'none' : 'flex' }
    }
    const code = codeOf(contact)
    if (this._code.text !== code) this._code.text = code
    restyle(this._code, { display: code === '' ? 'none' : 'flex' })
    restyle(this._pin, { display: this.ui.isPinned(contact) ? 'flex' : 'none' })
    this._renderComing(this.ui.waitsFor(contact))
    const mast = contact.machine !== null || contact.fleet !== null
    this._banner.wear(seedOf(contact), this.ui.compact ? this.ui.width : 0, mast)
    // A machine's own words, when something in a room isn't right.
    const wrong = contact.fleet !== null && roomLine(this.ui, contact).wrong
    const sub = wrong ? this.ui.reachLine(contact) : ''
    if (this._sub.text !== sub) this._sub.text = sub
    restyle(this._sub, { display: wrong ? 'flex' : 'none' })
    // A room has things to run, and nobody to write to.
    const room = contact.fleet !== null
    restyle(this._controls, { display: this.ui.controlled(contact) ? 'flex' : 'none' })
    restyle(this._composer.root, { display: room ? 'none' : 'flex' })
    this._renderRequest(contact)

    // A reply belongs to its conversation.
    if (this._replyTo !== null && this._replyTo.contact !== contact.id) this._replyTo = null
    this._renderRoute(contact)
    this._renderReplying()
    this._renderAdded(contact)
    this.renderCompose()
    this._renderDetail(contact)

    // Another conversation: what played in the last one stops.
    if (this._playingIn !== contact.id) {
      this._page = 0
      for (const url of [...this._playing.keys()]) this._silence(url)
      this._playingIn = contact.id
    }
    if (this._opening !== contact.id) this._opening = null
    covered(this._cover, this._under, this._opening !== null)
    if (this._opening !== null) return this._layLater(FRAME)
    this._reacted = this.ui.messenger.reactions(contact)
    // Left while it was still filling in: on with it.
    if (this._page > 0 && this._page < PAGE) this._layLater(LAY_NEXT)
    this._renderLines(contact)
  }

  _renderComing(what: Waited | null): void {
    if (what === (this._waited.children[0]?.icon ?? null)) return
    clear(this._waited)
    if (what !== null) this._waited.appendChild(waited(what, colors.text))
    this._waited.style = { display: what === null ? 'none' : 'flex' }
  }

  _renderEmpty(contact: Contact, empty: boolean): void {
    restyle(this._empty, { display: empty ? 'flex' : 'none' })
    if (!empty) return
    const { name } = this.ui.called(contact)
    this._hello.text = contact.channel
      ? style.say('say hello')
      : style.say('say hello to ' + name, [name])
    const { night } = theme.current
    const width = Math.min(this.ui.compact ? this.ui.width : 480, 480)
    const of = [seedOf(contact), night, width].join()
    if (of === this._landOf) return
    this._landOf = of
    const file = drawings()?.scene(seedOf(contact), night, true, width) ?? null
    this._land.style = {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width,
      height: sceneHeight(true),
      display: file === null ? 'none' : 'flex'
    }
    if (file !== null) this._land.source = file
  }

  // The messages alone.
  _renderLines(contact: Contact): void {
    const whole = this._whole(contact)
    this._holdBack(whole)
    const thread = this._lines(contact)
    const talks = contact.machine === null && contact.fleet === null && !isTopic(contact)
    this._renderEmpty(contact, whole.length === 0 && talks)
    const now = this.ui.messenger.now()
    if (this._page === 0) this._start(contact, thread)

    // Redraws come often (presence, status): the list is rebuilt only when
    // what it shows changed, and so it keeps its place otherwise.
    const positions = thread.slice(-this._page).map((m) => this._positionKey(contact, m))
    this.placed = positions.some((said) => said !== '')
    const shown = [
      contact.id,
      displayName(contact),
      dayIndex(now),
      this._open?.id ?? '',
      // Each line's lock is against the chat's, which follows the route: the
      // place is kept as they change, and every message's view is reused.
      this._via(contact),
      ...thread.map(
        (m) =>
          m.id +
          m.state +
          (m.reason ?? '') +
          (m.repeats ?? '') +
          reacted(this._reactions(m)) +
          // More of a paste.
          ',' +
          m.text.length
      ),
      // How each went, which can be known only later.
      ...thread.map((m) => [m.link, m.also, m.read].join()),
      // Joining two people renames their lines.
      ...thread.filter((m) => m.state === 'received').map((m) => this._named(contact, m)),
      ...thread.filter((m) => m.file !== undefined).map((m) => this._fileKey(contact, m)),
      ...thread.slice(-this._page).map((m) => this._mentioned(m)),
      ...thread
        .slice(-this._page)
        .map((m) => (contact.channel && m.state === 'received' ? this._says(contact, m) : '')),
      // A picture often comes later, and saving someone puts a ring round theirs.
      ...thread.slice(-this._page).map((m) => this._lineFace(contact, m)),
      ...thread.map((m) => this._stands(contact, m)),
      ...thread.filter((m) => m.state === 'sending').map((m) => waitsFor(m, this._toThem(contact))),
      // The radio's channels, or someone's radio, may be known only later.
      ...thread.slice(-this._page).map((m) => this._todo(contact, m)),
      ...this.ui.messenger.hidden(contact).map((m) => m.id + ':' + m.after),
      ...positions,
      // Saving someone, or getting their key, opens up their links.
      ...thread.slice(-this._page).map((m) => this._plain(contact, m)),
      ...this._unhidden,
      ...this._unlocked,
      this.ui.loadLinks,
      this.ui.networkIcons,
      this.ui.nameColors,
      this.ui.ticks
    ].join('|')
    const kept = this._kept
    this._kept = false
    this._progress(contact)
    if (shown === this._shown) {
      if (this._held !== null) this._point(whole)
      return this._lockLines(contact)
    }
    this._shown = shown

    // Where the reader was, to stay there after the rebuild.
    // Not back there yet from the last rebuild: that's still the place.
    if (this._anchor === null || !this._views.has(this._anchor.id)) {
      this._anchor = this._reading(this._list.contentOffset.y)
    }
    this._tries = TRIES
    // The latest few on opening, as a phone builds each message slowly;
    // earlier ones a page at a time on asking (`earlier`).
    const recent = thread.slice(-this._page)
    this._showVideos(contact, recent)
    // Opening a conversation, or a message in: its latest of theirs are
    // translated, apart from drawing; what comes back redraws once a batch.
    // Asked first, so each is drawn with room for it.
    const upTo = contact.id + ':' + thread.length + ':' + (thread.at(-1)?.text.length ?? 0)
    if (upTo !== this._wanted) {
      this._wanted = upTo
      this.ui.translator?.want(
        thread
          .slice(-30)
          .filter((m) => m.state === 'received' && m.notice !== true)
          .map((m) => this._question(m))
      )
    }
    const views = new Map<number, any>()
    // What the list holds, in order: each message's view, reused if it
    // shows the same, with a day's heading before its first, and more room
    // where it turns from theirs to ours, or back. Headings and gaps are
    // reused too, so a message in moves nothing but itself.
    const built = new Map<string, any>()
    const reuse = (key: string, make: () => any) => {
      const node = this._built.get(key) ?? make()
      built.set(key, node)
      return node
    }
    const wanted: any[] = []
    if (thread.length > recent.length) wanted.push(this._earlier)
    // Hidden lines go as one quiet row after the message they came after:
    // at the top if that one's gone, unless it's only out of view.
    const hidden = new Map<string, Message[]>()
    const inView = new Set(recent.map((m) => m.id))
    const inThread = new Set(whole.map((m) => m.id))
    for (const m of this.ui.messenger.hidden(contact)) {
      const after = this._shownBefore(contact, m.after ?? null)
      const at = after !== null && inView.has(after) ? String(after) : ''
      if (at === '' && after !== null && inThread.has(after)) continue
      hidden.set(at, [...(hidden.get(at) ?? []), m])
    }
    const hiddenRow = (at: string) => {
      const lines = hidden.get(at)
      if (lines === undefined) return
      const key =
        'hidden\u0000' + at + '\u0000' + lines.length + lines.at(-1)!.id + this._unhidden.has(at)
      wanted.push(reuse(key, () => this._hidden(at, lines)))
    }
    hiddenRow('')
    let day = -1
    // A chat is in the order it came, so a day can come round again, each time
    // under a heading of its own: a view can be in the list only once.
    const headed = new Map<number, number>()
    let side: boolean | null = null
    let sealed: boolean | null = null
    // The message just over this one, with nothing between them.
    let last: { node: any; msg: Message } | null = null
    // Those whose time the message right under them says.
    const told = new Set<number>()
    for (const msg of recent) {
      if (dayIndex(msg.time) !== day) {
        day = dayIndex(msg.time)
        const heading = dayLabel(msg.time, now)
        const nth = (headed.get(day) ?? 0) + 1
        headed.set(day, nth)
        wanted.push(
          reuse(['day', day, heading, nth].join('\u0000'), () =>
            text(style.say(heading), { color: colors.muted, fontSize: 13, textAlign: 'center' })
          )
        )
      }
      // Something that happened, not something said: a line of its own.
      if (msg.notice === true) {
        wanted.push(
          reuse('notice\u0000' + msg.id, () =>
            msg.change === true ? afresh(msg) : happened(contact, msg)
          )
        )
        continue
      }
      // A line only where a chat stops being private, or is again. Which way
      // each message went, as private as before, is in its details. Nothing
      // is said about a message whose privacy isn't known.
      const went = wentPrivate(this.ui.messenger, contact, msg)
      if (went !== null) {
        if (sealed !== null && went !== sealed && contact.places.length === 0) {
          // One that came both ways is as open as its open copy: named for it.
          const by = !went && this.ui.messenger.sealed(msg) ? msg.also! : msg.via
          const now = 'now over ' + over(msg, by)
          wanted.push(reuse(['via', msg.id, now, went].join('\u0000'), () => turn(now, went)))
        }
        sealed = went
      }
      const mine = msg.state !== 'received'
      if (side !== null && side !== mine) {
        wanted.push(reuse('gap\u0000' + msg.id, () => view({ marginTop: -6 })))
      }
      side = mine
      const above = last !== null && wanted.at(-1) === last.node ? last.msg : null
      const goesOn = above !== null && this._goesOn(contact, above, msg)
      if (above !== null && sameMinute(above, msg)) told.add(above.id)
      const node = reuse(this._key(contact, msg) + (goesOn ? '\u0000on' : ''), () =>
        this._message(contact, msg, goesOn)
      )
      last = { node, msg }
      views.set(msg.id, node)
      wanted.push(node)
      if (this._open?.id === msg.id) wanted.push(this._detail)
      hiddenRow(String(msg.id))
    }
    // Room under the last message, before the box.
    wanted.push(this._pad)
    this._built = built
    this._views = views
    this._fill(wanted)
    this._lockLines(contact)
    this._timeLines(told)
    // Laid out at the end of this turn, before this.
    queueMicrotask(() => {
      if (!this._list.destroyed) this._stay()
    })
    // To the end on opening a conversation, and when a message is added while
    // there; otherwise where the reader was. A rebuild while a scroll to the end is
    // still settling goes to the end too: restoring the offset it caught
    // halfway would scroll back up.
    // At the end already, or where the reader is, the layout keeps it
    // (`_toBottom`, `_stay`), with nothing to scroll later.
    const fresh = this._fresh || this._lastIn !== contact.id
    this._fresh = false
    this._lastIn = contact.id
    const end = thread.at(-1) ?? null
    const added = (end?.id ?? null) !== this._last
    // Scrolled up, only one of yours takes you down: one of theirs is counted
    // on the arrow there.
    const ours = added && end !== null && end.state !== 'received' && end.notice !== true
    if ((!kept && (fresh || (added && (this._stick || ours)))) || Date.now() < this._settling) {
      this.toEnd()
    }
    this._last = end?.id ?? null
    this._point(whole)
  }

  // Scrolled up, what comes in below takes nothing off the top, so more is
  // drawn; past MOST it's only counted on the arrow until the reader gets
  // there, as a phone holds only so many views. At the end, a page is enough.
  _holdBack(whole: Message[]): void {
    let last = this._still(whole, this._held ?? this._last)
    this._seen = this._still(whole, this._seen)
    // All that was drawn went, as older ones do: on from the oldest left.
    const gone = this._held !== null && last === null && whole[0]?.contact === this._lastIn
    if (gone && whole.length > PAGE) {
      last = whole[PAGE - 1].id
      this._seen ??= last
    }
    const from = whole.findIndex((m) => m.id === last)
    this._held = null
    const came = whole.slice(from + 1)
    if (from === -1 || came.length === 0 || this._page < PAGE) return
    if (this._stick || this._fresh) {
      this._page = PAGE
      return
    }
    // One of yours takes you down to it.
    const end = came.at(-1)!
    if (end.state !== 'received' && end.notice !== true) {
      this._page = PAGE
      return
    }
    if (this._page + came.length <= MOST) this._page += came.length
    else this._held = last
  }

  // A message, or if it's gone since, the one drawn nearest it, before
  // it if there is one.
  _still(whole: Message[], id: number | null): number | null {
    const ids = new Set(whole.map((m) => m.id))
    if (id === null || ids.has(id)) return id
    const drawn = [...this._views.keys()]
    const at = drawn.indexOf(id)
    const before = drawn.slice(0, at + 1).filter((other) => ids.has(other))
    return before.at(-1) ?? drawn.slice(at + 1).find((other) => ids.has(other)) ?? null
  }

  // The reader got to the last one drawn: the next ones below it, and as many
  // fewer above.
  _further(whole: Message[]): void {
    const at = whole.findIndex((m) => m.id === this._held)
    // Gone just now: the redraw to come sees to it.
    if (at === -1) return
    this._held = whole[at + PAGE]?.id ?? null
    this._last = this._held ?? whole.at(-1)!.id
    this._page = Math.min(MOST, this._page + PAGE)
    this._shown = ''
    this.render()
  }

  // Just opened: the last few, whose screen shows at once, then as many as fill
  // it, straight after, and the rest once it's still.
  _start(contact: Contact, thread: Message[]): void {
    const all = Math.min(PAGE, thread.length)
    // Only a few more than those: not worth a second go. The whole page,
    // which those still to come go on.
    if (all <= FEW + LAY) {
      this._page = PAGE
      return
    }
    this._page = FEW
    this._filling = true
    this._layLater(0)
  }

  // How many of the latest fill the screen, going by their words: a few more
  // rather than too few.
  _screenful(contact: Contact, thread: Message[]): number {
    const tall = this._viewHeight || UNSEEN
    const across = Math.max(10, Math.floor(this._width / LETTER))
    let height = 0
    let count = 0
    while (count < Math.min(PAGE, thread.length) && height < tall) {
      const msg = thread[thread.length - 1 - count]
      const before = thread[thread.length - 2 - count]
      const on = before !== undefined && this._goesOn(contact, before, msg)
      height += (on ? SHORTEST_ON : SHORTEST) + WORDS_LINE * (wrapped(msg.text, across) - 1)
      count++
    }
    return count
  }

  // The rest of the page, once what's in view is: a few messages at a time, so
  // a tap or a scroll meanwhile is never kept waiting.
  _layLater(wait: number): void {
    if (this._laying !== null) return
    this._laying = setTimeout(() => {
      this._laying = null
      const contact = this.ui.selected
      // Left for another screen, or being scrolled: once it's back, or stops.
      if (contact === null || this.ui.page !== 'thread' || !this.shows(contact)) return
      if (this._list.destroyed) return
      if (this._opening !== null) return this._bring(contact)
      if (this._rest !== null && !this._stick) return
      this._lay(contact)
    }, wait)
  }

  _lay(contact: Contact): void {
    if (this._page >= PAGE) return
    if (whenUntouched(() => this._layLater(0))) return
    const filling = this._filling
    this._filling = false
    const full = filling ? this._screenful(contact, this._lines(contact)) : 0
    this._page = Math.min(PAGE, Math.max(full, this._page + LAY))
    this._saying.clear()
    this._alikes.clear()
    this._faces.clear()
    this._renderLines(contact)
    if (this._page < PAGE) this._layLater(filling ? LAY_FIRST : LAY_NEXT)
  }

  // A chat whose page a tap just opened: its latest messages, a few a turn so
  // the page slides in meanwhile, and seen once they fill the screen.
  _bring(contact: Contact): void {
    this._reacted = this.ui.messenger.reactions(contact)
    const thread = this._lines(contact)
    this._page += BRING
    if (this._page >= this._screenful(contact, thread)) {
      this._opening = null
      if (this._page + LAY >= thread.length) this._page = PAGE
    }
    this._saying.clear()
    this._alikes.clear()
    this._faces.clear()
    this._renderLines(contact)
    if (this._opening !== null) return this._layLater(0)
    covered(this._cover, this._under, false)
    if (this._page < PAGE) this._layLater(LAY_FIRST)
  }

  // Each line's lock is against the chat's, which follows the route. That
  // comes and goes as paths do, most of all on coming back to ekho, so only
  // the lock is drawn again, never the message.
  _lockLines(contact: Contact): void {
    const { messenger } = this.ui
    const chat = this._via(contact)
    const messages = new Map(messenger.thread(contact).map((m) => [m.id, m]))
    for (const [id, lock] of this._locks) {
      const msg = messages.get(id)
      if (msg === undefined || !this._views.has(id)) {
        this._locks.delete(id)
        continue
      }
      const locked = lineLock(messenger, contact, msg, chat)
      if (locked === lock.locked) continue
      lock.locked = locked
      clear(lock.node)
      if (locked !== null) lock.node.appendChild(padlock(locked, 12, colors.soft))
      lock.node.style = { display: locked === null ? 'none' : 'flex' }
    }
  }

  // Several sent in the same minute say it once, under the last. In place, as a
  // message drawn anew for the one that came under it would flash its photo.
  _timeLines(told: Set<number>): void {
    for (const [id, time] of this._times) {
      if (!this._views.has(id)) {
        this._times.delete(id)
        continue
      }
      const display = told.has(id) ? 'none' : 'flex'
      if ((time.style.display ?? 'flex') !== display) time.style = { ...time.style, display }
    }
  }

  // Scrolling stopped: what's here is translated, and near the top the page
  // before is loaded.
  _rested(): void {
    this._rest = null
    // Someone's info is over it: they're who is selected, not who this is.
    if (this.ui.page !== 'thread') return
    const contact = this.ui.selected
    if (contact === null || this._list.destroyed) return
    const thread = this._lines(contact)
    // The rest of the page, held back while the list moved.
    if (this._page < PAGE) this._layLater(0)
    const top = this._list.contentOffset.y
    const here = thread.slice(-this._page).filter((m) => {
      const node = this._views.get(m.id)
      if (node === undefined || node.destroyed || m.state !== 'received') return false
      const { y, height } = node.measure()
      return y + height > top - this._viewHeight && y < top + this._viewHeight
    })
    this._ask(here)
    // Not while the last page is still being laid out above the reader.
    const put = this._anchor === null
    const more = put && !this._stick && top < this._viewHeight && thread.length > this._page
    if (more) return this.earlier()
    const low = top >= this._contentHeight - this._viewHeight - 40
    if (put && low && this._held !== null) return this._further(this._whole(contact))
    // Got to the end while the list was still being placed.
    if (put && low && !this._stick) {
      this._stick = true
      this._point()
    }
    if (this._late) {
      this._late = false
      this._shown = ''
      this.render()
    }
  }

  // Drawn again when it's back: with room for it now, so nothing moves then.
  _ask(messages: Message[]): void {
    const translator = this.ui.translator ?? null
    if (translator === null) return
    const texts = messages.filter((m) => m.notice !== true).map((m) => this._question(m))
    const before = texts.filter((text) => translator.pending(text)).length
    translator.want(texts)
    if (texts.filter((text) => translator.pending(text)).length > before) this._late = true
  }

  // The message at the top of what's shown, and how far below the top it
  // starts (above it, when it's part way out).
  _reading(offset: number): { id: number; from: number } | null {
    for (const [id, node] of this._views) {
      if (node.destroyed) continue
      const { y, height } = node.measure()
      if (y + height > offset) return { id, from: y - offset }
    }
    return null
  }

  // Laid out again: that message back where it was, whatever changed above.
  // The platform's own list grows a moment later, a long one on a slow phone,
  // and can't be scrolled there until then: again until it is, unless the
  // reader moves on.
  _stay(): void {
    const node = this._anchor === null ? undefined : this._views.get(this._anchor.id)
    if (node === undefined || node.destroyed || this._stick) {
      this._anchor = null
      return this._allInView()
    }
    const y = Math.max(0, Math.min(this._reach(), node.measure().y - this._anchor!.from))
    const there = () => Math.abs(y - this._list.contentOffset.y) < 1
    // Nowhere yet, before it's first laid out: a Mac ends the app if sent there.
    if (!there() && !Number.isNaN(y)) this._scroll(y)
    if (there() || this._tries-- === 0) {
      this._anchor = null
      this._list.nudge(0)
      return this._allInView()
    }
    this._timers.push(setTimeout(() => this._stay(), 50))
  }

  // The list's children made `wanted`, moving only what's out of place:
  // what's no longer shown is destroyed, apart from the list's own pieces,
  // which are kept for next time.
  _fill(wanted: any[]): void {
    const content = this._list.content
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if ([this._earlier, this._pad, this._detail].includes(child)) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  // What the conversation shows as lines: all but the emoji shown on others.
  _lines(contact: Contact): Message[] {
    const whole = this._whole(contact)
    if (this._held === null) return whole
    return whole.slice(0, whole.findIndex((m) => m.id === this._held) + 1)
  }

  _whole(contact: Contact): Message[] {
    return this.ui.messenger.thread(contact).filter((m) => !this._reacted.lines.has(m))
  }

  // That message, or if it's an emoji shown on another, the line before it.
  _shownBefore(contact: Contact, id: number | null): number | null {
    const thread = this.ui.messenger.thread(contact)
    let at = thread.findIndex((m) => m.id === id)
    if (at === -1) return id
    while (at >= 0 && this._reacted.lines.has(thread[at])) at--
    return at === -1 ? null : thread[at].id
  }

  // In a channel each says who, as far as there's room; with one person there's
  // no one else it could be.
  _reactors(contact: Contact, on: Reaction[], mine: boolean): any {
    return reactions(on, mine, (r) => (contact.channel ? this._reactor(r) : null))
  }

  _reactor(r: Reaction): string {
    if (r.address === null) return style.say('you')
    const { contacts } = this.ui.messenger
    const known = contacts.byNode(r.address) ?? contacts.byNick(r.address)
    return known === null ? (r.from ?? r.address) : displayName(known)
  }

  _reactions(msg: Message): Reaction[] {
    return [...(msg.reactions ?? []), ...(this._reacted.on.get(msg) ?? [])]
  }

  // Whether it's this conversation that was last drawn here.
  shows(contact: Contact): boolean {
    return this._playingIn === contact.id
  }

  // A conversation opened anew: its latest page.
  // Back to it, where the reader was: what came in meanwhile doesn't move
  // them, unless they were at its end.
  keep(): void {
    this._kept = !this._stick
    // Taken off the screen, a list can come back at its top.
    this._backAt = Date.now() + BACK
    this._restore()
  }

  _restore(): void {
    if (this._stick) return this._toBottom()
    this._anchor = this._reading(this._scrolled)
    this._tries = TRIES
    this._stay()
  }

  // The arrow to the latest, while the reader is up from it, with how many of
  // theirs came in since they were there.
  _point(thread: Message[] | null = null): void {
    if (this._stick) {
      this._seen = this._last
      return this._arrow.show(false)
    }
    // Never over what a tapped message opened.
    const clear = this._open === null
    if (thread === null) return this._arrow.show(clear, this._arrow.count)
    const from = thread.findIndex((m) => m.id === this._seen)
    const below = from === -1 ? [] : thread.slice(from + 1)
    const theirs = below.filter((m) => m.state === 'received' && m.notice !== true)
    this._arrow.show(clear, theirs.length)
  }

  opened(contact: Contact, soon = false): void {
    this._fresh = true
    // Not still open under another chat, where back would seem to do nothing.
    this._open = null
    this.menu.show(false)
    this.offers.reset()
    const here = this.shows(contact)
    const drawn = here && this._opening === null
    // Left before any of it was seen: from its start again.
    if (this._opening !== null && !soon) this._page = 0
    // The one last here is still drawn, and used again.
    if (drawn) this._page = Math.min(PAGE, this._page)
    this._opening = soon && !drawn ? contact.id : null
    // Not after what was still to come in the last one.
    if (this._opening !== null) this._unlay()
    this._shown = ''
  }

  // A page of earlier messages above those shown, the reader kept where
  // they were rather than taken to the end.
  earlier(): void {
    this._page = Math.max(PAGE, this._page) + PAGE
    this._shown = ''
    this._stick = false
    this._settling = 0
    this._late = false
    this.render()
  }

  // From a reply to the message it answers, however far up: brought into view
  // unless it's all there already, and lit for a moment.
  _leadTo(msg: Message): void {
    const node = this._views.get(this._lineOf(msg)?.id ?? -1)
    if (node !== undefined && this._inView(node)) this._light(node)
    else this.goTo(msg)
  }

  // A message brought into view and lit, from here or another screen.
  goTo(msg: Message): void {
    const line = this._lineOf(msg)
    // Gone since: only so many are kept.
    if (line === null) return
    const thread = this._whole(this.ui.selected!)
    this._held = null
    this._last = thread.at(-1)!.id
    // In a chat just opened, what comes in from now on is new.
    if (this._lastIn !== this.ui.selected!.id) this._seen = this._last
    // Drawn now, if a tap on the chat had yet to.
    this._opening = null
    this._drop()
    this._page = Math.max(PAGE, this._page)
    while (this._page < thread.length - thread.indexOf(line)) this._page += PAGE
    this._shown = ''
    this._stick = false
    this._settling = 0
    this._late = false
    // As if drawn already: a chat just opened would go to its end.
    this._kept = true
    this.render()
    // Gone to once it's laid out (`_stay`), with some of what came before
    // it above.
    this._anchor = { id: line.id, from: this._viewHeight / 4 }
    this._light(this._views.get(line.id))
  }

  // The line a message is, or for an emoji shown on another, that one. By id:
  // a linked device gets every message anew from the phone.
  _lineOf({ id }: Message): Message | null {
    const msg = this.ui.messenger.thread(this.ui.selected!).find((m) => m.id === id)
    return msg === undefined ? null : (this._reacted.lines.get(msg) ?? msg)
  }

  _inView(node: any): boolean {
    const { y, height } = node.measure()
    const top = this._list.contentOffset.y
    return y >= top && y + height <= top + this._viewHeight
  }

  _light(whole: any): void {
    if (whole === undefined) return
    this._unlight()
    const node = this._bubbles.get(whole) ?? whole
    const was = node.style.backgroundColor
    // A bubble keeps its own corners.
    const { borderRadius = style.corner.panel } = node.style
    node.style = { ...node.style, borderRadius, backgroundColor: colors.line }
    this._lit = { node, was, timer: setTimeout(() => this._unlight(), LIT) }
  }

  _unlight(): void {
    if (this._lit === null) return
    const { node, was, timer } = this._lit
    this._lit = null
    clearTimeout(timer)
    if (!node.destroyed) node.style = { ...node.style, backgroundColor: was }
  }

  // To the latest message, as on opening, or when the keyboard opens and the
  // list shrinks: the offset stays put, which would leave older messages in
  // view.
  toEnd(): void {
    this._stick = true
    this._settling = Date.now() + 400
    // The latest aren't drawn: they are now, and it's gone to.
    if (this._held !== null) return this.render()
    this._point()
    this._toBottom()
  }

  _unlay(): void {
    if (this._laying !== null) clearTimeout(this._laying)
    this._laying = null
  }

  // No longer shown anywhere (a theme change built a new one): nothing
  // pending may touch its views.
  close(): void {
    if (this._rest !== null) clearTimeout(this._rest)
    this._rest = null
    this._unlay()
    this._drop()
    this._unlight()
    if (this._typing !== null) clearTimeout(this._typing)
    this._typing = null
  }

  // To the end, as the content is laid out. The platform's own list can take
  // a moment longer to grow, as in `_stay`: again until it's there, unless
  // the reader moves on.
  _toBottom(): void {
    this._drop()
    this._tries = TRIES + EARLY
    this._chase()
  }

  _chase(): void {
    this._scroll(Number.MAX_SAFE_INTEGER)
    if (this._reach() - this._list.contentOffset.y < 1) return
    if (this._tries-- === 0) return this._list.nudge(0)
    // Closely at first: a line just added is out of view until it's there.
    this._timers = [setTimeout(() => this._chase(), this._tries >= TRIES ? 5 : 50)]
  }

  // How far down the list can be scrolled: its padding too, on every platform,
  // as `scroll` puts that on a view inside it.
  // With nothing to scroll the reader is at the end, as when a chat was emptied
  // while they were up in it.
  _allInView(): void {
    if (this._stick || this._held !== null || this._page < PAGE || !(this._reach() <= 40)) return
    this._stick = true
    this._point()
  }

  _reach(): number {
    return this._list.content.measure().height - this._viewHeight
  }

  // Whatever was still to be scrolled to, given up.
  _drop(): void {
    for (const timer of this._timers) clearTimeout(timer)
    this._timers = []
  }

  _scroll(y: number): void {
    this._quiet = Date.now() + 300
    this._placing = true
    this._list.contentOffset = { y }
    this._placing = false
    this._scrolled = this._put = this._list.contentOffset.y
    // As far as it could go for now: drawn where it's going.
    const short = Math.min(y, this._reach()) - this._put
    this._list.nudge(short >= 1 ? short : 0)
  }

  // Hidden lines: "3 hidden", tapped to show them, dimmed, each with why.
  _hidden(at: string, lines: Message[]): any {
    const open = this._unhidden.has(at)
    const toggle = () => {
      if (open) this._unhidden.delete(at)
      else this._unhidden.add(at)
      this.render()
    }
    const row = press(
      view({ cursor: 'pointer', alignSelf: 'center' }, [
        text(lines.length + ' hidden' + (open ? ' · hide' : ''), {
          color: colors.muted,
          fontSize: 13,
          textAlign: 'center'
        })
      ]),
      toggle
    )
    if (!open) return row
    return view({ gap: 6 }, [
      row,
      ...lines.map((m) =>
        text((m.from ?? '') + ': ' + m.text + '  · ' + WHY[m.hidden!], {
          color: colors.muted,
          fontSize: 14,
          opacity: 0.7
        })
      )
    ])
  }

  // Tap a message for what to do with it; tap it again, or close, to hide that.
  // A keyboard left open would leave room for little else: it goes.
  _toggle(msg: Message): void {
    this._open = this._open !== null && this._open.id === msg.id ? null : msg
    if (this._open !== null) Keyboard.dismiss()
    this._emoji.value = ''
    // Drawn again whole: the message it's for is marked.
    this.render()
  }

  // Back puts away what a tapped message opened; false if nothing is.
  dismiss(): boolean {
    if (this._open === null) return false
    this._toggle(this._open)
    return true
  }

  // What to do with a message, one thing standing out: sending it again if it
  // failed, else answering it. The rest is in one quiet row at the bottom, close
  // always its last. What it is, how it came and who can read it are a tap
  // further, in its details; those open above, so nothing moves from under the
  // finger; only what's wrong with it shows at once.
  _renderDetail(contact: Contact): void {
    // Drawn anew under the reader, as a line comes in: where they were in it.
    const { box: was } = this._sheet
    if (was !== null && !was.destroyed) this._sheet.down = was.contentOffset.y
    this._sheet.box = null
    redraw(this._detail, [this._emoji], (content) => this._drawDetail(content, contact))
  }

  _drawDetail(content: Content, contact: Contact): void {
    const msg = this._open
    // Gone from this thread (another conversation, or joined away).
    if (msg === null || !this.ui.messenger.thread(contact).some((m) => m.id === msg.id)) {
      this._open = null
      this._sheet = closed()
      this._detail.style = { display: 'none' }
      return
    }
    if (this._sheet.id !== msg.id) this._sheet = { ...closed(), id: msg.id }
    const sheet = this._sheet

    // Under the message, right where it is, from edge to edge.
    this._detail.style = {
      marginHorizontal: -PADDING,
      paddingHorizontal: PADDING,
      paddingTop: 10,
      paddingBottom: 6,
      gap: 10,
      backgroundColor: colors.well
    }
    if (sheet.facts) content.appendChild(this._details(contact, msg))
    for (const node of this._wrongs(contact, msg)) content.appendChild(node)
    const waits = this._waits(contact, msg)
    if (waits !== null) content.appendChild(waits)
    if (msg.state === 'received' && sheet.emoji) content.appendChild(this._emoji)
    if (msg.state === 'received') content.appendChild(this._picks(msg))
    const failed = msg.state === 'failed'
    const again = failed ? this._again(contact, msg) : []
    const chips = failed ? again : this._stops(contact, msg)
    if (chips.length > 0) content.appendChild(this._row(chips, { flexWrap: 'wrap', gap: 8 }))
    for (const row of this._actions(contact, msg, again.length === 0)) {
      content.appendChild(this._row(row))
    }
    ruled(content)
  }

  // No wider than a hand's reach where the window is.
  _row(nodes: any[], own: object = {}): any {
    return view({ flexDirection: 'row', alignItems: 'center', maxWidth: REACH, ...own }, nodes)
  }

  // Everything known of a message, and whether to hear from its sender.
  _details(contact: Contact, msg: Message): any {
    const sheet = this._sheet
    const facts = view({ gap: 8 }, this._facts(contact, msg))
    const box = view({}, [facts])
    // With a long message among them they'd push the message box off the screen:
    // they scroll then. What scrolls has no height of its own, so it's known only
    // once they're laid out, at the end of this turn.
    queueMicrotask(() => {
      if (box.destroyed || !(facts.measure().height > FACTS)) return
      detach(facts)
      const long = scroll({}, { height: FACTS })
      long.content.appendChild(facts)
      box.appendChild(long)
      this._down(sheet, long)
    })
    const more = [...this._linked(msg), ...this._judging(contact, msg)]
    return view({ gap: 10, paddingBottom: 4 }, [
      box,
      ...(more.length > 0 ? [this._row(more, { flexWrap: 'wrap', gap: 8 })] : [])
    ])
  }

  // To where the reader was in the details, once there's that much to scroll:
  // it's laid out at the end of this turn, and Android's can take longer. Until
  // then another redraw keeps the place it was going to. What's shorter now ends
  // above that place; `got` is as far as it went, and above that the reader has
  // scrolled since.
  _down(sheet: Sheet, long: any, tries = 100, got = 0): void {
    if (sheet.down === 0) {
      sheet.box = long
      return
    }
    setTimeout(() => {
      if (long.destroyed) return
      const moved = long.contentOffset.y < got
      if (!moved) long.contentOffset = { y: sheet.down }
      const { y } = long.contentOffset
      if (!moved && tries > 0 && Math.abs(y - sheet.down) > 1) {
        return this._down(sheet, long, tries - 1, y)
      }
      sheet.box = long
    }, 16)
  }

  // Why one of ours waits: you and each way out, with what keeps it from going.
  // On a linked device the phone sends it, and only it knows.
  _waits(contact: Contact, msg: Message): any {
    const reach = this._toThem(contact)
    if (msg.state !== 'sending' || waitsFor(msg, reach) === null) return null
    const { messenger, setup } = this.ui
    if (messenger.relay !== null) {
      return text(style.say("your phone can't reach them yet"), {
        color: colors.soft,
        fontSize: 15
      })
    }
    const working = this.ui.nearby?.radio === 'on'
    const bluetooth = !setup.bluetooth
      ? 'off in ekho'
      : (this.ui.bluetoothProblem() ?? (working ? null : 'not working'))
    const near = this.ui.bitchat
    const bitchat =
      near === null
        ? "this device can't"
        : near.state === 'off'
          ? 'bitchat is off'
          : this.ui.bitchatProblem()
    const radio = setup.lora ? this._radioFor(contact, msg) : { up: false, says: 'off in ekho' }
    const ways = waysOut(contact, msg, reach, { bluetooth, bitchat, radio, nostr: setup.nostr })
    if (ways.length === 0) return null
    const line = ({ name, says }: WayOut) =>
      view({ flexDirection: 'row', gap: 10 }, [
        text(style.say(name), { color: colors.text, fontSize: 15, lineHeight: 20, width: 72 }),
        text(style.say(says), { color: colors.soft, fontSize: 15, lineHeight: 20, flex: 1 })
      ])
    const lit = ways.map((way) => way.up)
    return view({ flexDirection: 'row', alignItems: 'center', gap: 14 }, [
      rings(lit, 56, colors.accent),
      view({ flex: 1, gap: 2 }, ways.map(line))
    ])
  }

  // What keeps one that waits from going by radio.
  _radioFor(contact: Contact, msg: Message): { up: boolean; says: string } {
    const { messenger } = this.ui
    if (messenger.radio === null) return { up: false, says: 'not connected' }
    if (messenger.radioLock(contact) !== 'locked') return { up: true, says: "can't be private" }
    if (!messenger.fitsRadio(msg)) return { up: true, says: 'too long' }
    if (messenger.airing(contact)) return { up: true, says: 'sending another first' }
    return { up: true, says: 'not heard lately' }
  }

  // What matters before anything is done with it: that it failed and why, that
  // it may not be from who it says, and that it's open where the chat is private.
  _wrongs(contact: Contact, msg: Message): any[] {
    const { messenger } = this.ui
    const says = (words: string, color: string, names: string[] = []) =>
      text(style.say(words, names), { color, fontSize: 15, lineHeight: 20 })
    const wrongs = []
    if (msg.state === 'failed') wrongs.push(says(meaning(msg), colors.failed))
    // Not once another of ours went.
    const ours = this._reactions(msg).filter((r) => r.address === null)
    const last = ours.at(-1)
    if (last?.state === 'failed') {
      wrongs.push(says('your ' + last.emoji + ' failed: try again', colors.failed))
    }
    const sender = msg.state === 'received' ? messenger.sender(msg) : null
    const trust = sender === null ? null : messenger.trust(msg)
    if (sender !== null && trust === 'suspect') {
      const name = displayName(sender)
      const names = [name, msg.proof?.key ?? '', ...sender.logins.map((l) => l.account)]
      wrongs.push(says(explain(trust, name, msg, sender), colors.irc, names))
    }
    // Said at the top already where the chat is open too.
    const chat = privacy(messenger, contact, this._via(contact)).word
    if (wentPrivate(messenger, contact, msg) === false && chat !== 'not private') {
      wrongs.push(says('not private: ' + privacyOf(messenger, contact, msg).says, colors.irc))
    }
    return wrongs
  }

  // The reactions used most, in one row a thumb hits; the others, and a field for
  // any emoji, behind the last, open above them. On the message itself over LoRa; elsewhere a
  // short text.
  _picks(msg: Message): any {
    const sheet = this._sheet
    const pick = (glyph: string, onpress: () => void) =>
      button(glyph, onpress, { ...style.reaction(), exact: true })
    const react = (emoji: string) =>
      pick(emoji, () => this._act(() => this.ui.messenger.react(msg, emoji)))
    const row = (picks: any[]) => this._row(picks, { gap: 6 })
    const more = pick(sheet.emoji ? '−' : '+', () => {
      sheet.emoji = !sheet.emoji
      this._renderDetail(this.ui.selected!)
    })
    const first = row([...EMOJI.slice(0, FIRST).map(react), more])
    if (!sheet.emoji) return first
    const rest = EMOJI.slice(FIRST).map(react)
    // As many across as the first, so they line up.
    while (rest.length <= FIRST) rest.push(view({ flex: 1 }))
    return view({ gap: 6 }, [row(rest), first])
  }

  // Each way one that failed can go again, the way it was going first; for one
  // that waits, the way it would only go by if asked to.
  _ways(contact: Contact, msg: Message): Way[] {
    const failed = msg.state === 'failed'
    if (!failed && !isWaiting(msg)) return []
    const { messenger } = this.ui
    const sealed = messenger.sealed(msg)
    const ways: Way[] = []
    if (failed && this._retries(contact, msg)) {
      ways.push({
        word: sealed
          ? 'retry privately'
          : isPlace(contact) || isNear(contact)
            ? 'retry'
            : 'retry by radio',
        send: () => messenger.retry(msg)
      })
    }
    if (contact.nicks.length > 0 && bytes(msg.text) <= LONGEST_IRC && !holdsKey(msg.text)) {
      const way = {
        word: sealed ? 'send via irc · not private' : 'send via irc',
        send: () => messenger.sendViaIrc(msg)
      }
      if (msg.via === 'irc') ways.unshift({ ...way, word: 'retry via irc' })
      else ways.push(way)
    }
    return ways
  }

  // What a tap on one that failed is for, said beside it.
  _todo(contact: Contact, msg: Message): string {
    const ways = this._ways(contact, msg)
    if (ways.length === 0) return ''
    if (ways.length > 1) return ' · tap to retry or use irc'
    return ways[0].word.startsWith('send') ? ' · tap to send via irc' : ' · tap to retry'
  }

  // Those side by side, the first filled in as the message box's own send is.
  _again(contact: Contact, msg: Message): any[] {
    return this._ways(contact, msg).map(({ word, send }, i) =>
      button(word, () => this._act(send), {
        ...(i === 0 ? primary() : chip(colors.text)),
        ...WIDE,
        paddingHorizontal: 6,
        fontSize: 15
      })
    )
  }

  // For one that waits: not to send it, or to send it now where others can read
  // it.
  _stops(contact: Contact, msg: Message): any[] {
    if (!isWaiting(msg)) return []
    const { messenger } = this.ui
    const chips = this._ways(contact, msg).map(({ word, send }) =>
      button(word, () => this._act(send), chip(colors.irc))
    )
    // On a linked device it's the phone's to stop, once it has it.
    const can = messenger.relay === null || (messenger.cancels && msg.ref !== undefined)
    if (can) {
      const stop = () => this._act(() => messenger.cancel(msg))
      chips.unshift(button("don't send", stop, chip(colors.text)))
    }
    return chips
  }

  // Whether trying again could work: not by radio to a node it doesn't know, or
  // from a channel it doesn't have.
  _retries(contact: Contact, msg: Message): boolean {
    const { messenger } = this.ui
    if (msg.reason === 'NO_NODE') return false
    if (messenger.sealed(msg) || isPlace(contact) || isNear(contact)) return true
    if (isRadioRoom(contact)) return true
    if (!contact.channel) return contact.nodes.length > 0
    // The phone pairs its radio's channels: here, what it sent says there's one.
    if (messenger.mirrored && msg.via === 'lora') return true
    return !messenger.channelsKnown || messenger.radioChannel(contact) !== null
  }

  // Answering it, and the everyday things to do with it. `first`: nothing comes
  // before answering, so that's what stands out; else it's one of the rest. In
  // rows: one, unless there's too much beside it for its own word to fit.
  _actions(contact: Contact, msg: Message, first: boolean): any[][] {
    const mine = msg.state !== 'received'
    const sheet = this._sheet
    // A drawing over its word, for what's not the main thing to do.
    const actions: ((size: object) => any)[] = []
    const quiet = (kind: Kind, word: string, onpress: () => void, on = false) => {
      const color = on ? colors.accent : colors.soft
      actions.push((size) => labelled(kind, word, onpress, size, color))
    }
    const reply = () => this._reply(msg)
    if (!first) quiet('reply', 'reply', reply)
    // A file is no words to translate or copy.
    if (msg.file === undefined) {
      quiet('copy', 'copy', () => this._act(() => Clipboard.setString(this._question(msg))))
      if (this.ui.keepsNotes) {
        const keep = () => this._act(() => this.ui.keepMessage(msg, this._question(msg)))
        quiet('note', 'keep', keep)
      }
      // Any message of theirs can be translated, or shown as written again:
      // people mix English and Bulgarian, in either alphabet.
      const { translator } = this.ui
      if (!mine && parseReport(msg.text) === null && translator?.state === 'on') {
        const english = translator.translation(this._question(msg))
        if (english === null) {
          const translate = () => this._act(() => translator.translate(this._question(msg)))
          quiet('language', 'translate', translate)
        }
      }
    }
    const details = () => {
      sheet.facts = !sheet.facts
      sheet.box = null
      sheet.down = 0
      this._renderDetail(contact)
    }
    quiet('info', 'details', details, sheet.facts)
    quiet('clear', 'close', () => this._toggle(msg))

    const even = () => actions.map((draw) => draw({ flex: 1 }))
    if (!first) return [even()]
    const main = { ...primary(), ...WIDE, flex: 1, fontSize: 16 }
    if (actions.length > FITTING) return [[button('reply', reply, main)], even()]
    const beside = actions.map((draw) => draw({ width: 60 }))
    return [[button('reply', reply, { ...main, marginRight: 4 }), ...beside]]
  }

  // The links in a message, to copy without the words around them.
  _linked(msg: Message): any[] {
    if (msg.file !== undefined) return []
    const urls = links(msg.text)
    if (urls.length === 0 || msg.text.trim() === urls[0]) return []
    const copy = () => this._act(() => Clipboard.setString(urls.join('\n')))
    return [button('copy link', copy, chip(colors.soft))]
  }

  // Everything known of a message, a row each.
  _facts(contact: Contact, msg: Message): any[] {
    const mine = msg.state !== 'received'
    const row = (name: string, value: string, color: string = colors.text) =>
      view({ flexDirection: 'row', gap: 10 }, [
        text(style.say(name), { color: colors.muted, fontSize: 14, width: 64 }),
        text(value, { color, fontSize: 14, flex: 1 })
      ])
    const rows: any[] = []
    const now = this.ui.messenger.now()
    // Held by a relay and come in long after: it's where it was written.
    const late = msg.late === true ? ' · reached you later' : ''
    rows.push(row('when', style.say(dayLabel(msg.time, now) + ' ' + clock(msg.time) + late)))
    rows.push(row('from', mine ? style.say('you') : (msg.from ?? displayName(contact))))
    if (msg.source !== undefined) rows.push(row('sent by', msg.source))
    const sender = mine ? null : this.ui.messenger.sender(msg)
    // Under a nick or a radio's name in a channel: whose it is, if you saved
    // them, a tap from their info.
    if (contact.channel && sender?.saved) {
      // Something says it isn't from them: only that the nick is theirs.
      const doubt = doubted(sender, msg)
      const name = displayName(sender)
      const whose = doubt
        ? row('nick of', name + ' ›')
        : row('contact', name + ', in your contacts ›', colors.accent)
      whose.style = { ...whose.style, cursor: 'pointer' }
      rows.push(press(whose, () => this.ui.showInfo(sender)))
      const names = doubt ? [] : otherNames(sender, msg.from)
      if (names.length > 0) rows.push(row('also', names.join(' · ')))
    }
    if (sender !== null) {
      // One you never met has no key to go by, but how it's known is as true.
      const known = sender.saved && msg.notice !== true && !doubted(sender, msg)
      const proven = this.ui.messenger.trust(msg) ?? (known ? 'unproven' : null)
      if (proven !== null) {
        const name = displayName(sender)
        const names = [name, msg.proof?.key ?? '', ...sender.logins.map((l) => l.account)]
        rows.push(row('who', style.say(explain(proven, name, msg, sender), names)))
      }
    }
    if (!mine && msg.automated !== undefined) {
      rows.push(row('auto', style.say('looks automated: ' + automatedWhy(msg.automated))))
    }
    const reacts = byEmoji(this._reactions(msg)).map(([emoji, who]) => {
      const names = who.map((r) =>
        r.address !== null ? r.from : r.state === 'failed' ? 'you, failed: try again' : 'you'
      )
      const said = style.say(
        names.join(', '),
        who.map((r) => r.from ?? '')
      )
      return row(emoji, said)
    })
    // What went over a path only said there's a file: it goes another way.
    if (msg.file !== undefined) {
      const { name, size: bytes } = msg.file
      rows.push(row('file', name + (bytes > 0 ? ' · ' + size(bytes) : '')), ...reacts)
      const record = this.ui.attachments?.of(msg) ?? null
      const now = this._fileNow(contact, record)
      const stands =
        record !== null
          ? standsNow(record, now)
          : msg.state === 'delivered'
            ? style.say(now.name + ' has it', [now.name])
            : ''
      if (stands !== '') rows.push(row('state', stands))
      if (msg.via === 'bitchat') {
        const { word, says, locked } = privacyOf(this.ui.messenger, contact, msg)
        rows.push(row(word, style.say(says, [displayName(contact)]), lockColor(locked)))
        return rows
      }
      const straight = 'only you two can open it. it goes straight between your phones'
      rows.push(row('private', style.say(straight), lockColor(true)))
      return rows
    }
    const report = mine ? null : parseReport(msg.text)
    if (this.ui.messenger.askStands(contact, msg) !== null) {
      rows.push(row(mine ? 'sent' : 'wrote', msg.text))
    }
    if (!mine && withoutTags(msg.text) !== msg.text) rows.push(row('wrote', msg.text))
    if (report !== null) {
      rows.push(row('signal', reportSignal(report)))
      // Every radio it came through too, as they sent it.
      rows.push(row('report', msg.text))
    }
    // In full, as its card doesn't say it. A radio's or channel's is only to
    // copy: a channel's holds its key.
    const urls = links(msg.text)
    for (const url of urls.filter((u) => !opensHere(u) && !holdsKey(u))) {
      rows.push(row('link', lines(url, this._linkWidth()).join('\n')))
    }
    rows.push(
      row(
        'path',
        style.say(this._path(msg) + (msg.address ? ' · ' + msg.address : ''), [msg.address ?? '']),
        pathColor(msg.via)
      )
    )
    rows.push(...reacts)
    const lock = privacyOf(this.ui.messenger, contact, msg)
    rows.push(
      row(
        lock.locked ? 'private' : 'open',
        style.say(lock.says, [displayName(contact)]),
        lockColor(lock.locked)
      )
    )
    const reach = this._toThem(contact)
    const waits = mine ? waitsFor(msg, reach) : null
    const far = this.ui.messenger.relay !== null
    const stands =
      waits !== null
        ? waits
        : (msg.reason === 'CANCELLED' ? 'not sent' : msg.state) +
          ' · ' +
          (far && msg.state === 'sending' ? 'through your phone' : meaning(msg))
    rows.push(row('state', style.say(stands), msg.state === 'failed' ? colors.failed : colors.text))
    return rows
  }

  // Whether to hear from them again, in a public chat: apart from what's done
  // every day, so it isn't tapped by mistake.
  _judging(contact: Contact, msg: Message): any[] {
    const mine = msg.state !== 'received'
    const actions: any[] = []
    // Anyone in a public chat can be muted, here where lines are judged;
    // someone you know in a place, shown always.
    const { messenger } = this.ui
    if (!mine && messenger.judged(contact, msg) && !messenger.mirrored) {
      if (messenger.standing(contact, msg) !== 'trusted' || messenger.isAlways(msg)) {
        actions.push(
          button('mute ' + (msg.from ?? ''), () => this._act(() => messenger.mute(msg)), {
            ...chip(colors.failed),
            names: [msg.from ?? '']
          })
        )
      }
      if (msg.via === 'geo') {
        const always = messenger.isAlways(msg)
        actions.push(
          button(
            always ? 'stop always showing' : 'always show',
            () => this._act(() => messenger.always(msg, !always)),
            chip(colors.text)
          )
        )
      }
    }
    return actions
  }

  // Do something with the open message, then put its details away.
  _act(fn: () => void): void {
    this._open = null
    fn()
    this.render()
  }

  // Whether a message in a channel goes on from the one over it: the same
  // person soon after, with nothing new to say of either. One name does.
  _goesOn(contact: Contact, before: Message, msg: Message): boolean {
    if (!contact.channel || msg.state !== 'received') return false
    // Either way: one from another device's history comes in after newer ones.
    if (Math.abs(msg.time - before.time) > TOGETHER || before.state !== 'received') return false
    if (this._reactedAlone(contact, msg)) return this._reactedAlone(contact, before)
    // A tap on it opens the link, so it needs the buttons beside its name.
    if (links(msg.text).length > 0 && !this._plain(contact, msg)) return false
    return (
      !this._reactedAlone(contact, before) &&
      this._says(contact, msg) === this._says(contact, before)
    )
  }

  // All that's said over a message in a channel but its time, worked out once
  // a redraw. Its network shows from its path and the name it came under.
  _says(contact: Contact, msg: Message): string {
    let says = this._saying.get(msg)
    if (says === undefined) this._saying.set(msg, (says = this._saysNow(contact, msg)))
    return says
  }

  _saysNow(contact: Contact, msg: Message): string {
    const { messenger } = this.ui
    return [
      this._named(contact, msg),
      msg.from,
      msg.via,
      // Two who go by one name are two.
      messenger.sender(msg)?.id ?? senderKey(msg),
      msg.source,
      this._doubts(contact, msg),
      contact.places.length > 0 ? this._path(msg) : '',
      wentPrivate(messenger, contact, msg)
    ].join('\u0000')
  }

  // Whether something about who sent it has to be said beside their name.
  _doubts(contact: Contact, msg: Message): string {
    const { messenger } = this.ui
    const looks = this._alike(contact, msg)
    return [
      looks === null ? '' : displayName(looks),
      changed(messenger.trust(msg), msg) ?? '',
      msg.automated === undefined ? '' : 'automated'
    ].join('')
  }

  // The contact a stranger's name looks like, if any.
  _alike(contact: Contact, msg: Message): Contact | null {
    const { messenger } = this.ui
    if (messenger.standing(contact, msg) !== 'stranger' || msg.from === null) return null
    // Every contact is gone through for a stranger's name: once a redraw.
    let looks = this._alikes.get(msg.from)
    if (looks === undefined) {
      looks = messenger.lookalike(contact, msg)
      this._alikes.set(msg.from, looks)
    }
    return looks
  }

  // A reaction to a message that isn't here: a line of its own.
  _reactedAlone(contact: Contact, msg: Message): boolean {
    return (
      contact.channel &&
      contact.places.length === 0 &&
      msg.state === 'received' &&
      msg.repeats === undefined &&
      msg.source === undefined &&
      loneReaction(msg.text) !== null &&
      this._reactions(msg).length === 0 &&
      this._doubts(contact, msg) === ''
    )
  }

  // That line: who, and the emoji. The rest is a tap away.
  _aloneLine(contact: Contact, msg: Message, goesOn: boolean): any {
    const selected = this._open !== null && this._open.id === msg.id
    const small = { color: colors.muted, fontSize: 14, lineHeight: 20 }
    return press(
      view(
        {
          flexDirection: 'row',
          gap: 5,
          paddingHorizontal: 6,
          paddingVertical: 3,
          marginLeft: faceWidth(contact) + FACE_GAP,
          marginTop: goesOn ? CLOSER : 0,
          alignSelf: 'flex-start',
          maxWidth: '85%',
          backgroundColor: selected ? colors.well : undefined,
          cursor: 'pointer'
        },
        [
          view({ flexShrink: 1 }, [
            text(this.ui.calledIn(contact, msg, this._named(contact, msg)).name, small, 1)
          ]),
          text(style.say('reacted ' + loneReaction(msg.text)), small),
          this._lockOf(msg)
        ]
      ),
      () => this._toggle(msg),
      () => this._hold(msg)
    )
  }

  // How someone shows beside what they say. Someone who may not be the contact
  // they're named as is anyone else, with no picture.
  _faceOf(contact: Contact, msg: Message): Face | null {
    if (msg.state !== 'received') return null
    let face = this._faces.get(msg)
    if (face === undefined) this._faces.set(msg, (face = this._faceNow(contact, msg)))
    return face
  }

  _faceNow(contact: Contact, msg: Message): Face {
    const { messenger } = this.ui
    if (!contact.channel && messenger.trust(msg) === 'suspect') {
      const seed = nameSeed(this._named(contact, msg))
      return { seed, known: false, mast: false, picture: null }
    }
    if (!contact.channel) {
      const mast = contact.machine !== null || contact.fleet !== null
      return { seed: seedOf(contact), known: false, mast, picture: this.ui.picture(contact) }
    }
    const doubtful = messenger.trust(msg) === 'suspect'
    const sender = doubtful ? null : messenger.sender(msg)
    // As they'd be once a contact, so a tap on them doesn't change it.
    const named = msg.place?.name ?? this._named(contact, msg)
    const known = msg.via === 'lora' ? msg.address! : named
    const seed = sender === null ? nameSeed(known) : seedOf(sender)
    const saved = sender?.saved === true
    // A picture of their own could be a copy of the one they're named like.
    const hidden = doubtful || this._alike(contact, msg) !== null
    return {
      seed,
      known: saved && !hidden,
      mast: sender !== null && sender.machine !== null,
      picture: hidden ? null : sender === null ? this._published(msg) : this.ui.picture(sender)
    }
  }

  // All that changes how it's drawn, but the look and its colour.
  _lineFace(contact: Contact, msg: Message): string {
    const face = this._faceOf(contact, msg)
    return face === null ? '' : [face.seed, face.known, face.picture].join(' ')
  }

  // The picture in the public profile of someone on IRC who's no contact.
  _published(msg: Message): string | null {
    if (msg.via !== 'irc') return null
    return this.ui.shownBy(this.ui.publics?.ofNick(msg.from!) ?? null)
  }

  // Drawn at the start of what they say.
  _drawFace(contact: Contact, msg: Message, { seed, mast, picture, known }: Face): any {
    const wide = faceWidth(contact)
    const ringed = contact.channel && known
    // A little into the space around it, so nothing beside it moves.
    const face = avatar(seed, ringed ? wide + 2 * OUT - 8 : wide, { picture, mast })
    const box = view(
      {
        position: 'absolute',
        left: ringed ? -OUT : 0,
        top: ringed ? 2 - OUT : 2,
        padding: ringed ? 2 : 0,
        borderWidth: ringed ? 2 : 0,
        borderColor: colors.known,
        borderRadius: 12
      },
      [face]
    )
    if (!contact.channel || !this.ui.messenger.canOpen(msg)) return box
    box.style = { ...box.style, cursor: 'pointer' }
    return press(box, () => this._sender(msg))
  }

  // A line's own lock, where it isn't the chat's: filled by `_lockLines`.
  _lockOf(msg: Message): any {
    const lock = view({ display: 'none' })
    this._locks.set(msg.id, { node: lock, locked: null })
    return lock
  }

  // `goesOn`: from the message over it (`_goesOn`), so under the same name.
  _message(contact: Contact, msg: Message, goesOn = false): any {
    if (this._reactedAlone(contact, msg)) return this._aloneLine(contact, msg, goesOn)
    const mine = msg.state !== 'received'
    const failed = msg.state === 'failed'
    const who = this._faceOf(contact, msg)

    // Yours on the right, theirs on the left, as in other messengers; whose
    // it is shows by the side, and in a channel theirs carry a name.
    const time = text(clock(msg.time), { color: colors.muted, fontSize: 13 })
    const head: any[] = []
    // The lock at the top says it for the whole chat; a line
    // carries its own only when it differs, a private one in an open chat.
    head.push(this._lockOf(msg))
    // How much of it there is with the name, and whether that's all that's said.
    let withName = 0
    if (!mine) {
      // By the person, where they're one: a nick and a node joined into one
      // contact show under one name, the one they were given.
      const sender = this.ui.messenger.sender(msg)
      const looks = this.ui.messenger.lookalike(contact, msg)
      const proven = this.ui.messenger.trust(msg)
      // In a channel, people you saved stand out. It says you know the name,
      // not that it's them.
      const known = sender?.saved === true && proven !== 'suspect' && looks === null
      // With one person, the top of the chat names them, so their lines don't.
      if (contact.channel) {
        const { name: from, network } = this.ui.calledIn(contact, msg, this._named(contact, msg))
        // On one line, cut where it must be: a radio's name can fill a small
        // phone, and may be known only later, which moves nothing where there's
        // only the time beside it.
        const own = this.ui.nameColors ? nameColor(who!.seed) : colors.soft
        const look = {
          color: known ? colors.known : own,
          fontSize: known ? 16 : 15,
          fontWeight: known ? '600' : '500',
          flexShrink: 1
        }
        const name = text(from, look, 1)
        const row = { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }
        const label =
          network === null
            ? [name]
            : [view({ flexShrink: 1 }, [name]), networkMark(network, colors.edge)]
        // Their name opens their info, where two of them can be joined into one person.
        head.push(
          this.ui.messenger.canOpen(msg)
            ? press(view({ ...row, cursor: 'pointer' }, label), () => this._sender(msg))
            : view(row, label)
        )
        withName = head.length
      }
      // One machine sends for several things: which this is.
      if (msg.source !== undefined) {
        head.push(text(msg.source, { color: colors.text, fontSize: 13, fontWeight: '600' }))
      }
      // A stranger named like someone you saved.
      if (looks !== null) {
        head.push(
          text(style.say('not your ' + displayName(looks), [displayName(looks)]), {
            color: colors.soft,
            fontSize: 14
          })
        )
      }
      // Another key or login than theirs before; tapping the message says more.
      const change = changed(proven, msg)
      if (change !== null) head.push(text(style.say(change), { color: colors.muted, fontSize: 13 }))
      // Canned-looking: said, never hidden; why is in the details.
      if (msg.automated !== undefined) {
        head.push(text(style.say('looks automated'), { color: colors.muted, fontSize: 13 }))
      }
    }
    // The path is in the details. In a channel with a bridged place it's on
    // every message, as they mix.
    if (contact.places.length > 0) {
      head.push(
        text(style.say('[' + this._path(msg) + ']'), { color: pathColor(msg.via), fontSize: 13 })
      )
    }
    // A stranger's links are words until the reader opens them up: no tap
    // that opens a page, no preview fetched, which would tell their server
    // where we are.
    const urls = links(msg.text)
    const plain = this._plain(contact, msg)
    // One of ours says how it stands where any message does.
    let stands: any = null
    if (mine && msg.file !== undefined) {
      const record = this.ui.attachments?.of(msg) ?? null
      stands = this._fileStands(contact, msg, record)
      head.push(stands)
    } else if (mine) {
      // Failed says what to do; why is in the details.
      const waits = waitsFor(msg, this._toThem(contact))
      const word = waits ?? (msg.read === true ? 'read' : msg.state)
      const said = failed
        ? style.say((msg.reason === 'CANCELLED' ? 'not sent' : 'failed') + this._todo(contact, msg))
        : msg.bridged !== undefined
          ? style.say('yours · copied from ' + msg.bridged, [msg.bridged])
          : style.say(word)
      const plain = !failed && msg.bridged === undefined
      const got = ['delivered', 'relayed', 'read'].includes(word)
      const color = failed ? colors.failed : got ? colors.accent : colors.muted
      head.push(this._ticks(plain ? word : '') ?? text(said, { color, fontSize: 13 }))
    }

    const look = style.message
    // Theirs in Bulgarian shows in English once translated; the original is
    // in its details.
    // Ours sent translated shows what we typed, and says so; what went out is in its details, like
    // the original of theirs.
    const english = mine
      ? (msg.wrote ?? null)
      : (this.ui.translator?.translation(this._question(msg)) ?? null)
    // How well someone was heard: numbers, put in one quiet line of our own.
    const report = mine ? null : parseReport(msg.text)
    const inOther = report === null && english !== null && english !== this._question(msg)
    const translated = inOther
    // On its way: said where it will be, and with room kept for it, so what's
    // being read doesn't move when it comes.
    const coming = report === null && this._coming(msg)
    const onlyNamed = head.length === withName
    // Ticks go after it, words before.
    const stood = mine && this.ui.ticks && !failed && msg.bridged === undefined
    head.splice(stood ? head.length - 1 : head.length, 0, time)
    // Both: the Bulgarian as it was sent, and the English under it.
    const both = (translated || coming) && this.ui.originals
    // Otherwise a line beside it says it isn't as it was written, there while
    // the English is on its way too, so nothing moves when it comes. Open, the
    // original is under it, as translation apps have it.
    const lined = (translated || coming) && !both
    const selected = this._open !== null && this._open.id === msg.id
    // A link its card shows isn't written out too.
    const carded = this._carded(contact, msg)
    // What a reply answers goes above it, and a tap there leads to it. Where
    // the text says it, it isn't written out twice.
    const original = this.ui.messenger.original(msg)
    // One not here, or not surely, is shown as the text quotes it, and leads
    // nowhere.
    const quoted = original === null && msg.reply === undefined ? read(msg.text) : null
    const unlinked = (value: string) => {
      const inText = quoted !== null || (original !== null && msg.reply === undefined)
      const words = inText ? answer(value) : value
      const rest = without(words, (url) => carded.includes(url))
      // The pin goes with its position.
      return rest === PIN && value !== PIN ? '' : rest
    }
    // What a tap on the words opens: that one needs no button of its own.
    const opens = failed || plain ? undefined : urls.find((url) => !carded.includes(url))
    // Its card says which channel, where there's one for each link.
    const asked = this._question(msg)
    const sent = plain || urls.length > 2 ? unlinked(asked) : withoutKeys(unlinked(asked))
    // Asking to connect: a card says it, and how it stands.
    const ask = this.ui.messenger.askStands(contact, msg)
    const shownText = ask !== null ? '' : translated && !both ? unlinked(english!) : sent
    // On a message that isn't here: a quiet line, as there's none to put it on.
    const lone = mine ? null : loneReaction(msg.text)
    const quiet = report !== null ? reportLine(report) : lone !== null ? 'reacted ' + lone : null
    const body =
      quiet !== null
        ? text(quiet, { color: colors.muted, fontSize: 14, lineHeight: 20 })
        : plain
          ? text(shownText, { color: colors.text, ...words(), flexShrink: 1 })
          : this._body(shownText)
    // Every message is as wide as a message gets, rather than as wide as its
    // widest line: a box fitted to a line is rounded down to whole pixels,
    // and the line then wraps once more than measured, drawing past the box
    // into the next message. A link's lines (`lines`) leave a character spare.
    // Here it's as wide as its words, and a little (`fitted`).
    fitted(body)
    // Above the message, not in it, so a tap on the name doesn't also tap
    // the message.
    const top = view(
      {
        flexDirection: 'row',
        flexWrap: onlyNamed ? 'nowrap' : 'wrap',
        alignItems: 'center',
        gap: 8,
        justifyContent: mine ? 'flex-end' : 'flex-start'
      },
      head
    )
    // Under the same name, with nothing over it: gone, not left with no one to
    // destroy it.
    if (goesOn && msg.file === undefined) {
      top.destroy()
      this._locks.delete(msg.id)
    }
    let said = body
    if (both) {
      const under = coming
        ? text(sent, { ...words(), opacity: 0 })
        : plain
          ? text(unlinked(english!), { color: colors.soft, ...words() })
          : this._body(unlinked(english!), colors.soft)
      fitted(under)
      said = view({ flexShrink: 1, gap: 4 }, [
        view({ flexDirection: 'row' }, [body]),
        view({ flexDirection: 'row' }, [under])
      ])
    }
    if (lined && shownText !== '') {
      const parts = [view({ flexDirection: 'row' }, [body])]
      if (translated && selected) {
        const first = unlinked(mine ? msg.text : asked)
        const wrote = plain
          ? text(first, { color: colors.soft, ...words() })
          : this._body(first, colors.soft)
        fitted(wrote)
        parts.push(
          view({ height: 1, backgroundColor: colors.line }),
          view({ flexDirection: 'row' }, [wrote])
        )
      }
      // The line is in the room the words leave for it, not a column beside
      // them: words in a column are measured as if it weren't there, and run
      // that far past the side.
      const line = {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 2,
        borderRadius: 1,
        backgroundColor: coming ? colors.line : colors.edge
      }
      said = view({ flexShrink: 1, gap: 8, paddingLeft: 12 }, [view(line), ...parts])
    }
    // Nothing but links with cards: the cards are the message.
    const children = shownText === '' ? [] : [view({ flexDirection: 'row' }, [said])]
    // Over the message; or under it, where no name is there to say whose it is.
    const under = !contact.channel || mine
    if (under) this._times.set(msg.id, time)
    const above = under || goesOn ? [] : [top]
    const answers = (name: string, said: string, inside: boolean) =>
      text(
        ANSWERS + ' ' + name + ': ' + said,
        {
          color: mine && inside ? colors.soft : colors.muted,
          fontSize: 14,
          // Over the words it's answered with.
          paddingHorizontal: mine && !inside ? look.inside : 0,
          textAlign: mine && !inside ? 'right' : 'left'
        },
        1
      )
    if (original !== null) {
      // Beside the message, not in it, so a tap here isn't one on that too.
      const name = this._saidBy(contact, original)
      above.push(
        press(
          view({ paddingVertical: 6, cursor: 'pointer' }, [
            answers(name, this._saidIn(original), false)
          ]),
          () => this._leadTo(original),
          () => this._hold(msg)
        )
      )
    } else if (msg.reply !== undefined) {
      children.unshift(answers(msg.reply.name, withoutTags(msg.reply.text), true))
    } else if (quoted !== null) {
      children.unshift(
        answers(
          !mine && quoted.name === 'me' ? 'them' : bare(quoted.name),
          withoutTags(quoted.words),
          true
        )
      )
    }
    const on = this._reactions(msg)
    if (msg.repeats !== undefined) {
      children.push(
        text('+' + msg.repeats + ' more said this', {
          color: colors.muted,
          fontSize: 13,
          paddingHorizontal: 0
        })
      )
    }

    const bubble = press(
      view(
        {
          ...look.box(selected, mine),
          alignSelf: mine ? 'flex-end' : 'flex-start',
          cursor: 'pointer'
        },
        children
      ),
      // A tap on a message with a link written out opens the link; the
      // message's details and actions are a hold away. A failed one still
      // opens its choices.
      () => {
        if (opens !== undefined) this._openLink(opens, contact, msg)
        else this._toggle(msg)
      },
      () => this._hold(msg),
      // Swiped left, it's answered, and slides back.
      () => this._reply(msg)
    )
    if (msg.file !== undefined) {
      const card = this._file(contact, msg)
      card.word = stands
      this._files.set(msg, card)
      if (selected) card.style = { ...card.style, borderColor: colors.accent }
      // Its words aren't shown: its card is the message.
      bubble.destroy()
      const whole = [...above, card, ...(on.length > 0 ? [this._reactors(contact, on, mine)] : [])]
      const node = view(
        {
          gap: 6,
          alignSelf: mine ? 'flex-end' : 'flex-start',
          width: mine ? '85%' : '100%',
          paddingLeft: who === null ? 0 : faceWidth(contact) + FACE_GAP
        },
        [
          ...(who === null ? [] : [this._drawFace(contact, msg, who)]),
          ...whole,
          ...(under ? [top] : [])
        ]
      )
      this._bubbles.set(node, card)
      return node
    }
    // Links open from their own cards, beside the message rather than in
    // it, so a tap on one doesn't also open the message's details.
    const cards = plain
      ? [
          link('show link', () => {
            this._unlocked.add(msg.id)
            for (const url of urls) this.ui.previews?.again(url)
            this.render()
          })
        ]
      : [...new Set(urls.slice(0, 2))].flatMap((url) => {
          if (url === opens) return []
          const hold = () => this._hold(msg)
          const reply = () => this._reply(msg)
          const radio = parseLink(url)
          const open = () => this._openLink(url, contact, msg)
          if (radio !== null) {
            return this._card('radio · ' + radio.id, named(radio), mine, open, hold, reply)
          }
          const at = parsePosition(url)
          if (at !== null) return this._card(pinned(at), this._placed(at), mine, open, hold, reply)
          const channels = parseChannels(url)
          const settings = channels === null ? parseSettings(url) : null
          if (settings !== null) {
            const what = regionName(settings.region!) + ', ' + presetName(settings.preset!)
            return this._card('radio settings', what, mine, open, hold, reply)
          }
          if (channels === null) return this._link(url, msg.id, mine, hold, reply)
          const kind = channels.every((c) => isPrivate(c.psk))
            ? 'private radio channel'
            : 'radio channel'
          return this._card(kind, channels.map((c) => c.name).join(', '), mine, open, hold, reply)
        })
    if (ask !== null) cards.unshift(this._invitation(contact, msg, ask))
    const whole = {
      gap: contact.channel ? 2 : 6,
      alignSelf: mine ? 'flex-end' : 'flex-start',
      width: who === null ? '85%' : '100%',
      minHeight: who === null || goesOn ? 0 : cardHeight(faceWidth(contact)) + 4,
      paddingLeft: who === null ? 0 : faceWidth(contact) + FACE_GAP,
      // Clear of the scrollbar, and never up against the side.
      paddingRight: who === null ? 0 : FACE_GAP,
      marginTop: goesOn ? CLOSER : 0
    }
    if (who !== null && !goesOn) above.unshift(this._drawFace(contact, msg, who))
    const shared = this._shared(contact, msg)
    if (shared !== null) cards.push(shared)
    const choices = this.ui.messenger.choices(msg)
    if (choices !== null) cards.push(this._choices(msg, choices))
    // Not gone yet: its line has gaps in it.
    if (mine && (isWaiting(msg) || msg.state === 'sending')) cards.push(gaps())
    if (children.length > 0) {
      const most = on.length === 0 ? [] : [this._reactors(contact, on, mine)]
      const node = view(whole, [...above, bubble, ...most, ...cards, ...(under ? [top] : [])])
      this._bubbles.set(node, bubble)
      return node
    }
    const marked = {
      backgroundColor: selected ? colors.well : undefined
    }
    if (on.length > 0) cards.push(this._reactors(contact, on, mine))
    return view({ ...whole, ...marked }, [...above, ...cards, ...(under ? [top] : [])])
  }

  // A message as a reply to it shows it.
  _saidIn(msg: Message): string {
    if (msg.file?.voice !== undefined) return msg.text
    if (msg.file !== undefined) return '📎 ' + (isPhoto(msg.file.name) ? 'photo' : msg.file.name)
    return read(msg.text)?.answer ?? this._question(msg)
  }

  // A machine's question without the answers it lists: they're its buttons.
  // Theirs without what they wrote for a bridge.
  _question(msg: Message): string {
    const { choices, source } = msg
    const text = msg.state === 'received' ? withoutTags(msg.text) : msg.text
    const alone = source === undefined ? text : withoutSource(text, source)
    return choices === undefined ? alone : question(alone, choices)
  }

  // Under a machine's question, the answers it takes: a tap sends one. All
  // look alike, as nothing says which is the safe one.
  _choices(msg: Message, choices: string[]): any {
    return view(
      { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 6 },
      choices.map((choice) =>
        button(choice, () => this._choose(msg, choice), {
          ...chip(colors.accent),
          exact: true,
          fontSize: 16,
          paddingHorizontal: 20,
          paddingVertical: 13,
          maxWidth: '100%'
        })
      )
    )
  }

  // Once: the second of two quick taps answers nothing.
  _choose(msg: Message, choice: string): void {
    if (this.ui.messenger.choices(msg) === null) return
    this.ui.messenger.reply(msg, choice)
    this.render()
  }

  // The links whose cards stand in for them. Not one with nothing to show, nor
  // in a failed message, where a tap on the words is how to send it again.
  _carded(contact: Contact, msg: Message): string[] {
    if (msg.state === 'failed' || this._plain(contact, msg)) return []
    const { previews } = this.ui
    return links(msg.text)
      .slice(0, 2)
      .filter((url) => {
        if (opensHere(url) || media(url) !== null) return true
        return previews !== null && (previews.get(url) !== null || !previews.tried(url))
      })
  }

  // Where a position is, for its card.
  _placed(position: Position): string {
    const away = awayOf(this.ui, position)
    return placeOf(this.ui, position) + (away === '' ? '' : ' · ' + away)
  }

  // Under an iPhone's line about a position sent beside it, by radio alone:
  // where that radio says it is, or that ours hasn't heard.
  _shared(contact: Contact, msg: Message): any {
    const said = this._sharedSays(contact, msg)
    if (said === null) return null
    if (said.id === null) {
      return text(style.say(said.words), {
        color: colors.muted,
        fontSize: 14,
        paddingHorizontal: 18
      })
    }
    const { id } = said
    const open = () => this.ui.showRadio(id)
    return this._card(pinned(said.spot), said.words, false, open, () => this._hold(msg))
  }

  _sharedSays(
    contact: Contact,
    msg: Message
  ): { id: string; spot: Spot; words: string } | { id: null; words: string } | null {
    if (msg.state !== 'received' || !saysShared(msg.text)) return null
    const id = this.ui.radioFrom(contact, msg)
    const spot = id === null ? undefined : this.ui.where.spots.get(id)
    if (spot === undefined) return { id: null, words: "your radio hasn't heard the position" }
    // Not the one it's about, which didn't get here or has been moved on
    // from. A linked device knows only the hour.
    const off = BESIDE + (this.ui.messenger.mirrored ? 3_600_000 : 0)
    const old = Math.abs(msg.time - spot.at) > off
    const when =
      spot.at === 0
        ? 'earlier position'
        : 'from ' + dayLabel(spot.at, this.ui.messenger.now()) + ' ' + clock(spot.at)
    return { id: id!, spot, words: this._placed(spot) + (old ? ' · ' + when : '') }
  }

  // A file's line: what can be done with it is on it, not a tap away.
  _file(contact: Contact, msg: Message): any {
    const { attachments, messenger } = this.ui
    const record = attachments?.of(msg) ?? null
    const photo = attachments?.photo(msg) ?? null
    const doing = {
      get: () => attachments!.get(record!),
      stop: () => attachments!.files.stop(record!),
      connect: () => attachments!.allow(contact, record),
      retry: () => attachments!.retry(record!),
      open: () => this.ui.openFile(record!),
      look: () => this.ui.showPhoto(msg, photo!),
      more: () => this._toggle(msg),
      reply: () => this._reply(msg)
    }
    const now = this._fileNow(contact, record)
    const note = (moves: any) =>
      voiceNote(msg, this._sounds(msg), () => this.ui.voices!.toggle(msg), {
        hold: doing.more,
        reply: doing.reply,
        moves
      })
    const drawn = this._isNote(msg) ? note : null
    return attachment(msg, record, now, messenger.mirrored, doing, photo, drawn)
  }

  // Whether it's a voice note, and this device plays them.
  _isNote(msg: Message): boolean {
    return msg.file?.voice !== undefined && this.ui.voices !== null
  }

  // Files on their way: how far they got, written over what's drawn.
  _progress(contact: Contact): void {
    for (const [msg, node] of this._files) {
      const record = this.ui.attachments?.of(msg) ?? null
      if (msg.contact !== contact.id) this._files.delete(msg)
      else if (record !== null) progress(node, record, this._fileNow(contact, record))
      if (node.voice) node.voice.paint(this._sounds(msg))
    }
  }

  _fileNow(contact: Contact, record: FileRecord | null): Now {
    const { attachments, direct, messenger } = this.ui
    const connects = record?.near !== true && attachments?.connects(contact, record) === true
    const by = record === null ? null : (attachments?.files.relayed(record) ?? null)
    const near = this.ui.closeBy().includes(contact)
    return {
      name: this.ui.called(contact).name,
      moving: record !== null && attachments!.files.runs(record),
      saving: record !== null && attachments!.files.saves(record),
      connects,
      asked: !near && standing(contact) === 'asked',
      reach: near ? 'linked' : (direct?.reach(contact.id) ?? null),
      relay: by === null || near ? null : messenger.nostr?.up(by) === true ? 'up' : 'down',
      offline: !near && this._toThem(contact).offline()
    }
  }

  // Who sent a channel message, as a contact, made one if need be: by nick
  // on IRC, by node on LoRa. Their info opens over the channel.
  _sender(msg: Message): void {
    const { messenger } = this.ui
    if (
      msg.via === 'geo' ||
      msg.via === 'bitchat' ||
      (msg.place && messenger.contacts.byNick(msg.from!) === null)
    ) {
      return this.ui.showInfo(messenger.placePerson(msg))
    }
    const contact =
      msg.via === 'irc'
        ? (messenger.contacts.byNick(msg.from!) ?? messenger.addContact({ nicks: [msg.from!] }))
        : (messenger.contacts.byNode(msg.address!) ??
          messenger.addContact({ name: msg.from!, nodes: [msg.address!] }))
    this.ui.showInfo(contact)
  }

  // What the line above a reply says, and leads to.
  _answered(contact: Contact, msg: Message): string {
    const original = this.ui.messenger.original(msg)
    return original === null ? '' : original.id + this._saidBy(contact, original)
  }

  // Who said what a reply answers: as we know them, whatever the reply says.
  _saidBy(contact: Contact, msg: Message): string {
    if (msg.state !== 'received') return 'you'
    return contact.channel
      ? this._named(contact, msg)
      : (msg.source ?? this.ui.called(contact).name)
  }

  // Who a received line shows as from.
  _named(contact: Contact, msg: Message): string {
    const sender = this.ui.messenger.sender(msg)
    // Someone known only from a place goes by the name they use now, unless
    // you saved or named them.
    if (sender !== null && !isPassing(sender)) return displayName(sender)
    // In a room with a bridged place, a Bitchat user's IRC copy without the
    // bridge's mark, so they go by one name.
    const bridged = contact.places.length > 0 && msg.via === 'irc'
    return bridged ? msg.from!.replace(/\|ns$/i, '') : msg.from!
  }

  // A message's text, its links and mentions marked. A link goes on lines
  // of its own, broken by us to fit (see `lines`).
  _body(value: string, color = colors.text): any {
    const look = { color, ...words(), flexShrink: 1 }
    const split = parts(value)
    const named = split.flatMap((part) => (part.url === null ? this._read(part.text) : []))
    const plain = (m: Mention) => m.name === null && m.node === null
    if (split.every((part) => part.url === null) && named.every(plain)) return text(value, look)
    const body = text('', look)
    split.forEach((part, i) => {
      if (part.url !== null) {
        const fragment = new TextFragment(lines(part.text, this._linkWidth()).join('\n'))
        fragment.style = { color: colors.accent, textDecorationLine: 'underline' }
        body.appendChild(fragment)
        return
      }
      let around = part.text
      if (i > 0) around = '\n' + around.replace(/^ +/, '')
      if (i < split.length - 1) around = around.replace(/ +$/, '') + '\n'
      if (around.trim() === '') return
      for (const m of this._read(around)) body.appendChild(this._mention(m))
    })
    return body
  }

  // How many characters of a message's text fit on a line, from
  // the list's width: the most a message takes (85%), less its padding, bar
  // and gap, with one to spare.
  _linkWidth(): number {
    const room = this._width - 32
    const width = Math.min(room * 0.85, room - 40 - 2 * FACE_GAP) - 2 * style.message.inside
    return Math.max(12, Math.floor(width / style.message.letter) - 1)
  }

  // How many a message mentions, which who's known to be here can change.
  _mentioned(msg: Message): string {
    if (!msg.text.includes('@')) return ''
    return String(this._read(msg.text).filter((m) => m.name !== null).length)
  }

  _read(value: string): Mention[] {
    const contact = this.ui.selected
    const knows = (name: string) => contact !== null && this._around(contact).knows(name)
    return readMentions(value, knows)
  }

  _around(contact: Contact): { people: Somebody[]; knows: Knows } {
    const { messenger, presence } = this.ui
    const last = messenger.thread(contact).at(-1) ?? null
    if (this._here === null || this._here.contact !== contact || this._here.last !== last) {
      const people = mentionable(messenger, presence, contact)
      this._here = { contact, last, people, knows: namesIn(messenger, presence, contact, people) }
    }
    return this._here
  }

  // Who's around may have changed.
  moved(): void {
    this._here = null
  }

  // Those a name in the box can mean: picked, or in the open conversation.
  _people(): Somebody[] {
    const contact = this.ui.selected
    if (contact === null) return []
    const { people } = this._around(contact)
    const picked = (this._picked.get(contact.id) ?? []).map((one) => {
      const { node, nick } = one.who
      // As they are now, if they're still here, by the name picked.
      const now = people.find(
        ({ who }) => (node && who.node === node) || (nick && who.nick === nick)
      )
      return now === undefined ? one : { ...now, label: one.label }
    })
    return [...picked, ...people]
  }

  // Text as it goes out now, its mentions as the path has them.
  _filled(value: string): string {
    const contact = this.ui.selected
    return contact === null ? value : fill(value, () => this._people(), this._next(contact))
  }

  // `@Root 👾`, or a node's name for its ID; in another colour if it's us.
  _mention(m: Mention): any {
    if (m.name === null && m.node === null) return new TextFragment(m.text)
    const { messenger, presence, radioInfo } = this.ui
    const ours = [...ourNames(messenger, presence), radioInfo.longName, radioInfo.shortName]
    const us =
      m.node !== null
        ? m.node === presence.self.node
        : ours.some((n) => n !== null && unmarked(n) === unmarked(m.name!)) &&
          // Another in the place with our name, and their own tag.
          !this._people().some(({ who }) => who.nick === m.name)
    const name = shownAs(m, messenger.contacts, (node) => presence.nodeName(node))
    const fragment = new TextFragment('@' + name)
    fragment.style = { color: us ? colors.irc : colors.lora, fontWeight: '600' }
    return fragment
  }

  // A link's card: its preview once fetched, else just where it goes. A
  // sound or a video plays in place instead.
  // `mine`: on the right, under one of ours.
  _link(url: string, id: number, mine: boolean, hold: () => void, reply: () => void): any {
    const kind = media(url)
    if (kind !== null) return this._media(url, kind, id, mine, hold, reply)
    const previews = this.ui.previews
    const preview = previews?.get(url) ?? null
    const open = () => this.ui.actions.openUrl(url)
    const side = mine ? 'flex-end' : 'flex-start'
    // Tried, with nothing to show (or no previews at all): just where it goes.
    if (preview === null && (previews === null || previews.tried(url))) {
      return button(
        '↗ ' + site(url),
        open,
        { ...chip(colors.accent), fontSize: 13, alignSelf: side, exact: true },
        hold
      )
    }
    const card = {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: style.corner.panel,
      backgroundColor: colors.tint,
      cursor: 'pointer',
      overflow: 'hidden'
    }

    // The card is all there is to say where it goes, so it's the address's own
    // site, never the name a page gives itself; the whole of it until it's in.
    const path = url.replace(/^https?:\/\/[^/\\?#]*/i, '')
    const where = site(url) + (preview === null && !holdsKey(url) ? path : '')

    // While it's fetched, a card the size it will be, so the conversation
    // doesn't jump when it arrives: a picture's box for a link to a picture,
    // a page's row otherwise.
    const picturing =
      preview === null ? /\.(png|jpe?g|gif|webp)([?#].*)?$/i.test(url) : preview.title === null

    // A link to a picture: the picture, whole, in a box of its own.
    if (picturing) {
      const inside =
        preview === null
          ? placeholder({ width: 232, height: 174, borderRadius: style.corner.panel - 4 })
          : image(preview.image!, preview.turn, 232, 174, 'contain')
      const from = text(where, { color: colors.muted, fontSize: 13, width: 232 }, 1)
      return press(
        view({ ...card, padding: 4, gap: 4, alignSelf: side }, [inside, from]),
        open,
        hold,
        reply
      )
    }

    // A page: a small square of its picture beside where it's from, its
    // title and the start of its description, always the same height.
    const about = view({ flex: 1, gap: 3 }, [
      text(where, { color: colors.muted, fontSize: 13 }, 1),
      preview === null
        ? view({ gap: 7, paddingTop: 4 }, [
            placeholder({ width: '90%', height: 10, borderRadius: 5 }),
            placeholder({ width: '60%', height: 10, borderRadius: 5 })
          ])
        : text(preview.title!, { color: colors.text, fontSize: 15, fontWeight: '600' }, 2)
    ])
    // Only where the title leaves it a line.
    if (preview?.description && preview.title!.length < 26) {
      about.appendChild(text(preview.description, { color: colors.soft, fontSize: 14 }, 1))
    }
    const row = view(
      {
        flexDirection: 'row',
        gap: 10,
        padding: 8,
        width: '100%',
        maxWidth: 300,
        height: CARD,
        alignSelf: side,
        ...card
      },
      [about]
    )
    if (preview === null) {
      const square = { width: 56, height: 56, borderRadius: style.corner.panel / 2 }
      row.insertBefore(placeholder(square), about)
    } else if (preview.image) {
      row.insertBefore(image(preview.image, preview.turn, 56, 56, 'cover'), about)
    }
    return press(row, open, hold, reply)
  }

  // In the browser, or for a radio's here, with who sent it.
  _openLink(url: string, contact: Contact, msg: Message): void {
    const theirs = msg.state === 'received'
    const from = contact.channel ? this.ui.messenger.sender(msg) : contact
    const position = parsePosition(url)
    if (position !== null) {
      return this.ui.showPosition(position, theirs ? this._named(contact, msg) : 'you')
    }
    const proven = theirs && from !== null && signed(from, msg)
    this.ui.openLink(url, theirs ? from : null, proven)
  }

  // A line asking to connect on ekho (lib/connect.ts), ours or theirs: who
  // asked and how it stands. The line itself, with its key and code, is in the
  // details.
  _invitation(contact: Contact, msg: Message, ask: AskStands): any {
    const { messenger } = this.ui
    const mine = msg.state !== 'received'
    const { name } = this.ui.called(contact)
    // Yours to answer, with this very line.
    const yours = this._answerable(contact, msg)
    const how = {
      yes: 'connected. you can chat privately over the internet now',
      waiting: mine
        ? msg.state === 'failed'
          ? 'it may not have arrived'
          : 'once they say yes, ' + whyConnect(contact)
        : this.ui.setup.nostr
          ? yours
            ? whatConnects(messenger, msg)
            : 'waiting for you to say yes'
          : null,
      open: null
    }[ask]
    const words = view({ gap: 3, cursor: 'pointer' }, [
      text(
        style.say(
          mine ? 'you asked ' + name + ' to connect on ekho' : name + ' asked to connect on ekho',
          [name]
        ),
        {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600'
        }
      ),
      ...(how === null
        ? []
        : [
            text(style.say(how, [name, ...askNames(messenger, msg)]), {
              color: ask === 'yes' ? colors.accent : colors.muted,
              fontSize: 13,
              lineHeight: 19
            })
          ])
    ])
    return view(
      {
        gap: 8,
        padding: 8,
        width: '100%',
        maxWidth: 300,
        alignSelf: mine ? 'flex-end' : 'flex-start',
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: style.corner.panel,
        backgroundColor: colors.tint
      },
      // Beside the words, so a tap on it doesn't open the details too.
      [
        press(
          words,
          () => this._toggle(msg),
          () => this._hold(msg)
        ),
        ...(ask === 'waiting' && !mine && !this.ui.setup.nostr ? [nostrFix(this.ui)] : []),
        ...(yours ? [button('connect', () => messenger.connect(contact, msg), primary())] : [])
      ]
    )
  }

  // Whether a line asking to connect is the one a yes would answer.
  _answerable(contact: Contact, msg: Message): boolean {
    return this.ui.setup.nostr && this.ui.messenger.asking(contact) === msg
  }

  // A radio or its channel from a Meshtastic link, or a position: nothing to
  // fetch, as the link itself says what it is.
  _card(
    what: string,
    name: string,
    mine: boolean,
    open: () => void,
    hold: () => void,
    reply?: () => void
  ): any {
    const card = view(
      {
        gap: 3,
        padding: 8,
        width: '100%',
        maxWidth: 300,
        alignSelf: mine ? 'flex-end' : 'flex-start',
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: style.corner.panel,
        backgroundColor: colors.tint,
        cursor: 'pointer'
      },
      [
        text(style.say(what), { color: colors.lora, fontSize: 13 }, 1),
        text(name, { color: colors.text, fontSize: 15, fontWeight: '600' }, 1)
      ]
    )
    return press(card, open, hold, reply)
  }

  // A sound or a video: a card to tap, then the player in its place, in a
  // web view, as each platform plays any format its browser does.
  _media(
    url: string,
    kind: Media,
    id: number,
    mine: boolean,
    hold: () => void,
    reply: () => void
  ): any {
    const name = fileName(url)
    const card = (children: any[]) =>
      view(
        {
          gap: 6,
          padding: 8,
          width: '100%',
          maxWidth: 300,
          alignSelf: mine ? 'flex-end' : 'flex-start',
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: style.corner.panel,
          backgroundColor: colors.tint
        },
        children
      )
    const about = text(
      style.say((kind === 'audio' ? 'sound' : 'video') + ' · ' + site(url) + ' · ' + name, [
        site(url),
        name
      ]),
      {
        color: colors.muted,
        fontSize: 13
      },
      1
    )

    // A player is one message's: the same link in another is a tap away.
    const playing = this._playing.get(url)
    if (playing?.id !== id) {
      return press(
        card([
          text(style.say('▶ play ' + (kind === 'audio' ? 'sound' : 'video')), {
            color: colors.accent,
            fontSize: 15,
            fontWeight: '600'
          }),
          about
        ]),
        () => this._play(url, kind, id),
        hold,
        reply
      )
    }
    detach(playing.player)
    return card([
      playing.player,
      view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
        // The player keeps its own touches, so what's under it stands for the
        // message.
        press(view({ flex: 1, paddingVertical: 8, cursor: 'pointer' }, [about]), hold, hold),
        ...(this._waiting.has(url)
          ? []
          : [button('■ stop', () => this._stop(url), { ...chip(colors.muted), fontSize: 13 })]),
        button('↗', () => this.ui.actions.openUrl(url), { ...chip(colors.accent), fontSize: 13 })
      ])
    ])
  }

  _play(url: string, kind: Media, id: number): void {
    this._silence(url)
    this._player(url, kind, id, page(url, kind))
    this._shown = ''
    this.ui.schedule()
  }

  _player(url: string, kind: Media, id: number, html: string): void {
    const player = new WebView()
    player.style = { width: '100%', height: kind === 'audio' ? 56 : 158, borderRadius: 4 }
    player.html = html
    this._playing.set(url, { player, id, made: ++this._made })
  }

  // The latest videos whose links open as they stand show their first frame,
  // paused, with no tap before the player's own, and new ones as they come:
  // only a few, as each is a web view, and none makes way for another, as it
  // may be playing. Over https alone, as with previews. The rest are a tap
  // away.
  _showVideos(contact: Contact, recent: Message[]): void {
    const open = recent.filter((msg) => !this._plain(contact, msg))
    // Gone from the list, or words again: their players would go with them.
    const ids = new Set(open.map((msg) => msg.id))
    for (const [url, { id }] of [...this._playing]) if (!ids.has(id)) this._silence(url)

    // On Android a web view made as a chat opens can turn the whole window
    // black for a moment: there a video waits for a tap.
    if (this.ui.previews === null || Bare.platform === 'android') return
    const videos = open
      .filter((msg) => msg.state !== 'failed')
      .flatMap((msg) =>
        links(msg.text)
          .slice(0, 2)
          .map((url) => ({ url, id: msg.id }))
      )
      .filter(({ url }) => media(url) === 'video' && /^https:/i.test(url))
    for (const { url, id } of videos.slice(-VIDEOS)) {
      if (this._playing.has(url) || this._waiting.size === LIVE) continue
      this._player(url, 'video', id, still(url))
      this._waiting.add(url)
    }
  }

  _stop(url: string): void {
    this._silence(url)
    this._shown = ''
    this.ui.schedule()
  }

  // Its player emptied, so nothing goes on sounding once it's off screen.
  _silence(url: string): void {
    const playing = this._playing.get(url)
    if (playing !== undefined && !playing.player.destroyed) playing.player.html = ''
    this._playing.delete(url)
    this._waiting.delete(url)
  }

  // Both languages from now on, or not: drawn again.
  showOriginals(): void {
    this.invalidate(null)
  }

  // A preview came in: show it. Its card is taller than the link it
  // replaces, so if it's on one of the last messages, the list goes to the
  // end again rather than leaving the newest under the box.
  // Null: a translation came in, which changes no card.
  invalidate(url: string | null): void {
    if (url === null && this._rest !== null) {
      this._late = true
      return
    }
    this._shown = ''
    const contact = this.ui.selected
    if (contact === null || url === null) return
    const recent = this.ui.messenger.thread(contact).slice(-3)
    if (recent.some((m) => links(m.text).includes(url))) this._settling = Date.now() + 400
  }

  // A photo can be shown, by its file's id: taller than the line it was, as
  // with previews.
  pictured(id: string): void {
    const contact = this.ui.selected
    if (contact === null) return
    const recent = this.ui.messenger.thread(contact).slice(-3)
    if (this._stick && recent.some((m) => m.file?.id === id)) this._settling = Date.now() + 400
  }

  // Whether a line's links show as words, until opened up: anyone's, with
  // loading them turned off, and one whose preview the user cleared. A radio's
  // link opens no page, so there's nothing to hold back.
  _plain(contact: Contact, msg: Message): boolean {
    const urls = links(msg.text).filter((url) => !opensHere(url))
    if (this._unlocked.has(msg.id) || urls.length === 0) return false
    const loads = this.ui.loadLinks && this.ui.messenger.opensLinks(contact, msg)
    return !loads || urls.some((url) => this.ui.previews?.cleared.has(url))
  }

  _toThem(contact: Contact): Reach {
    const { messenger } = this.ui
    // On a linked device it's the phone that sends.
    const offline = () => messenger.relay === null && !this.ui.onNetwork()
    return { offline, reached: this.ui.reached(contact) }
  }

  // What the card of a line asking to connect says, '' for any other line.
  _stands(contact: Contact, msg: Message): string {
    const ask = this.ui.messenger.askStands(contact, msg)
    if (ask === null) return ''
    const yours = this._answerable(contact, msg) ? whatConnects(this.ui.messenger, msg) : ''
    return [ask, displayName(contact), this.ui.setup.nostr, yours].join()
  }

  // Whether its translation is on its way.
  _coming(msg: Message): boolean {
    return msg.state === 'received' && this.ui.translator?.pending(this._question(msg)) === true
  }

  // Which player a message holds for a link, if any.
  _playerKey(url: string, id: number): string {
    const playing = this._playing.get(url)
    return playing?.id === id ? 'v' + playing.made : ''
  }

  // Everything a message's view shows, so an unchanged one is reused.
  _key(contact: Contact, msg: Message): string {
    // A stranger's links, as words, ask for no preview.
    const cards = this._plain(contact, msg)
      ? ['plain']
      : links(msg.text)
          .slice(0, 2)
          .map(
            (url) =>
              (opensHere(url)
                ? 'r'
                : this.ui.previews?.get(url)
                  ? 'p'
                  : this.ui.previews?.tried(url)
                    ? 'x'
                    : '-') + this._playerKey(url, msg.id)
          )
    const english =
      msg.state === 'received' ? this.ui.translator?.translation(this._question(msg)) : null
    return [
      contact.id,
      msg.id,
      msg.text.length,
      this._fileState(msg) ?? msg.state,
      msg.reason,
      this._todo(contact, msg),
      msg.file === undefined ? '' : this._fileKey(contact, msg),
      msg.also,
      msg.link,
      msg.repeats,
      msg.reply?.packet,
      this.ui.messenger.choices(msg)?.join('\n'),
      this._answered(contact, msg),
      reacted(this._reactions(msg)),
      msg.automated?.kind,
      this.ui.messenger.standing(contact, msg),
      // Who it's from, which joining two people changes.
      ...(msg.state === 'received'
        ? [this._named(contact, msg), this.ui.messenger.trust(msg), this.ui.messenger.canOpen(msg)]
        : []),
      // And what's said beside their name, which saving someone can change.
      contact.channel && msg.state === 'received' ? this._says(contact, msg) : '',
      this._lineFace(contact, msg),
      msg.wrote,
      this._open !== null && this._open.id === msg.id ? 'open' : '',
      this.ui.originals ? 'both' : '',
      english ?? (this._coming(msg) ? '…' : ''),
      cards.join(','),
      this._mentioned(msg),
      this._stands(contact, msg),
      msg.state === 'sending' ? waitsFor(msg, this._toThem(contact)) : '',
      this._positionKey(contact, msg),
      this.ui.networkIcons,
      this.ui.nameColors,
      msg.state === 'received' ? '' : [msg.read, this.ui.ticks].join(),
      Math.round(this._width)
    ].join('\u0000')
  }

  // What a line says of positions, which changes as radios move; empty when
  // there's none in it.
  _positionKey(contact: Contact, msg: Message): string {
    const shared = this._sharedSays(contact, msg)
    if (shared !== null) return shared.words
    return links(msg.text)
      .map(parsePosition)
      .filter((p) => p !== null)
      .map((p) => this._placed(p))
      .join()
  }

  // Ticks in place of the word for how far one of ours got, for who chose them.
  // What waits, went wrong or takes doing something about is always in words.
  _ticks(word: string): any {
    if (!this.ui.ticks) return null
    if (word === 'sent' || word === 'relayed') return ticks(false, colors.muted)
    if (word === 'delivered') return ticks(true, colors.muted)
    return word === 'read' ? ticks(true, colors.on) : null
  }

  // The same for a file, written over as it goes (`progress`).
  _fileStands(contact: Contact, msg: Message, record: FileRecord | null): any {
    const node = view({ flexDirection: 'row' })
    let shown: string | null = null
    node.say = (now: string, color: string) => {
      // One that didn't arrive says so, seen or not.
      const got = now === 'sent' || now === 'delivered'
      if (msg.read === true && got) [now, color] = ['read', colors.accent]
      if (now === shown) return
      shown = now
      clear(node)
      node.appendChild(this._ticks(now) ?? text(style.say(now), { color, fontSize: 13 }))
    }
    const now = this._fileNow(contact, record)
    node.say(word(record, msg.state, now), wordColor(record, msg.state))
    return node
  }

  // A file's own state, while it's known, is written over what's drawn: that its
  // message is delivered then too draws nothing anew.
  _fileState(msg: Message): string | null {
    if (msg.file === undefined || msg.state === 'received') return null
    return (this.ui.attachments?.of(msg) ?? null) === null ? null : 'file'
  }

  _fileKey(contact: Contact, msg: Message): string {
    const record = this.ui.attachments?.of(msg) ?? null
    const photo = this.ui.attachments?.photo(msg) ?? null
    return attachmentKey(record, this._fileNow(contact, record), photo, this._isNote(msg))
  }

  // Hold a message for what to do with it: reply, react, copy, retry.
  _hold(msg: Message): void {
    this._open = msg
    Keyboard.dismiss()
    this._emoji.value = ''
    this._renderDetail(this.ui.selected!)
    this._shown = ''
    this.render()
  }

  // Answer a message: the box says which, and the reply quotes it.
  _reply(msg: Message | null): void {
    this._replyTo = msg
    this._open = null
    this._shown = ''
    this.render()
    if (msg !== null) this._input.focus()
  }

  _renderReplying(): void {
    const msg = this._replyTo
    const contact = this.ui.selected!
    const key = msg === null ? '' : [msg.id, this._saidBy(contact, msg), this._saidIn(msg)].join()
    if (key === this._replyingTo) return
    this._replyingTo = key
    clear(this._replying)
    if (msg === null) {
      this._replying.style = { display: 'none' }
      return
    }
    // As it is over a message once sent, larger: whose it is, and what it says.
    this._replying.style = {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 6,
      paddingLeft: 12,
      borderRadius: style.corner.panel,
      backgroundColor: colors.tint,
      overflow: 'hidden'
    }
    const who = style.say('replying to ' + this._saidBy(contact, msg), [this._saidBy(contact, msg)])
    const bar = { alignSelf: 'stretch', marginVertical: 8, width: 3, borderRadius: 2 }
    for (const node of [
      view({ ...bar, backgroundColor: colors.accent }),
      view({ flex: 1, gap: 2, paddingVertical: 8 }, [
        text(who, { color: colors.accent, fontSize: 15, fontWeight: '600' }, 1),
        text(this._saidIn(msg), { color: colors.soft, fontSize: 15 }, 1)
      ]),
      icon('clear', () => this._reply(null), colors.soft, 44)
    ]) {
      this._replying.appendChild(node)
    }
  }

  // What was shared from another app, into this conversation's message box,
  // after whatever is typed there already.
  add(contact: Contact, words: string, files: Picked[]): void {
    const drafts = this.drafts()
    const draft = drafts.get(contact.id)
    // Another app's words are never a command: `//` is a plain slash.
    const plain = words.startsWith('/') ? '/' + words : words
    const typed = draft?.text.trim() ?? ''
    // A yes to what was typed isn't one to this: asked again.
    const meant = draft?.meant ?? null
    drafts.set(contact.id, {
      text: typed === '' ? plain : (typed + ' ' + words).trim(),
      meant: meant === 'asked' ? 'private' : meant,
      answers: draft?.answers ?? null,
      files: [...(draft?.files ?? []), ...files]
    })
    this._writing = null
  }

  // Files waiting for SEND, how they go, and a way to leave them out.
  _renderAdded(contact: Contact): void {
    const files = this._adding
    const most = biggest(files)
    const connects = this.ui.attachments?.connects(contact, null, most) === true
    const by = files.length > 0 && this.ui.attachments!.byRelay(contact, most)
    // Some go by it, and the biggest can't.
    const parts = files.length > 1 && !by && this.ui.attachments!.byRelay(contact, least(files))
    const key =
      files.length === 0
        ? ''
        : [filesLine(files), this.ui.called(contact).name, connects, by, parts].join('\u0000')
    if (key === this._addedKey) return
    this._addedKey = key
    clear(this._added)
    this._added.style = files.length === 0 ? { display: 'none' } : { gap: 2, paddingTop: 8 }
    if (files.length === 0) return
    const how =
      this.ui.attachments?.goesNear(contact) === true
        ? 'over bluetooth, with bitchat.'
        : by
          ? 'goes through your relay, encrypted. it waits there until they download it.'
          : (parts ? 'up to 25 MB goes through your relay, encrypted. bigger ' : '') +
            'goes straight to ' +
            this.ui.called(contact).name +
            "'s phone once they accept." +
            (connects ? " you'll see each other's internet address." : '')
    const remove = link('remove', () => {
      drop(this._adding)
      this._adding = []
      this.render()
    })
    this._added.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
        text('📎 ' + filesLine(files), { color: colors.text, fontSize: 14, flex: 1 }, 1),
        remove
      ])
    )
    this._added.appendChild(
      text(
        style.say(how, [this.ui.called(contact).name]),
        { color: colors.muted, fontSize: 13, lineHeight: 19 },
        3
      )
    )
  }

  // What's in the brackets: `lora · 2 hops`, `lora · direct`, `irc`.
  _path(msg: Message): string {
    if (msg.also !== undefined) {
      // One order, whichever copy came first.
      return [msg.via, msg.also]
        .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
        .map((via) => pathName(via, msg.link))
        .join(' + ')
    }
    if (msg.via !== 'lora') return pathName(msg.via, msg.link)
    if (msg.address !== null && msg.address.startsWith('channel')) return 'lora · channel'
    if (msg.hops) return 'lora · ' + msg.hops + (msg.hops === 1 ? ' hop' : ' hops')
    return 'lora · direct'
  }

  // ekho's lock and `private` or `not private`: what a path's name means,
  // said rather than the name. Who can read it, how it goes, and why when
  // that isn't plain, only on tapping it.
  _renderRoute(contact: Contact): void {
    const via = this._next(contact)
    const { messenger } = this.ui
    let why = ''
    if (via !== this._via(contact)) why = '/msg always uses irc.'
    // A channel's reason is its own; the rest are about a person's radio.
    else if (contact.channel) {
      const room = roomOf(messenger, contact)
      // Off the radio, always said; otherwise only when it goes against the route.
      if (room.tag !== null || via !== messenger.route()) why = room.why
      else if (via === 'irc' && room.paths.some(({ network }) => network === 'lora')) {
        // A linked device has no radio of its own to say it of.
        if (messenger.radio !== null) why = 'no radios heard lately, so it goes over irc.'
        else if (messenger.relay === null) why = "your radio isn't connected, so it goes over irc."
      }
      if (contact.places.length > 0 && via !== 'geo') {
        why = 'the gateway passes it on to ' + bridgedPlaces(messenger, contact) + '.'
      }
    } else if (!SEALED.includes(via)) {
      const sealed = contact.nostr.length > 0 || contact.conversations.length > 0
      if (sealed && via === 'lora') why = 'their radio was heard, so it goes by radio.'
      else if (sealed) why = "nothing private reaches them now, so it doesn't wait."
      else if (via !== 'lora' || messenger.radioLock(contact) !== 'locked') {
        if (via === 'irc' && contact.nodes.length > 0) why = "their radio hasn't been heard."
      }
    }
    const across = via === 'log' && messenger.across.has(contact.id)
    const lock = privacy(messenger, contact, via)
    this._drawn = { id: contact.id, locked: lock.locked }
    // Nothing by a room's name: anyone can be in it, unless only its people are.
    const open = contact.channel && !lock.locked
    // Nor before our radio has said whether it can lock it.
    const unknown = lock.word === UNKNOWN
    const shows = contact.fleet === null && !open && !unknown
    this._reads.show(shows ? lock.locked : null, colors.text)
    this._tell(contact, lock, [lock.more, why], across ? DIRECTLY : goes(via))
    restyle(this._told, {
      ...style.told().box,
      display: this._explained === contact.id ? 'flex' : 'none'
    })
  }

  // Whether they're here, or how busy a place is.
  _how(contact: Contact): string {
    const { messenger } = this.ui
    if (isPlace(contact)) {
      const busy = messenger.busy(contact.id.slice(contact.id.indexOf(':') + 1))
      return busy === null ? '' : busyLine(busy, messenger.now())
    }
    if (contact.channel || contact.machine !== null || contact.fleet !== null) return ''
    return this.ui.reachLine(contact)
  }

  // How it goes and whether they're here, then who can read it and why. Plain
  // facts, whatever the path: no warning, and nothing that asks for another.
  _tell(contact: Contact, lock: Privacy, why: string[], path: string): void {
    const names = [this.ui.called(contact).name, displayName(contact)]
    const words = [lock.who, ...why]
      .filter((line) => line !== '')
      .map((line) => style.say(line, names))
      .join(' ')
    // Relays can't tell who's there: offline only says no other way sees them,
    // and beside this one it would read as if it were down.
    const here = this._how(contact)
    const how = path === goes('nostr') && here === 'offline' ? '' : here
    const as = [contact.id, words, how, path].join('\n')
    if (as === this._toldAs) return
    this._toldAs = as
    clear(this._told)
    const look = style.told()
    const close = press(view(look.close, [glyph('clear', colors.muted)]), () =>
      this._explainRoute()
    )
    const top = [
      text(style.say(path), look.path),
      ...(how === '' ? [] : [text(style.say(how), look.how)])
    ]
    this._told.appendChild(
      view({ flex: 1, gap: 2 }, [
        view({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 }, top),
        text(words, look.words)
      ])
    )
    this._told.appendChild(close)
  }

  // What's typed is its conversation's: another one has its own, so nothing
  // written to one person can go to the next.
  _takeDraft(contact: Contact): void {
    if (this._writing === contact.id) return
    const draft = this.drafts().get(contact.id)
    this._writing = contact.id
    this._input.value = draft?.text ?? ''
    this._meant = draft?.meant ?? null
    this._replyTo = draft?.answers ?? null
    this._adding = draft?.files ?? []
    this.say(null)
  }

  // Everything typed and not sent, for the screen that takes this one's
  // place.
  drafts(): Drafts {
    if (this._writing === null) return this._drafts
    const draft = {
      text: this._input.value,
      meant: this._meant,
      answers: this._replyTo,
      files: this._adding
    }
    const empty = draft.text === '' && draft.answers === null && draft.files.length === 0
    if (empty) this._drafts.delete(this._writing)
    else this._drafts.set(this._writing, draft)
    return this._drafts
  }

  // What was typed to someone deleted, gone with them.
  forget(id: string): void {
    const drafts = this.drafts()
    drop(drafts.get(id)?.files ?? [])
    drafts.delete(id)
    if (this._writing !== id) return
    this._writing = null
    this._input.value = ''
    this._replyTo = null
    this._adding = []
    this._mean(null)
  }

  restore(drafts: Drafts): void {
    this._drafts = drafts
  }

  // Two people joined into one: what was typed to the one that's gone is
  // the other's, unless they have their own. Files waiting are all theirs.
  joined(from: string, to: string): void {
    const drafts = this.drafts()
    const draft = drafts.get(from)
    drafts.delete(from)
    if (this._writing === from || this._writing === to) this._writing = null
    if (draft === undefined) return
    const kept = drafts.get(to)
    if (kept === undefined) return void drafts.set(to, draft)
    const words = kept.text === '' ? { ...draft, answers: kept.answers ?? draft.answers } : kept
    drafts.set(to, { ...words, files: [...kept.files, ...draft.files] })
  }

  // Whether what's typed was typed as private: SEND asks once more if it no
  // longer is. As the screen last said it, too: that's what they saw, and
  // the way can change before it's drawn again.
  _follow(): void {
    const contact = this.ui.selected
    if (contact === null) return
    if (this._input.value === '') {
      this._picked.delete(contact.id)
      return this._mean(null)
    }
    const seen = this._drawn?.id === contact.id && this._drawn.locked
    if (seen || this._locked(contact)) this._mean('private')
  }

  _mean(meant: Meant): void {
    if (this._meant === 'asked') this.say(null)
    this._meant = meant
  }

  _locked(contact: Contact): boolean {
    return privacy(this.ui.messenger, contact, this._next(contact)).locked
  }

  // True, and so not sent yet, for something typed while this was private that would
  // now go where others can read it: once, then it goes.
  _asks(contact: Contact): boolean {
    this._follow()
    const { messenger } = this.ui
    // The second of two quick taps answers nothing.
    if (this._meant === 'asked') return Math.abs(messenger.now() - this._askedAt) < QUICK
    if (this._meant !== 'private' || this._locked(contact)) return false
    this._meant = 'asked'
    this._askedAt = messenger.now()
    this.say(
      'not private any more: tap again to send it over ' +
        (this._via(contact) === 'lora' ? 'the radio' : pathName(this._via(contact)))
    )
    this.render()
    return true
  }

  // The lock at the top, said in words, or put away again.
  _explainRoute(): void {
    const contact = this.ui.selected
    if (contact === null) return
    this._explained = this._explained === contact.id ? null : contact.id
    this._renderRoute(contact)
  }

  _redrawRoute(): void {
    if (this.ui.selected !== null) this._renderRoute(this.ui.selected)
  }

  // The way what's typed goes: `/msg` is always over IRC, whoever's open.
  _next(contact: Contact): Via {
    return command(this._input.value)?.name === 'msg' ? 'irc' : this._via(contact)
  }

  _via(contact: Contact): Via {
    return this.ui.messenger.routeFor(contact)
  }

  // Room left: LoRa packets and motaba's bridge both have a byte limit. A
  // linked device goes by theirs, as its phone may send over either.
  _limit(): number {
    const contact = this.ui.selected
    if (contact === null || this._next(contact) === 'lora') return LIMIT.lora
    const own = this.ui.messenger.relay === null
    if (own && ['nostr', 'log'].includes(this._next(contact))) return LONG
    return LIMIT.irc
  }

  // The box's parts that follow what's typed: completions, its
  // translation where that's what goes out, the count and the cross.
  renderCompose(): void {
    // Emptied by sending, which says nothing: back to one line.
    this._follow()
    this._redrawRoute()
    this._grow()
    this._renderCompletions()
    this._renderPreview()
    this._renderCount()
  }

  // Into what this chat's language is, or null where it goes as typed.
  _translator(): Translator | null {
    const contact = this.ui.selected
    const code = contact === null ? null : this.ui.languageOf(contact)
    return code === null ? null : this.ui.languages!.to(code)
  }

  // Whether what's typed goes out translated: a language is chosen, and it's
  // words in English, not a command, an emoji or only a link.
  _translates(): boolean {
    const value = this._input.value
    if (this._translator() === null || CYRILLIC.test(value) || command(value) !== null) return false
    const words = lead(value, () => this._people())[1]
    return /[a-z]/i.test(words.replace(/https?:\/\/\S+/gi, ''))
  }

  // The options for what's written, over the conversation.
  _toggleMenu(): void {
    this.offers.dismiss()
    this.menu.show(!this.menu.open, this._composer.root.measure().height)
  }

  // Voice notes can be recorded here, by the message box.
  setRecording(bar: RecordingBar): void {
    this._recording = bar
    this._composer.setRecording(bar.mic, bar.root)
  }

  // What there is to know before one, said where photos say it.
  askNote(): void {
    this.offers.dismiss()
    this.menu.ask(this._composer.root.measure().height)
  }

  // How far in the one that's playing is.
  played(): void {
    for (const [msg, node] of this._files) {
      if (node.voice && !node.destroyed) node.voice.paint(this._sounds(msg))
    }
  }

  _sounds(msg: Message): Sounds {
    const { attachments, voices } = this.ui
    const record = attachments?.of(msg) ?? null
    const goes = record?.way === 'out' && (record.state === 'offered' || record.state === 'wanted')
    return {
      player: voices?.player ?? null,
      here: attachments !== null && attachments.voice(msg) !== null,
      stops: goes && !record.near && !attachments!.files.runs(record),
      stop: () => attachments!.files.stop(record!)
    }
  }

  _fetchTranslator(): void {
    this.ui.languages!.start(this.ui.languageOf(this.ui.selected!)!)
  }

  // With a language chosen, what will go out shows above the box as you type;
  // send waits for it.
  _renderPreview(): void {
    const tr = this._translator()
    const contact = this.ui.selected
    const code = contact === null ? null : this.ui.languageOf(contact)
    const options = this.ui.languages !== null || contact !== null
    this._composer.setOptions(options ? code !== null : null)
    this._input.placeholder = style.say(
      code === null ? 'message' : 'message, in ' + languageName(code)
    )
    this.menu.render()
    const wanted = this._translates()
    let label = ''
    let line = ''
    if (wanted) {
      const typed = this._words()
      if (tr!.state === 'off') this._fetchTranslator()
      const asked = typed === this._asked && tr === this._askedOf
      if (!asked && this._typing === null) this._translateSoon()
      const failed = tr!.state === 'failed'
      if (failed) label = "couldn't get the translator · tap to try again"
      else if (tr!.state === 'on') label = 'goes out in ' + languageName(code!)
      else label = 'getting the translator, ' + Math.round(tr!.progress * 100) + '%'
      line = failed ? (tr!.error ?? '') : (this._translated() ?? '…')
    }
    const key = [wanted, code, label, line].join('\u0000')
    if (key === this._previewKey) return
    this._previewKey = key
    clear(this._preview)
    this._preview.style = { display: wanted ? 'flex' : 'none' }
    if (!wanted) return
    const look = style.composer.preview()
    this._preview.appendChild(
      press(
        view(look.box, [
          view(look.bar),
          view(look.words, [text(style.say(label), look.label), text(line, look.line)])
        ]),
        () => {
          if (tr!.state === 'failed') this._fetchTranslator()
        }
      )
    )
  }

  // What's typed, gone; what it answers has its own cancel.
  _clearDraft(): void {
    this._input.value = ''
    this.renderCompose()
  }

  // Once typing pauses, what's typed is translated, where it goes out so.
  _translateSoon(): void {
    if (this._typing !== null) clearTimeout(this._typing)
    this._typing = null
    if (!this._translates()) return
    this._typing = setTimeout(() => {
      this._typing = null
      this._translateNow()
    }, 400)
  }

  _translateNow(): void {
    if (!this._translates()) return
    this._asked = this._words()
    this._askedOf = this._translator()!
    this._askedOf.translate(this._asked)
    this.renderCompose()
  }

  // What's typed for the translator: not the mentions it starts with.
  _words(): string {
    return lead(literal(this._input.value), () => this._people())[1]
  }

  // Its translation, with everyone mentioned still in it: a name further in
  // that the translator changed goes at the start.
  _translated(): string | null {
    const [before, words] = lead(literal(this._input.value), () => this._people())
    const out = this._translator()!.translation(words)
    if (out === null) return null
    const people = () => this._people()
    const kept = labels(out, people)
    const lost = labels(words, people).filter((label) => !kept.includes(label))
    return before + lost.map((label) => '@' + label + ' ').join('') + out
  }

  // What goes out: what's typed, or its translation, with mentions as the
  // path writes them; null while that's on its way.
  _outgoing(): string | null {
    const value = this._translates() ? this._translated() : literal(this._input.value)
    return value === null ? null : this._filled(value)
  }

  _renderCount(): void {
    const used = bytes(
      (this._replyTo === null ? '' : this.ui.messenger.replyTo(this._replyTo)) +
        (this._outgoing() ?? this._input.value)
    )
    const limit = this._limit()
    const over = used > limit
    const contact = this.ui.selected
    const color = over
      ? colors.failed
      : contact === null
        ? colors.accent
        : lockColor(this._locked(contact))
    // Only once there's something typed: an empty counter is noise.
    this._composer.setUsed(this._input.value === '' ? 0 : used, limit, color)
    this._composer.setClear(this._input.value !== '')
  }

  // Send: lit once there's something to send.
  _styleSend(): void {
    const typed = this._input.value.trim() !== ''
    const ready = (typed || this._adding.length > 0) && this._outgoing() !== null
    const contact = this.ui.selected
    // A voice note waiting for its yes is what SEND sends.
    const bar = this._recording
    const waits = bar?.waits(contact) === true
    const free = !typed && this._adding.length === 0 && this._replyTo === null
    const mic = contact !== null && !waits && free && this.ui.canRecord(contact)
    // It goes as a file does, and so do files with no words.
    const open = contact?.channel === true
    const alone = waits || (!typed && this._adding.length > 0)
    const locked = contact === null || (alone ? !open : this._locked(contact))
    this._composer.setSend(ready || waits, lockColor(locked))
    this._composer.setMic(mic, lockColor(!open))
    bar?.paint()
  }

  // As tall as the message needs, from one line up to MAX_LINES, by how
  // many characters of the monospace font fit across.
  _grow(): void {
    const value = this._input.value
    const lines =
      this._perLine === 0 || !this._input.multiline
        ? 1
        : Math.min(MAX_LINES, wrapped(value, this._perLine))
    // A command reads as one: in the IRC colour.
    const typing = this._input.value
    const asCommand = typing.startsWith('/') && !typing.startsWith('//')
    this._input.style = {
      color: asCommand ? colors.irc : colors.text,
      fontSize: INPUT_SIZE,
      paddingLeft: INPUT_LEFT,
      paddingRight: INPUT_RIGHT,
      paddingVertical: INPUT_PAD,
      height: lines * INPUT_LINE + 2 * INPUT_PAD
    }
    // A desktop's one line has the room beside it.
    this._composer.setRoom(value !== '' && (lines > 1 || !this._input.multiline))
    this._styleSend()
  }

  // What completes the command or the mention being typed.
  _renderCompletions(): void {
    const typed = this._input.value
    this._mark(typed)
    const contact = this.ui.selected
    if (contact === null) return this.offers.show([])
    const people = suggest(typed, () => this._around(contact).people)
    const first = nearest(typed, people)
    this.offers.show([
      ...this._commands(typed, contact),
      ...people.map((one) => this._offered(one, contact, one === first))
    ])
  }

  // The names in the box in their colour, as they'll be once sent. A command
  // has none, and a desktop's one line that's moved along can't show them.
  _mark(typed: string): void {
    const phone = this._input.multiline
    const named = goesOut(typed) && (phone || typed.length <= this._perLine)
    this._composer.marks.show(typed, named ? spots(typed, () => this._people()) : [])
  }

  _commands(typed: string, contact: Contact): Offer[] {
    const { presence, messenger } = this.ui
    const here = contact.channel ? presence.inChannel(contact.id) : presence.people()
    const nicks = here.flatMap((p) => p.nicks.map((n) => n.nick))
    const channels = [
      ...messenger.contacts
        .all()
        .filter((c) => c.channel && c.id.startsWith('#'))
        .map((c) => c.id),
      ...this.ui.serverChannels.map((c) => c.name)
    ]
    const options = completions(typed, {
      nicks: [...new Set(nicks)],
      channels: [...new Set(channels)]
    })
    return options.map((option) => ({
      key: option,
      face: null,
      label: option.slice(option.lastIndexOf(' ') + 1),
      about: typed.includes(' ') ? '' : (COMMANDS.find(([c]) => c === option)?.[1] ?? ''),
      lit: false,
      take: () => this._take(option + ' ')
    }))
  }

  // Someone to mention: what they call themselves, and what you call them.
  _offered(one: Somebody, contact: Contact, lit: boolean): Offer {
    const { node, nick } = one.who
    const { contacts } = this.ui.messenger
    const saved = (node && contacts.byNode(node)) || (nick && contacts.byNick(nick)) || null
    return {
      key: [contact.id, node, nick, one.label].join(' '),
      face: () =>
        saved === null ? avatar(nameSeed(nick ?? node ?? one.label), 32) : this.ui.face(saved, 32),
      label: one.label,
      about: one.known ?? '',
      lit,
      take: () => {
        this._picked.set(contact.id, [one, ...(this._picked.get(contact.id) ?? [])])
        this._take(pick(this._input.value, one.label))
      }
    }
  }

  // The box with what was offered in it, to type on from.
  _take(line: string): void {
    this._input.value = line
    this._input.focus()
    // Setting the text leaves the cursor before it. Only moved, not kept: a
    // kept one is put back on every focus, and Android throws where the text
    // is shorter by then.
    const end = line.length
    this._input.selection = { start: end, end }
    this._input.selection = null
    this.renderCompose()
  }

  // A note above the box, or none. `names`: what in it is shown as it is.
  say(note: string | null, names: string[] = []): void {
    this._noteText.text = note === null ? '' : style.say(note, names)
    this._note.style = { ...this._note.style, display: note === null ? 'none' : 'flex' }
  }

  _command(asked: Command, contact: Contact): void {
    const { messenger } = this.ui
    const done = () => {
      this._input.value = ''
      this.renderCompose()
    }
    if (asked.name === 'usage') return this.say('use it as ' + asked.usage)
    if (asked.name === 'unknown') {
      return this.say(asked.command + " isn't supported · " + USAGE, [asked.command, USAGE])
    }

    // Too long: the counter is already red.
    const line = asked.name === 'me' ? this._filled(this._input.value) : this._input.value
    if ('text' in asked && bytes(line) > this._limit()) return

    if (asked.name === 'me') {
      if (this._asks(contact)) return
      messenger.send(contact, this._filled(asked.text), { action: true })
      this.say(null)
      done()
      return this.render()
    }

    if (asked.name === 'msg') {
      const them =
        messenger.contacts.byNick(asked.nick) ?? messenger.addContact({ nicks: [asked.nick] })
      messenger.send(them, asked.text, { via: 'irc' })
      this.say(null)
      done()
      return this.ui.goTo(them)
    }

    if (asked.name === 'join' || asked.name === 'part') {
      const channel =
        asked.name === 'join'
          ? asked.channel
          : (asked.channel ?? (contact.channel ? contact.id : null))
      if (channel === null) return this.say('use it as /part #channel, or in the channel')
      if (asked.name === 'part' && isRadioRoom(contact) && channel === contact.id) {
        return this.say('a radio channel: hide it in settings, radio')
      }
      if (asked.name === 'join') {
        done()
        // Said until it opens, while a linked device waits for the phone.
        const opened = this.ui.joinChannel(channel)
        return opened ? this.say(null) : this.say('joining ' + channel, [channel])
      }
      const mesh = messenger.channel
      if (mesh !== null && channel.toLowerCase() === mesh.id.toLowerCase()) {
        return this.say(channel + ' is the mesh channel: hide it in settings, radio')
      }
      if (messenger.contacts.get(channel) === null) return this.say('not in ' + channel)
      this.ui.actions.toggleChannel(channel)
      this.say('leaving ' + channel)
      return done()
    }

    const asking = this.ui.whois(asked.nick, (info, answered) => {
      // Not over another chat, opened meanwhile.
      if (this.ui.selected?.id !== contact.id) return
      // What someone says of themselves, word for word.
      const said = whoisText(asked.nick, info, answered)
      this.say(said, [said])
    })
    if (!asking) return this.say("whois needs IRC, which isn't connected")
    this.say('whois ' + asked.nick + '…', [asked.nick])
    done()
  }

  // The files waiting for SEND, if any. False when they can't go to them any
  // more, which the note says.
  _sendAdded(contact: Contact): boolean {
    const files = this._adding
    if (files.length === 0) return true
    const why = this.ui.whyNoFile(contact)
    if (why !== null) {
      this.say(why.words, why.names)
      return false
    }
    this._adding = []
    void this.ui.sendFiles(contact, files)
    this.render()
    return true
  }

  // Return: takes the name it's lit on, else sends.
  _return(): void {
    const lit = this.offers.offers.find((offer) => offer.lit)
    if (lit === undefined) this._send()
    else lit.take()
  }

  _send(): void {
    const contact = this.ui.selected
    if (this._recording?.waits(contact) === true) return void this._recording.send()
    if (contact !== null) this._takeDraft(contact)
    // `/whois` and the like do what they say rather than going out.
    const asked = command(this._input.value)
    if (asked !== null && contact !== null) return this._command(asked, contact)
    const value = this._outgoing()
    // In another language, nothing goes until you've seen its translation.
    if (value === null) return this._translateNow()
    if (contact === null) return
    if (value === '') {
      this._sendAdded(contact)
      return
    }
    const prefix = this._replyTo === null ? '' : this.ui.messenger.replyTo(this._replyTo)
    // Too long to go out in one piece: the counter is already red.
    if (bytes(prefix + value) > this._limit()) return
    if (this._asks(contact)) return
    if (!this._sendAdded(contact)) return

    const typed = this._filled(literal(this._input.value))
    const wrote = value === typed ? {} : { wrote: typed }
    const sent =
      this._replyTo === null
        ? this.ui.messenger.send(contact, value, wrote)
        : this.ui.messenger.reply(this._replyTo, value, wrote)
    this._input.value = ''
    this._replyTo = null
    // Their node unknown to the radio: it fails at once, and its choices
    // (send via IRC) open, rather than waiting for a tap.
    this._open = sent.state === 'failed' && sent.reason === 'NO_NODE' ? sent : null
    if (this._open !== null) Keyboard.dismiss()
    // Once: until it's drawn, the tap has done nothing.
    this.render()
  }
}

// From the same side, at the same time as it's shown.
function sameMinute(a: Message, b: Message): boolean {
  const mine = a.state !== 'received'
  return mine === (b.state !== 'received') && clock(a.time) === clock(b.time)
}

// Something that happened, not something said. In a room it's all there is, so
// each says when.
function happened(contact: Contact, msg: Message): any {
  const said = style.say(msg.text, [displayName(contact)])
  const words = contact.fleet === null ? said : clock(msg.time) + '  ' + msg.text
  return text(words, {
    color: contact.fleet === null ? colors.muted : colors.soft,
    fontSize: 14,
    textAlign: contact.fleet === null ? 'center' : 'left'
  })
}

// Things start afresh from here.
function afresh(msg: Message): any {
  const look = style.change()
  return view(look.box, [
    view(look.line),
    text(msg.text + ' · ' + clock(msg.time), look.words),
    view(look.line)
  ])
}

// Where who can read it changes, with the lock: a few words and a thin line.
function turn(now: string, sealed: boolean): any {
  const look = style.change()
  return view(look.box, [
    padlock(sealed, 14, colors.soft),
    text(style.say(now), look.words),
    view(look.line)
  ])
}

// Before what's answered: as text, or a phone draws it as an emoji's box.
const ANSWERS = '↩\uFE0E'

// How far the ring round a contact's picture goes past anyone else's picture.
const OUT = 2

const DIRECTLY = 'direct connection'

function goes(via: Via): string {
  if (via === 'nostr') return 'over the internet'
  if (via === 'log') return 'over bluetooth'
  if (via === 'lora') return 'by radio'
  if (via === 'ntfy-private') return 'through its ntfy server'
  return 'over ' + pathName(via)
}

// Emoji on a message, each once with how many: yours lit, or red when it
// didn't go out.
// Reactions, each on a chip of its own that sits over the message's lower edge,
// so none is taken for a line someone wrote.
function reactions(all: Reaction[], mine: boolean, called: (r: Reaction) => string | null): any {
  const chips = byEmoji(all).map(([emoji, who]) => {
    const own = who.find((r) => r.address === null)
    const failed = own?.state === 'failed'
    const names = who.map(called).filter((name): name is string => name !== null)
    const more = who.length - Math.min(names.length, NAMED)
    const words = [
      ...(names.length === 0 ? [] : [names.slice(0, NAMED).join(', ')]),
      ...(names.length === 0 ? (more > 1 ? [String(more)] : []) : more > 0 ? ['+' + more] : [])
    ].join(' ')
    return view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        flexShrink: 1,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 13,
        backgroundColor: own === undefined ? colors.tint : colors.well,
        opacity: own?.state === 'sending' ? 0.5 : 1
      },
      [
        text(emoji, { color: colors.text, fontSize: 16 }),
        ...(words === ''
          ? []
          : [text(words, { color: colors.soft, fontSize: 13, flexShrink: 1 }, 1)]),
        ...(failed ? [text(style.say('failed'), { color: colors.failed, fontSize: 13 })] : [])
      ]
    )
  })
  return view(
    {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 2,
      justifyContent: mine ? 'flex-end' : 'flex-start'
    },
    chips
  )
}

function byEmoji(all: Reaction[]): [string, Reaction[]][] {
  const by = new Map<string, Reaction[]>()
  for (const r of all) by.set(r.emoji, [...(by.get(r.emoji) ?? []), r])
  return [...by]
}

function reacted(all: Reaction[]): string {
  return all.map((r) => r.emoji + (r.from ?? '') + (r.state ?? '')).join()
}

// Written in Cyrillic already, so not English to translate.
const CYRILLIC = /[\u0400-\u04FF]/

// The message input: its font size, the height of one of its lines, its
// padding, and the most lines it grows to before scrolling.
// A page's preview card's height: its place is kept while it's fetched.
const CARD = 86
// How long before or after its line a position may have come and be the one it's about.
const BESIDE = 10 * 60_000

// Scrolling has stopped after this long without moving, in milliseconds.
const REST = 120
// How many of a conversation's latest videos show without a tap, and how many
// can be there at once as more come in.
const VIDEOS = 2
const LIVE = 4
// How long a message a reply led to stays lit, in milliseconds.
const LIT = 1500
// How many times, 50 milliseconds apart, the reader's place is gone back to.
// How many of those who reacted alike are named, and how far their chip sits
// onto the message.
const NAMED = 2
// How long after coming back to a chat its list may still be put at its top by
// the platform, in milliseconds.
const BACK = 1_500
const TRIES = 60
// How many more come before those, 5 milliseconds apart, going to the end.
const EARLY = 20
// Around what's in the list.
const PADDING = 16
// How soon after SEND asks another tap is taken for the same one.
const QUICK = 600
// How soon after another a message still goes on from it, and how much nearer it
// is drawn: the list leaves 14 between messages.
const TOGETHER = 5 * 60_000
const CLOSER = -10
// Someone's picture beside what they say, and the room it takes.
const FACE_GAP = 14
// Smaller with one person, as it's the same one each time.
const faceWidth = (contact: Contact) => (contact.channel ? 32 : 30)

// How many messages a conversation shows on opening, and how many more
// scrolling to its top adds.
const PAGE = 40
// How many are drawn at most by what comes in while the reader is scrolled up.
const MOST = 5 * PAGE
// Those drawn as a chat opens. The rest are laid above them: a screenful, then
// this many at a time, once the chat has slid in and with a moment between.
const FEW = 6
const LAY = 5
const LAY_FIRST = 150
const LAY_NEXT = 30
// A page a tap opened: the wait for it to show first, then how many messages a
// turn, until they fill the screen.
const FRAME = 16
const BRING = 3
// The least a message takes, one going on from the last or not, and what each
// more line of words adds; how wide a letter is, and how tall the list until
// it's known.
const SHORTEST = 56
const SHORTEST_ON = 34
const WORDS_LINE = 18
const LETTER = 9
const UNSEEN = 700

const INPUT_SIZE = 17
const INPUT_LINE = 23
const INPUT_PAD = 17
const INPUT_LEFT = 4
const INPUT_RIGHT = 4
// A character's width in the input's monospace font, by its size: a little
// over the font's own, so the box grows as a line wraps, never after.
const INPUT_CHAR = 0.62

// The lines `value` takes at `perLine` characters a line, wrapped at spaces
// as the input wraps it: a word that doesn't fit starts the next line.
export function wrapped(value: string, perLine: number): number {
  // Each typed line wraps on its own.
  let lines = 0
  for (const line of value.split('\n')) lines += wrappedLine(line, perLine)
  return lines
}

function wrappedLine(value: string, perLine: number): number {
  let lines = 1
  let used = 0
  for (const word of value.split(' ')) {
    const width = used === 0 ? word.length : used + 1 + word.length
    if (width <= perLine) {
      used = width
      continue
    }
    // A word longer than a line breaks across lines.
    lines += used === 0 ? 0 : 1
    lines += Math.floor(Math.max(0, word.length - 1) / perLine)
    used = word.length % perLine || perLine
  }
  return lines
}
const MAX_LINES = 3

// The colour of `private` and `not private`, the same as ekho's lock.
function lockColor(locked: boolean): string {
  return locked ? colors.accent : colors.irc
}

// The page a sound or video plays in: the player filling it, on the card's
// colour. Android reads the page as a data URL, so it's escaped as one there.
function page(url: string, kind: Media, how = 'autoplay', head = ''): string {
  const src = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const html =
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    head +
    '<style>html,body{margin:0;height:100%;background:' +
    colors.panel +
    '}audio,video{display:block;width:100%;height:100%}</style>' +
    '<' +
    kind +
    ' controls ' +
    how +
    ' playsinline src="' +
    src +
    '"></' +
    kind +
    '>'
  return Bare.platform === 'android' ? encodeURIComponent(html) : html
}

// A video paused on its first frame, which Android draws only when asked for a
// time. Nothing but https, wherever the link sends it on to.
function still(url: string): string {
  const at = /#t=/.test(url) ? url : url.split('#')[0] + '#t=0.001'
  const only =
    '<meta http-equiv="Content-Security-Policy" ' +
    "content=\"default-src 'none'; media-src https:; style-src 'unsafe-inline'\">"
  return page(at, 'video', 'preload="metadata"', only)
}

// What a message's words are set in.
function words(): { fontSize: number; lineHeight: number } {
  return { fontSize: style.message.size, lineHeight: style.message.line }
}

// A path as people call it.
// The order paths are named in, where a message came more than one way.
const ORDER: Via[] = ['log', 'bitchat', 'lora', 'irc', 'nostr', 'ntfy-private', 'ntfy', 'geo']

function pathName(via: Via, link?: LinkKind): string {
  if (via === 'ntfy-private') return 'ntfy'
  if (via === 'log') return link === 'direct' ? 'direct connection' : (link ?? 'phone to phone')
  return via === 'geo' ? 'bitchat' : via
}

// How a message came or went, after 'over'.
function over(msg: Message, via: Via = msg.via): string {
  if (via === 'lora') return 'the radio'
  if (via !== 'log' || msg.link === 'bluetooth') return pathName(via, msg.link)
  return msg.link === 'direct' ? 'a direct connection' : 'a link between your phones'
}

// The colour a path is tagged with.
function pathColor(via: Via): string {
  if (via === 'log') return colors.ble
  if (via === 'irc') return colors.irc
  if (via === 'nostr') return colors.nostr
  if (via === 'ntfy' || via === 'ntfy-private') return colors.ntfy
  if (via === 'geo' || via === 'bitchat') return colors.geo
  return colors.lora
}

// What a position's card is headed.
function pinned({ about }: { about: number }): string {
  return about > 0 ? PIN + ' rough area' : PIN + ' position'
}

function gaps(): any {
  const line = view(
    { flexDirection: 'row', justifyContent: 'flex-end', gap: 5 },
    Array.from({ length: 7 }, () => view({ width: 7, height: 2, backgroundColor: colors.text }))
  )
  line.waits = true
  return line
}

// The size of the smallest. One that doesn't say may be any.
function least(files: Picked[]): number {
  return Math.min(...files.map((f) => f.size ?? Infinity))
}

import native from 'bare-native'
import type Ui from './index.ts'
import { standing as machineStanding } from './machines.ts'
import { standing as roomStanding, roomLine } from './controls.ts'
import {
  canTakeOff,
  displayName,
  farKeys,
  hasPrivateWay,
  inboxOf,
  isAsked,
  isAskedAt,
  isPerson,
  knownFrom,
  machineRelays,
  pictureRelays,
  picturesThrough,
  onlyInPlaces,
  waysTo,
  type Named
} from '../contacts.ts'
import { givenKey } from '../profiling.ts'
import type { Contact, Message, Notify } from '../types.ts'
import { isNear, isPlace, isTopic } from '../messenger.ts'
import { nearList } from './near.ts'
import type Messenger from '../messenger.ts'
import type { Person } from '../presence.ts'
import { NETWORKS } from '../networks.ts'
import type { Marked } from '../networks.ts'
import { changes, glyph, pushpin } from './icons.ts'
import { personRow, writerRow, contactOf, addPerson } from './people.ts'
import { roomOf } from './room.ts'
import { sharedWith } from './gallery.ts'
import PicturePick from './picture.ts'
import { switchRow } from './radio.ts'
import { toggleButton } from './toggle.ts'
import type { Reach } from '../direct.ts'
import { standing } from '../agreements.ts'
import { ownRelay, standing as relayStanding } from '../only-relay.ts'
import { SUGGESTED_RELAYS } from '../relays.ts'
import { whoisText } from './whois.ts'
import { npub, toKey, shortNpub } from '../npub.ts'
import { parseLink } from '../radio-link.ts'
import { isRadioRoom } from '../radio-rooms.ts'
import { why } from './channel.ts'
import { BRIDGES, joinElsewhere, radioFirst, whose } from './node.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  button,
  chip,
  primary,
  clear,
  label,
  ago,
  back,
  link,
  press,
  group,
  pathRow,
  avatar,
  titled,
  barButton,
  dayLabel,
  redraw,
  action,
  drawn,
  splits,
  faces,
  list,
  listed,
  ruled,
  FACE,
  date
} from './kit.ts'
import type { Content } from './kit.ts'
import { nostrFix } from './parts.ts'
import style from './style.ts'
import Banner from './banner.ts'
import card from './card.ts'
import traits from '../cards/traits.ts'
import { TICK } from '../cards/draw.ts'
import type { Drawn } from '../cards/icons.ts'
import type { Known } from '../cards/draw.ts'
import { seedOf } from '../sigil.ts'

const { Clipboard } = native

// People listed under a channel; the contacts tab has everyone.
// A channel's picture on its page.
const SHOWN = 104
const HERE = 40
// Round what's on it, and between each two.
const PAD = 18
const GAP = 14
// Beside a conversation, and the list a wider window has beside this.
const SIDE = 320
// Each way as people know it, and what it's drawn as.
const WAYS: Record<string, string> = { nostr: 'internet', ntfy: 'internet', irc: 'IRC' }
const ICONS: Record<string, Drawn> = {
  radio: 'radio',
  bluetooth: 'bluetooth',
  nostr: 'internet',
  ntfy: 'internet',
  irc: 'irc',
  direct: 'direct',
  bitchat: 'near',
  geo: 'map',
  room: 'machines'
}
const PRIVATE = ['nostr', 'log', 'bitchat']
// People offered under "same person as" at once.
const MATCHES = 8

// `~/contacts/ivan`: who they are, every address they're reached on in the
// order ekho tries them, linking another node or nick, and joining two
// contacts that turn out to be the same person.
export default class ContactScreen {
  ui: Ui
  root: any
  // Picking a channel's picture, or one for a machine, topic or room.
  pick: PicturePick

  _side: boolean
  _back: any
  _crumb: any
  _where: any
  // How a room is, under its name.
  _sub: any
  // By a room's name while it's pinned; a person has the pin itself.
  _pinned: any
  _banner: Banner
  _body: any
  // What's on it, while it's drawn.
  _page: Content
  _alias: any
  // "Same person as": the search, what it found, and for whom.
  _same: any
  _matches: any
  _for: Contact | null
  _picking: Contact | null
  _link: any
  // What's being written to post to a topic, and where: never taken out while
  // it's drawn again, as a field that is loses the keyboard.
  _post: any
  _poster: any
  _pin: any
  _editButton: any
  // Changing who they are: their name, and what's theirs.
  _editing: boolean
  // The name in its field before anything was typed.
  _named: string
  // Who's being asked to connect, before that's sent.
  _offering: string | null
  // Taking a channel off the radio: whose, how far, and why it couldn't be.
  _leaving: { of: string; busy: boolean; error: string | null } | null
  // Whois answers asked from here, by nick: shown under their IRC rows.
  _whois: Map<string, string>
  // Choosing the relay for a machine's pictures.
  _choosing: boolean

  // `side`: shown beside a conversation on a desktop, closed with ×.
  constructor(ui: Ui, opts: { side?: boolean } = {}) {
    this.ui = ui
    this._editing = false
    this._named = ''
    this._offering = null
    this._leaving = null
    this._whois = new Map()
    this._choosing = false

    this._picking = null
    this.pick = new PicturePick(ui, (picture) => {
      const contact = this._picking!
      return givenKey(contact) === null
        ? this._share(contact, picture)
        : this._give(contact, picture)
    })

    const leave = () => (opts.side ? this.ui.toggleInfo() : this.ui.back())
    this._back = back(
      () => (this.pick.cropping ? this.pick.cancel() : leave()),
      opts.side ? '×' : undefined
    )
    this._where = text('', {
      color: colors.muted,
      fontSize: 19,
      fontWeight: '600'
    })
    // Narrow beside a conversation: the name alone, cut short to fit.
    if (opts.side) this._where.style = { display: 'none' }
    this._crumb = text(
      '',
      { color: colors.text, fontSize: 19, fontWeight: '600', flexShrink: 1 },
      1
    )

    this._alias = input('alias, optional')
    this._alias.returnKeyType = 'done'
    this._alias.on('submit', () => this._edit())

    this._same = input('search people')
    this._same.returnKeyType = 'search'
    this._same.on('change', () => this._match())
    this._matches = view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })
    this._for = null

    this._link = input('+ radio id or link, nick or npub1…')
    this._link.returnKeyType = 'done'
    this._link.on('submit', () => this._linkAddress())

    this._post = input('message')
    this._post.autoCorrect = true
    this._post.autoCapitalize = 'sentences'
    this._post.returnKeyType = 'send'
    this._post.on('submit', () => this._publish())
    this._poster = view({ gap: 14 }, [
      label('post to this topic'),
      this._post,
      says('goes to everyone following it. the server can read it.'),
      button('post', () => this._publish(), primary())
    ])

    this._side = opts.side === true
    this._body = scroll({ padding: PAD, gap: GAP })
    this._page = this._body.content
    this._editButton = view({})
    this._pin = view({})
    this._pinned = view({ display: 'none', marginLeft: 8 }, [glyph('pin', colors.soft)])

    this._sub = text('', { color: colors.text, fontSize: 14, display: 'none' }, 1)
    this._banner = new Banner([
      this._back,
      titled(
        // Clear of what stands in the landscape at the right.
        view({ gap: 1, paddingRight: 84 }, [
          view({ flexDirection: 'row', alignItems: 'center' }, [
            this._where,
            this._crumb,
            this._pinned
          ]),
          this._sub
        ])
      ),
      this._editButton,
      this._pin
    ])
    this.root = view({ flex: 1 }, [this._banner.root, this._body, this.pick.root])
  }

  // Who a picture reaches with a path off. Bluetooth links are only ever to
  // people you saved.
  _limits(only = 'it only reaches'): string {
    const { nostr, bluetooth } = this.ui.setup
    if (nostr) return ''
    return bluetooth
      ? ' nostr is off, so ' + only + ' people you saved, close by over bluetooth.'
      : ' nostr and bluetooth are off, so nobody gets it yet.'
  }

  // Null, or why it couldn't be: the radio may have lost the channel since.
  _share(contact: Contact, picture: Uint8Array | null): string | null {
    if (!this.ui.sharing!.has(contact.id)) {
      return "this channel isn't a private one on your radio now"
    }
    this.ui.sharing!.setPicture(contact.id, picture)
    return null
  }

  // Picking a picture for it, or null where that isn't yours to do here: a
  // channel's only where its key keeps others out, and a linked device leaves
  // both to the phone.
  _changes(contact: Contact, name: string): (() => void) | null {
    const { profiling, sharing, linking } = this.ui
    const given = givenKey(contact) !== null
    if (given ? !profiling?.has(contact) || linking.role === 'linked' : !sharing?.has(contact.id)) {
      return null
    }
    return () => {
      this._picking = contact
      this.pick.seed = seedOf(contact)
      this.pick.note = given
        ? 'only you will see it'
        : 'everyone in ' + name + ' who uses ekho will see it'
      this.pick.open()
    }
  }

  // A topic's or a channel's picture: a tap on it changes it. Beside a
  // channel's, who set it, as anyone in it can.
  _picture(contact: Contact, name: string): void {
    const content = this._page
    const { sharing, messenger, profiling } = this.ui
    const topic = isTopic(contact)
    const by = topic ? null : (profiling?.roomSetBy(contact) ?? null)
    const set = topic ? (profiling?.given(contact)?.picture ?? null) !== null : by !== null
    const change = this._changes(contact, name)
    this._pickError()
    if (!set && change === null) return

    // A picture that can't be shown takes everything off its own box, so the
    // pencil goes on one around it.
    const face = view({ width: SHOWN, height: SHOWN }, [
      avatar(seedOf(contact), SHOWN, { picture: this.ui.picture(contact), height: SHOWN })
    ])
    const words = [
      ...(change === null
        ? []
        : [
            text(style.say(set ? 'change picture' : 'add picture'), {
              color: colors.text,
              fontSize: 17
            })
          ])
    ]
    if (by !== null) {
      const person = messenger.contacts.byNostr(by.by)
      const who =
        by.by === (messenger.phone ?? messenger.mine.nostr) || by.by === sharing?.rooms.publicKey
          ? 'you'
          : person?.saved
            ? displayName(person)
            : 'someone in this channel'
      words.push(
        text(style.say('picture set by ' + who, [who]), { color: colors.text, fontSize: 15 }),
        text(dayLabel(by.at, messenger.now()), { color: colors.muted, fontSize: 14 })
      )
    }
    const beside = view({ flex: 1, gap: 4 }, words)
    if (change !== null) {
      changes(face, change)
      press(beside, change)
    }
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 14 }, [face, beside])
    )
    if (!this._editing || change === null) return
    if (set) this._removes(contact)
    if (topic) return

    const { nostr, bluetooth } = this.ui.setup
    content.appendChild(
      text(style.say('everyone here on ekho sees it, and can change it.' + this._limits()), {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19
      })
    )
    if (!nostr && !bluetooth) content.appendChild(nostrFix(this.ui))
  }

  _pickError(): void {
    if (this.pick.error === null) return
    this._page.appendChild(text(style.say(this.pick.error), { color: colors.failed, fontSize: 13 }))
  }

  _removes(contact: Contact): void {
    const remove = () =>
      givenKey(contact) === null ? this._share(contact, null) : this._give(contact, null)
    this._page.appendChild(view({ flexDirection: 'row' }, [link('remove picture', remove)]))
  }

  // A machine's picture, a topic's or a room's to control is yours to give, and stays on your
  // devices. Null, or why it couldn't be: it may have been removed, or this
  // device linked, since.
  _give(contact: Contact, picture: Uint8Array | null): string | null {
    const profiling = this.ui.profiling!
    if (!profiling.has(contact)) {
      return contact.channel
        ? "you don't follow this topic now"
        : contact.fleet !== null
          ? 'this room was removed'
          : "this machine isn't in your contacts now"
    }
    if (this.ui.linking.role === 'linked') return 'set it on your phone'
    profiling.profiles.give(givenKey(contact)!, picture)
    return null
  }

  // Who else in a private channel uses ekho, as their cards say, each a tap
  // from a private chat; and whether they see you.
  _members(contact: Contact): void {
    const { sharing, messenger, profiling } = this.ui
    if (!sharing?.has(contact.id) || profiling === null) return
    const content = this._page
    const members = sharing.members(contact.id)
    const count =
      members.length === 0
        ? 'nobody yet'
        : members.length + (this.ui.setup.nostr ? ' · tap to message' : '')
    content.appendChild(label('on ekho in this channel · ' + count))
    const rows = members.slice(0, HERE).map((member) => {
      const held = messenger.contacts.byNostr(member.key)
      const saved = held?.saved ? held : null
      const sender = 'nostr:' + member.key
      const muted = saved === null && messenger.muted().some((s) => s.key === sender)
      const called = saved ? displayName(saved) : member.name || shortNpub(member.key)
      const face = saved
        ? this.ui.face(saved, FACE)
        : avatar('key:' + member.key, FACE, { picture: profiling.member(member) })
      const about = saved
        ? 'in your contacts'
        : muted
          ? 'muted · tap to unmute'
          : 'not in your contacts'
      return press(listed(face, called, style.say(about)), () => {
        if (muted) messenger.unmute(sender)
        else this.ui.goTo(messenger.addRoommate(member.key)!)
      })
    })
    content.appendChild(faces(rows))
    if (members.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (members.length - HERE) + ' more'), {
          color: colors.muted,
          fontSize: 13
        })
      )
    }

    const mine = profiling.profiles.mine
    if (mine === null || (mine.name === '' && mine.picture === null)) {
      content.appendChild(link('add your name and picture', () => this.ui.open('profile')))
      content.appendChild(
        text(style.say('so people here on ekho can see who you are.'), {
          color: colors.muted,
          fontSize: 13,
          lineHeight: 19
        })
      )
      return
    }
    const on = sharing.shows(contact.id)
    content.appendChild(
      group([
        bare(
          switchRow(
            'show my name and picture here',
            on
              ? 'people here on ekho see them.' + this._limits('they only reach')
              : 'nobody here sees them, unless you saved them.',
            on,
            () => {
              sharing.show(contact.id, !on)
              this.ui.schedule()
            }
          )
        )
      ])
    )
  }

  // Its slot on the radio we're connected to, if it can be changed there: not
  // the first, which other radios are heard by.
  _slot(contact: Contact): number | null {
    const { messenger } = this.ui
    const index = isRadioRoom(contact) ? messenger.radioChannel(contact) : null
    const can = messenger.relay === null && messenger.radio?.dropChannel !== undefined
    return can && index !== null && index > 0 ? index : null
  }

  // Whether others can be added to it here: a channel on your radio, by name.
  _open(contact: Contact): boolean {
    const index = this._slot(contact)
    return index !== null && Boolean(this.ui.messenger.radio!.channels!.get(index)?.name)
  }

  // Off your radio, after a second tap: with nobody else in it, its key is
  // gone for good.
  _leave(contact: Contact, name: string): void {
    const index = this._slot(contact)
    if (index === null) return
    const content = this._page
    const leaving = this._leaving?.of === contact.id ? this._leaving : null
    const step = (next: ContactScreen['_leaving']) => {
      this._leaving = next
      this.ui.render()
    }
    if (leaving === null) {
      const ask = () => step({ of: contact.id, busy: false, error: null })
      this._last('leave ' + name, ask, [name])
      return
    }
    if (leaving.busy) {
      content.appendChild(says('taking it off your radio…'))
      return
    }
    content.appendChild(
      says(
        'removes this channel from your radio. you need a new invite to come back. others may see your name for a while.'
      )
    )
    if (leaving.error !== null) {
      content.appendChild(text(style.say(leaving.error), { color: colors.failed, fontSize: 13 }))
    }
    const drop = () => {
      // Its slot now: the radio can go, or change, before the tap.
      const now = this._slot(contact)
      if (now === null) return step(null)
      step({ of: contact.id, busy: true, error: null })
      this.ui.messenger.radio!.dropChannel!(now).then(
        () => {
          this._leaving = null
          if (this.ui.page === 'contact' && this.ui.selected === contact) this.ui.open('chats')
          else this.ui.render()
        },
        (err) => step({ of: contact.id, busy: false, error: why(err) })
      )
    }
    content.appendChild(
      view({ flexDirection: 'row', gap: 10 }, [
        button('take it off my radio', drop, chip(colors.failed)),
        button('stay', () => step(null), chip(colors.muted))
      ])
    )
  }

  // What in a channel notifies you. Nothing is written on an ntfy topic to
  // name you, so there it's every message or none.
  _notify(contact: Contact): void {
    const { messenger } = this.ui
    const content = this._page
    const now = messenger.notifies(contact)
    const choices: Notify[] = isTopic(contact) ? ['all', 'none'] : ['all', 'names', 'none']
    content.appendChild(label('notify me about'))
    content.appendChild(
      list(
        choices.map((choice) => {
          const chosen = choice === now
          const row = view(
            {
              flexDirection: 'row',
              alignItems: 'center',
              height: 52,
              paddingHorizontal: PAD,
              cursor: 'pointer'
            },
            [
              text(style.say(NOTIFY[choice]), { color: colors.text, fontSize: 17, flex: 1 }),
              ...(chosen ? [glyph('read', colors.text)] : [])
            ]
          )
          row.chosen = chosen
          return press(ruled(row), () => {
            messenger.setNotify(contact, choice)
            this.render()
          })
        })
      )
    )
  }

  // Words shared from another app, to post once they're looked over.
  write(contact: Contact, words: string): void {
    // After what's half written there.
    const before = this._for?.id === contact.id ? this._post.value.trim() : ''
    this._for = contact
    this._post.value = before === '' ? words : before + ' ' + words
  }

  _publish(): void {
    const contact = this.ui.selected!
    const words = this._post.value.trim()
    if (words === '') return
    this._post.value = ''
    this.ui.messenger.send(contact, words)
    // Back to its alerts, where it says how it went.
    this.ui.goTo(contact)
  }

  _mute(contact: Contact): void {
    this.ui.messenger.muteRoommate(contact)
    this.ui.show('chats')
  }

  _ask(nick: string): void {
    const asking = this.ui.whois(nick, (info, answered) => {
      this._whois.set(nick, whoisText(nick, info, answered))
      this.render()
    })
    this._whois.set(
      nick,
      asking ? 'asking IRC who ' + nick + ' is…' : "whois needs IRC, which isn't connected"
    )
    this.render()
  }

  // The radio behind one of their nicks, as a bridge shows it on IRC: one
  // tap from being theirs. The user's say-so, as anyone can take a nick.
  _radioOf(contact: Contact, nick: string): void {
    const { messenger } = this.ui
    const radio = this.ui.radioOf(nick)
    if (radio === null || contact.nodes.includes(radio.id)) return
    if (this.ui.isOwn(radio.id)) return
    const content = this._page
    if (!this.ui.takesMessages(radio)) {
      content.appendChild(
        says(nick + ' is the radio ' + radio.id + ", which doesn't take messages.", [nick])
      )
      return
    }
    const holder = messenger.contacts.byNode(radio.id)
    if (holder !== null && messenger.isBridge(holder)) {
      content.appendChild(says(BRIDGES))
      return
    }
    const known = holder === null ? null : whose(holder)
    content.appendChild(says('irc says ' + nick + ' is a radio too.', [nick]))
    // Never theirs by a nick: they'd take that person's checks and keys.
    if (holder !== null && known !== null) {
      content.appendChild(
        says(known + ' already has that radio. ' + joinElsewhere(holder), [displayName(holder)])
      )
      return
    }
    content.appendChild(
      group([
        act(
          'add radio ' + radio.id,
          () => {
            messenger.addRadio(contact, radio.id)
            this.render()
          },
          colors.accent
        )
      ])
    )
    if (hasPrivateWay(contact)) {
      content.appendChild(says(radioFirst(contact), [displayName(contact)]))
    }
    if (holder !== null) {
      content.appendChild(
        says('this joins them with ' + displayName(holder) + ' into one person, with one chat.', [
          displayName(holder)
        ])
      )
    }
  }

  // What someone who hasn't sent you a profile shows everyone.
  _public(contact: Contact, name: string): void {
    this.ui.askReal(contact)
    const found = this.ui.publicOf(contact, { ask: true })
    if (found === null) return
    const content = this._page
    if (found.name !== '' && found.name !== name) {
      content.appendChild(
        text(style.say('their name: ' + found.name, [found.name]), {
          color: colors.muted,
          fontSize: 13
        })
      )
    }
    if (found.about !== '') {
      content.appendChild(text(found.about, { color: colors.text, fontSize: 15 }))
    }
    content.appendChild(
      text(
        style.say(
          'from their public profile · ' + dayLabel(found.at * 1000, this.ui.messenger.now())
        ),
        {
          color: colors.muted,
          fontSize: 13
        }
      )
    )
  }

  // The keys got from meeting them, or from adding a machine: a plain list.
  // Nothing for anyone else, as having none is nothing against them.
  _proofs(contact: Contact, name: string): void {
    const content = this._page
    if (contact.verified === null) return
    content.appendChild(label('keys of ' + name, [name]))
    for (const proof of contact.proofs.filter((p) => p.retired === undefined)) {
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 4 }, [
          text(PROOF_NAMES[proof.path], {
            color:
              colors[
                contact.nostr.length === 0 && machineRelays(contact).length > 0
                  ? 'nostr'
                  : PROOF_COLORS[proof.path]
              ],
            fontSize: 14,
            fontWeight: '600',
            width: 44
          }),
          view({ flex: 1, gap: 2 }, [
            text(
              proof.path === 'nostr' || proof.path === 'machine'
                ? shortNpub(proof.key)
                : shortKey(proof.key),
              {
                color: colors.text,
                fontSize: 14
              }
            ),
            text(
              style.say(
                proof.path === 'machine'
                  ? 'from adding it'
                  : proof.how === 'met'
                    ? 'from meeting ' + name
                    : 'sent later by ' + name,
                [name]
              ),
              {
                color: colors.muted,
                fontSize: 13
              }
            )
          ])
        ])
      )
    }
    if (contact.machine !== null) return
    content.appendChild(
      text(style.label('used to check that messages are theirs.').words, {
        color: colors.muted,
        fontSize: 13
      })
    )
    // Their IRC login: no check, only a warning when it's someone else's.
    for (const login of contact.logins) {
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 4 }, [
          text(style.say('irc'), {
            color: colors.irc,
            fontSize: 14,
            fontWeight: '600',
            width: 44
          }),
          view({ flex: 1, gap: 2 }, [
            text(login.account + ' on ' + login.server, { color: colors.text, fontSize: 14 }),
            text(style.say('their usual login'), {
              color: colors.muted,
              fontSize: 13
            })
          ])
        ])
      )
    }
  }

  render(): void {
    const contact = this.ui.selected
    if (contact === null) return
    const { messenger } = this.ui
    // Its own screen, so the name alone says who.
    const { name, network } = this.ui.called(contact)

    // Always: on a desktop the details take the middle pane, and back is the
    // way to the conversation.
    this._back.style = { ...this._back.style, display: 'flex' }
    this._crumb.text = name
    this._where.text = ''

    // By id: a linked device gets each contact anew from the phone.
    if (this._for?.id !== contact.id) {
      this.left()
      this._post.value = ''
      this._link.value = ''
      this._offering = null
      this._choosing = false
    }
    clear(this._editButton)
    if (!contact.channel) {
      this._editButton.appendChild(barButton(this._editing ? 'done' : 'edit', () => this._edit()))
    }
    this._renderPin(contact)

    if (this._editing && this._alias.value === this._named) {
      this._named = this._alias.value = named(contact)
    }
    if (this._for !== contact) {
      this._same.value = ''
      this.pick.error = null
    }
    this._for = contact
    const kept = [this._alias, this._link, this._same, this._matches, this._poster]
    redraw(this._body.content, kept, (content) => this._draw(content, contact))
  }

  _draw(content: Content, contact: Contact): void {
    this._page = content
    const { ui } = this
    const { messenger } = ui
    const { name, network } = ui.called(contact)
    // Picked for a channel, and another's details opened meanwhile.
    if (this.pick.cropping && this._picking !== contact) this.pick.cancel()
    if (this.pick.show(this._body)) {
      this._crumb.text = name
      return
    }

    const width = this._side ? SIDE : ui.compact ? ui.width : ui.width - SIDE
    this._sub.style = { ...this._sub.style, display: contact.channel ? 'flex' : 'none' }
    const pinned = contact.channel && ui.isPinned(contact)
    this._pinned.style = { marginLeft: 8, display: pinned ? 'flex' : 'none' }
    if (contact.channel) {
      this._sub.text = style.say(roomOf(messenger, contact).info, [contact.id, contact.room ?? ''])
      this._banner.wear(seedOf(contact), width)
    } else {
      this._banner.bare()
      this._card(contact, name, network, width)
      // Someone you never saved, but not out of nowhere.
      if (!contact.saved && contact.room !== null) {
        const known = 'in ' + contact.room + ' with you'
        content.appendChild(
          text(style.say(known, [contact.room]), { color: colors.soft, fontSize: 15 })
        )
      }
    }
    if (!contact.channel) this._pickError()
    this._first(contact, name)
    this._shared(contact)
    this._reads(contact)
    this._older(contact)

    if (contact.channel) {
      this._picture(contact, name)
      this._members(contact)
      this._notify(contact)
    }
    if (isTopic(contact)) {
      // Writing to it, here rather than under its alerts: it's seldom done, and
      // nobody's there to talk to.
      content.appendChild(this._poster)
    }

    // What they say about themselves, to saved contacts, and where it came
    // from: a picture from someone you haven't met could be anyone's.
    const told = contact.channel ? null : (this.ui.profiling?.from(contact) ?? null)
    if (told !== null) {
      const { profile, via } = told
      if (profile.name !== '' && profile.name !== name) {
        content.appendChild(
          text(style.say('their name: ' + profile.name, [profile.name]), {
            color: colors.muted,
            fontSize: 13
          })
        )
      }
      if (profile.about !== '') {
        content.appendChild(text(profile.about, { color: colors.text, fontSize: 15 }))
      }
      content.appendChild(
        text(
          style.say(
            'profile ' +
              (via === 'phone' ? 'from their phone' : 'from them over nostr') +
              ' · ' +
              dayLabel(profile.v, messenger.now())
          ),
          { color: colors.muted, fontSize: 13 }
        )
      )
    } else this._public(contact, name)

    if (this._editing) {
      if (!contact.channel && (this.ui.profiling?.given(contact)?.picture ?? null) !== null) {
        if (this._changes(contact, name) !== null) this._removes(contact)
      }
      // A machine has one name, yours to change; a person's own stays theirs.
      const machine = contact.machine !== null
      this._alias.placeholder = style.say(machine ? 'name' : 'alias, optional')
      content.appendChild(label((machine ? 'name' : 'alias') + ' · press done to save'))
      content.appendChild(this._alias)
    }

    // Known from Bitchat places alone, there's no writing to them but there.
    const placed = onlyInPlaces(contact)
    const closeBy = this._closeBy(contact)
    const direct =
      canDirect(contact) && !isAsked(contact) && !this._editing ? this._direct(contact, name) : null
    // In order only where there's more than one.
    const ways = contact.channel
      ? roomOf(messenger, contact).paths.length
      : contact.nodes.length +
        contact.nostr.length +
        contact.nicks.length +
        Math.min(contact.bitchat.length, 1) +
        Math.min(farKeys(contact).length, 1) +
        (closeBy === null ? 0 : 1) +
        (direct !== null && goesDirect(contact) ? 1 : 0) +
        (contact.fleet === null ? 0 : 1) +
        (contact.machine === null ? 0 : 1)
    if (!placed && (ways > 0 || direct !== null)) {
      const first = ways > 1 ? ' · first that works' : ''
      content.appendChild(label('how ekho reaches ' + name + first, [name]))
    }
    const rows: any[] = []
    const listed = () => {
      if (rows.length > 0) content.appendChild(group(rows))
    }

    const row = (
      network: string,
      address: string,
      seen: string,
      _color: string,
      end: any = null,
      under: any = null
    ) => {
      const line = view({ flexDirection: 'row', alignItems: 'center', gap: 14 }, [
        drawn(ICONS[network] ?? 'people', 20),
        view({ flex: 1, gap: 2 }, [
          text(style.say(WAYS[network] ?? network), { color: colors.text, fontSize: 17 }, 1),
          text(address, { color: colors.muted, fontSize: 14 }, 1)
        ]),
        ...(seen === ''
          ? []
          : [text(style.say(seen), { color: colors.muted, fontSize: 15, flexShrink: 0 }, 1)]),
        ...(end === null ? [] : [end])
      ])
      return view({ paddingVertical: 11, gap: 8 }, under === null ? [line] : [line, under])
    }
    // Joined by mistake: taken off again, on the phone if that's linked.
    const separable =
      this._editing && canTakeOff(contact) && contact.nodes.length + contact.nicks.length > 0
    const off = (address: Named) =>
      separable && messenger.relay === null
        ? link('not them', () => this._takeOff(contact, address))
        : null

    if (contact.channel) {
      for (const path of roomOf(messenger, contact).paths) {
        const network = path.network === 'lora' ? 'radio' : path.network
        rows.push(row(network, path.address, '', path.color))
      }
      listed()

      // Places a bridge copies into this channel, each one tap from its own
      // chat again.
      if (contact.places.length > 0) {
        content.appendChild(label('bitchat places in this chat'))
        content.appendChild(
          text(
            style.say(
              'a gateway on the irc server shares messages between this channel and these places.'
            ),
            { color: colors.muted, fontSize: 13, lineHeight: 19 }
          )
        )
        for (const cell of contact.places) {
          const named = messenger.placeName(cell)
          content.appendChild(
            view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
              text(named, { color: colors.geo, fontSize: 14 }),
              text(named === '#' + cell ? '' : '#' + cell, {
                color: colors.muted,
                fontSize: 13,
                flex: 1
              }),
              ...(messenger.relay === null
                ? [link('split off', () => this.ui.actions.unlinkPlace(contact.id, cell))]
                : [])
            ])
          )
        }
        content.appendChild(
          text(style.say('splitting gives a place its own chat. earlier messages stay here.'), {
            color: colors.muted,
            fontSize: 13,
            lineHeight: 19
          })
        )
      }

      if (isPlace(contact)) this._wrote(contact)
      else if (isNear(contact)) {
        if (this.ui.bitchat !== null) nearList(this.ui, content)
      } else if (!isTopic(contact)) this._present(contact)
    } else {
      // First, as it's tried before the rest while they're close by.
      if (closeBy !== null) {
        rows.push(row('bluetooth', style.say(closeBy), 'private', colors.ble))
      }
      if (direct !== null && goesDirect(contact)) {
        rows.push(row('direct', style.say('phone to phone'), ...direct))
      }
      if (contact.bitchat.length > 0) {
        const here = this.ui.isMeshed(contact)
        rows.push(
          row('bitchat', here ? 'close by now' : "when you're close by", 'private', colors.geo)
        )
      }
      for (const node of contact.nodes) {
        const since = messenger.heard.since(node)
        rows.push(
          row(
            'radio',
            node,
            since === Infinity ? 'not heard' : 'heard ' + ago(since),
            colors.lora,
            off({ node })
          )
        )
      }
      for (const key of contact.nostr) {
        const asked = isAskedAt(contact, key)
        const room = contact.saved ? null : contact.room
        rows.push(
          row(
            'nostr',
            shortNpub(key),
            asked && room === null ? 'asked' : 'private',
            colors.nostr,
            asked && room === null && messenger.nostr !== null
              ? link('copy your key', () => this._copyKey())
              : null,
            !asked
              ? null
              : room === null
                ? says('waiting for ' + name + ' to add you', [name])
                : says('to write to ' + name + ', show your name in ' + room, [name, room])
          )
        )
      }
      if (farKeys(contact).length > 0) {
        rows.push(
          row(
            'nostr',
            style.say('to their bitchat' + (contact.bitchat.length > 0 ? ', when apart' : '')),
            'private',
            colors.nostr
          )
        )
      }
      if (contact.fleet !== null) {
        rows.push(
          row(
            'room',
            contact.fleet.slice(0, 12) + '…',
            roomStanding(this.ui, contact),
            colors.accent
          )
        )
      }
      if (contact.machine !== null) {
        const inbox = inboxOf(contact)
        if (inbox !== null) {
          rows.push(row('ntfy', new URL(inbox).host, 'private', colors.ntfy))
        } else {
          const hosts = machineRelays(contact).map((url) => new URL(url).host)
          rows.push(row('nostr', hosts.join(', '), 'private', colors.nostr))
        }
      }
      for (const nick of contact.nicks) {
        // Who a nick is, asked of IRC, and its answer under it.
        const asks = this._editing ? null : link('whois', () => this._ask(nick))
        const said = this._whois.get(nick)
        rows.push(
          row(
            'irc',
            nick,
            this.ui.online(nick) ? 'online' : 'offline',
            colors.irc,
            off({ nick }) ?? asks,
            said === undefined ? null : text(said, { color: colors.soft, fontSize: 14 })
          )
        )
      }
      // Not met in person, there's no log of messages for it to carry.
      if (direct !== null && !goesDirect(contact)) {
        rows.push(row('direct', style.say('for photos and files'), ...direct))
      }
      listed()
      if (contact.machine !== null && contact.saved) {
        for (const part of machineStanding(this.ui, contact)) content.appendChild(part)
        this._pictures(contact)
      }
      if (separable) {
        content.appendChild(
          says(
            messenger.relay === null
              ? '"not them" removes one. earlier messages stay here, and new ones come as a request.'
              : 'to remove one, use your phone.'
          )
        )
      }
      const apart = this._apart(contact, name)
      if (apart !== null) content.appendChild(apart)
      this._places(contact, name, placed)
      for (const nick of contact.nicks) this._radioOf(contact, nick)
      if (contact.fleet !== null) {
        // Only what it can do, and nothing to join it with.
      } else if (contact.machine !== null) {
        this._proofs(contact, name)
      } else {
        if (this._editing && !placed) {
          content.appendChild(label('add another way to reach ' + name, [name]))
          content.appendChild(this._link)
        }
        if (!this._editing) {
          const choices = this._onlyRelay(contact, name)
          if (choices.length > 0) content.appendChild(group(choices))
          this._proofs(contact, name)
        }

        // Found by name, nick or node as you type: a list of everyone
        // wouldn't scale. All there is to do for someone known from a place.
        if (this._editing || placed) {
          content.appendChild(label('same person as…'))
          content.appendChild(this._same)
          content.appendChild(this._matches)
          this._match()
        }
      }
    }

    if (isTopic(contact)) {
      const unfollow = () => this.ui.actions.unfollowTopic(contact.id)
      this._last('unfollow', unfollow)
    }
    if (isNear(contact)) {
      // A linked device leaves it to the phone.
      if (this.ui.linking.role !== 'linked') {
        this._last('turn off', () => this.ui.actions.setBitchat(false))
      }
    } else if (contact.channel) this._leave(contact, name)
    if (contact.fleet !== null) {
      // Where it's controlled: elsewhere it would be back in a moment.
      if (this.ui.linking.role !== 'linked') {
        this._last('remove this room', () => this._remove(contact))
      }
    } else if (!contact.channel) {
      // A person's is with the rest of what's changed about them.
      if (contact.saved && this._editing) {
        this._last('remove from contacts', () => this._save(false))
      }
      if (contact.room !== null && !contact.saved) {
        this._last('mute and delete this chat', () => this._mute(contact))
        content.appendChild(
          says('deletes this chat for good. unmute them in settings › messages › muted.')
        )
      }
    }
  }

  // Someone's card from edge to edge: what they say of themselves or how they were
  // last heard, and for a person when you saved them, whether you two can write
  // privately, and when you met.
  _card(contact: Contact, name: string, network: Marked | null, width: number): void {
    const { ui } = this
    const person = isPerson(contact) && !onlyInPlaces(contact)
    const told = ui.profiling?.from(contact)?.profile ?? null
    const line = [
      ui.reachLine(contact),
      ...(network === null || onlyInPlaces(contact) ? [] : ['on ' + NETWORKS[network]])
    ].join(' · ')
    // What's wrong in a room begins with the name a thing gave itself.
    const wrong = contact.fleet !== null && roomLine(ui, contact).wrong
    const names = [contact.id, contact.room ?? '', wrong ? ui.reachLine(contact) : '']
    this._page.appendChild(
      view({ marginHorizontal: -PAD, marginTop: -PAD }, [
        card(seedOf(contact), width, {
          name,
          facts: [told?.about ?? '', style.say(line, names)],
          picture: ui.picture(contact),
          change: givenKey(contact) === null ? null : this._changes(contact, name),
          mast: contact.machine !== null || contact.fleet !== null,
          known: person ? this._known(contact) : null
        })
      ])
    )
  }

  _known(contact: Contact): Known {
    const { messenger } = this.ui
    const day = (at: number | null) => (at === null || at === 0 ? TICK : shortDay(at))
    return {
      saved: contact.saved ? day(contact.savedAt ?? contact.verified) : null,
      private: bothPrivate(messenger, contact) ? 'yes' : messenger.asked(contact) ? 'asked' : null,
      met: contact.verified === null ? null : day(contact.verified)
    }
  }

  // What takes something away, at the end of the page.
  _last(words: string, onpress: () => void, names: string[] = []): void {
    this._page.appendChild(
      view({ marginTop: 14 }, [group([act(words, onpress, colors.failed, names)])])
    )
  }

  // At the top right: solid while it's pinned to the top of chats. Not for
  // someone known from Bitchat places alone, who has no chat.
  _renderPin(contact: Contact): void {
    clear(this._pin)
    if (contact.channel || onlyInPlaces(contact)) return
    const pinned = this.ui.isPinned(contact)
    const box = {
      width: 44,
      height: 44,
      marginRight: -10,
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer'
    }
    const node = press(view(box, [pushpin(colors.text, 20, pinned)]), () =>
      this._setPinned(contact, !pinned)
    )
    node.icon = 'pin'
    node.pinned = pinned
    this._pin.appendChild(node)
  }

  _setPinned(contact: Contact, on: boolean): void {
    this.ui.pin(contact, on)
    this.render()
  }

  // What this page is opened for most, side by side under the name.
  _first(contact: Contact, name: string): void {
    const { ui } = this
    const { messenger } = ui
    const content = this._page
    const { paper } = traits(seedOf(contact))
    let main: any = null
    const does: [string, () => void][] = []
    const rows: any[] = []
    // Known from Bitchat places alone, there's no writing to them but there.
    if (onlyInPlaces(contact)) {
      const chats = new Set(contact.geo.map((g) => messenger.placeChat(g.cell)))
      for (const chat of chats) {
        if (chat === null) continue
        const called = displayName(chat)
        const open = () => this.ui.goTo(chat)
        // Names of places don't fit beside each other: one under another.
        if (chats.size > 1) rows.push(act('open ' + called, open, colors.accent, [called]))
        else main = action('open ' + called, open, [called], paper)
      }
    } else {
      const open = isTopic(contact) ? 'see its alerts' : contact.fleet !== null ? 'open' : 'message'
      main = action(open, () => this.ui.goTo(contact), [], paper)
    }
    if (this._open(contact)) {
      does.push(['add people', () => this.ui.openChannels({ of: contact.id })])
    }
    // By a room's name is its landscape, so these are here.
    if (contact.channel) {
      const pinned = ui.isPinned(contact)
      does.push([this._editing ? 'done' : 'edit', () => this._edit()])
      does.push([pinned ? 'unpin' : 'pin to top', () => this._setPinned(contact, !pinned)])
    }
    if (!contact.saved && !contact.channel && contact.fleet === null) {
      does.push(['save', () => this._save(true)])
    }
    const connects = this._connects(contact)
    if (connects && messenger.asking(contact) === null && !messenger.asked(contact)) {
      const offering = this._offering === contact.id
      const offer = () => {
        this._offering = offering ? null : contact.id
        this.render()
      }
      does.push(['ask to connect', offer])
    }
    if (rows.length > 0) content.appendChild(group(rows))
    // From edge to edge, right under the card.
    const under = view({ marginHorizontal: -PAD, marginTop: contact.channel ? -PAD : -GAP })
    if (main !== null) under.appendChild(main)
    if (does.length > 0) under.appendChild(splits(does))
    content.appendChild(under)
    if (connects) this._connecting(contact, name)
  }

  // The photos, files and links in the chat with someone, a tap away.
  _shared(contact: Contact): void {
    if (contact.channel || contact.fleet !== null) return
    const { photos, files, links } = sharedWith(this.ui, contact)
    const counts = [counted(photos, 'photo'), counted(files, 'file'), counted(links, 'link')]
    const has = counts.filter((words) => words !== '')
    if (has.length === 0) return
    this._page.appendChild(
      group([
        pathRow('photos, files and links', has.join(' · '), '›', colors.text, () =>
          this.ui.showGallery()
        )
      ])
    )
  }

  // Whether you two tell each other what was read.
  _reads(contact: Contact): void {
    const { reads } = this.ui
    if (reads === null || reads.off || !contact.saved || !isPerson(contact)) return
    // Never by radio or IRC.
    if (contact.nostr.length === 0 && contact.conversations.length === 0) return
    const { on } = reads.with(contact)
    const { name } = this.ui.called(contact)
    const both = on && contact.reads?.theirs?.on === true
    const says = both
      ? 'you both see what was read'
      : on
        ? 'once ' + name + ' has this on too'
        : 'see what was read, once you both have this on'
    this._page.appendChild(
      group([
        pathRow(
          'read marks',
          says,
          on ? 'on' : 'off',
          colors.text,
          () => this.ui.setReadsWith(contact, !on),
          null,
          [name]
        )
      ])
    )
  }

  // How long this chat is kept, and deleting its messages.
  _older(contact: Contact): void {
    if (!isPerson(contact) || onlyInPlaces(contact) || !this.ui.trims) return
    if (this.ui.messenger.isRequest(contact)) return
    const words = { month: 'kept a month', all: 'kept until you delete them' }
    this._page.appendChild(
      group([
        pathRow('older messages', words[this.ui.trimmer!.keptIn(contact)], '›', colors.text, () =>
          this.ui.openKept(contact)
        )
      ])
    )
  }

  // Who's in a channel now, as IRC says.
  _present(contact: Contact): void {
    const content = this._page
    const here = this.ui.presence.inChannel(contact.id)
    const count = here.length === 0 ? 'nobody' : here.length + ' · tap to message'
    content.appendChild(label('here now · ' + count))
    const shown = here.slice(0, HERE)
    content.appendChild(faces(shown.map((p) => personRow(this.ui, p, contactOf(this.ui, p)))))
    if (here.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (here.length - HERE) + ' more: see contacts'), {
          color: colors.muted,
          fontSize: 13
        })
      )
    }
  }

  // Who wrote in a place: nothing names those only reading.
  _wrote(contact: Contact): void {
    const content = this._page
    const wrote = this.ui.messenger.wrote(contact)
    content.appendChild(
      label('wrote here · ' + (wrote.length === 0 ? 'nobody yet' : wrote.length + ' · tap to open'))
    )
    content.appendChild(faces(wrote.slice(0, HERE).map((writer) => writerRow(this.ui, writer))))
    if (wrote.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (wrote.length - HERE) + ' more'), {
          color: colors.muted,
          fontSize: 13
        })
      )
    }
  }

  // Who they are in Bitchat places: each a key of its own, so another place
  // needs joining again. One that turns out to be someone else comes off;
  // on a linked device the phone does that.
  _places(contact: Contact, name: string, placed: boolean): void {
    if (contact.geo.length === 0) return
    const content = this._page
    const { messenger } = this.ui
    const joined = !placed || contact.geo.length > 1
    content.appendChild(label(name + ' in bitchat places', true))
    for (const { cell, key, name: called } of contact.geo) {
      const town = messenger.placeName(cell)
      const line = [
        view({ flex: 1, gap: 2 }, [
          text(called, { color: colors.geo, fontSize: 14, fontWeight: '600' }, 1),
          text(
            town === '#' + cell ? town : town + ' · #' + cell,
            { color: colors.muted, fontSize: 13 },
            1
          )
        ])
      ]
      if (joined && messenger.relay === null) {
        line.push(link('not them', () => this._notThem(contact, key)))
      }
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }, line)
      )
    }
    if (joined) {
      content.appendChild(
        says(
          'bitchat makes everyone new in each place, so join them once per place.' +
            (messenger.relay === null ? '' : ' to remove one, use your phone.')
        )
      )
    }
    if (!placed) return
    const here = contact.geo.some((g) => messenger.placeChat(g.cell) !== null)
    content.appendChild(
      says(
        (here
          ? "you can only write to them in the place's chat, where anyone can read it."
          : "you've left this place, so you can't write to them.") +
          ' know them from somewhere else? join them below.'
      )
    )
  }

  _takeOff(contact: Contact, address: Named): void {
    this.ui.messenger.takeOff(contact, address)
    this.render()
  }

  _notThem(contact: Contact, key: string): void {
    this.ui.messenger.notThem(contact, key)
    this.render()
  }

  // Whether someone known only from IRC or the radio can be asked to connect
  // on ekho.
  _connects(contact: Contact): boolean {
    return this.ui.setup.nostr && this.ui.messenger.canConnect(contact)
  }

  // Asking them to connect, once that's opened; that they were asked; or
  // saying yes to them.
  _connecting(contact: Contact, name: string): void {
    const { messenger } = this.ui
    const content = this._page
    // As shown: a tap says yes only to what they could read.
    const ask = messenger.asking(contact)
    const connect = () => {
      this._offering = null
      messenger.connect(contact, ask)
      this.render()
    }
    const card = (title: string, words: string, names: string[], does: any) =>
      content.appendChild(
        view({ ...style.panel(), gap: 8 }, [
          text(style.say(title, [name]), { color: colors.text, fontSize: 17, fontWeight: '600' }),
          text(style.say(words, names), { color: colors.soft, fontSize: 15, lineHeight: 21 }),
          does
        ])
      )
    if (ask !== null) {
      card(
        name + ' wants to connect on ekho',
        whatConnects(messenger, ask),
        namesIn(messenger, ask),
        button('connect on ekho', connect, primary())
      )
    } else if (messenger.asked(contact)) {
      card(
        'you asked ' + name + ' to connect',
        'waiting for them to accept.',
        [],
        link('ask again', connect)
      )
    } else if (this._offering === contact.id) {
      card(
        'talk privately with ' + name,
        'sends a short message. if they accept, ' + whyConnect(contact) + PROFILES,
        [name],
        button('ask to connect', connect, primary())
      )
    }
  }

  // How Bluetooth stands with someone met in person, the only people it
  // reaches; null where it never could. A linked device goes by its phone's.
  _closeBy(contact: Contact): string | null {
    if (!contact.saved || contact.conversations.length === 0) return null
    const { nearby, setup, linking } = this.ui
    const now = this.ui.closeBy().includes(contact)
    if (linking.role === 'linked') {
      // Last said by the phone: true now only while it's there to say.
      const known = now && linking.online
      return known ? 'close to your phone now' : 'through your phone'
    }
    if (nearby === null) return null
    if (!setup.bluetooth) return 'off in settings'
    if (nearby.radio === 'unsupported') return "this device can't"
    return now ? 'close by now' : (this.ui.bluetoothProblem() ?? "when you're close by")
  }

  // Someone reached only near you, with Bitchat: how to go on once apart.
  _apart(contact: Contact, name: string): any {
    const others = waysTo(contact).some((via) => via !== 'bitchat')
    if (contact.bitchat.length === 0 || others || this._editing) return null
    if (!this.ui.setup.nostr || (contact.saved && contact.far.some((f) => f.key !== null))) {
      return null
    }
    const saves = contact.saved ? '' : `save ${name} here, and `
    const says = `to write when you're apart, ${saves}ask them to favourite you in bitchat while you're close by.`
    return text(style.say(says, [name]), { color: colors.muted, fontSize: 13, lineHeight: 19 })
  }

  // Connecting directly over the internet, once they say yes too: how it
  // stands, turning it on or off, and what it means.
  _direct(contact: Contact, name: string): [string, string, any, any] {
    const { messenger, direct } = this.ui
    const at = standing(contact)
    const on = contact.direct?.on === true
    const connected = messenger.across.has(contact.id)
    const reach = direct?.reach(contact.id) ?? null
    const seen = at === 'asked' ? 'asked' : on && connected ? 'connected now' : ''
    const set = () => messenger.setDirect(contact, !on)
    // Asked and not answered, it's neither on nor off: called back, or allowed.
    const end =
      at === 'asked'
        ? link('cancel', set)
        : at === 'asks'
          ? link('allow', set, { color: colors.accent })
          : toggleButton(on, set)
    const words = says(directly(contact, name, { connected, reach }), [name])
    // With no way to ask them yet.
    const stuck = at === 'asked' && contact.direct!.sent === 0 && !this.ui.setup.nostr
    const under = stuck ? view({ gap: 10 }, [words, nostrFix(this.ui)]) : words
    return [seen, colors.ble, end, under]
  }

  // Keeping your messages to a relay of your own, or the one they ask for:
  // offered only where there is one, never for the public ones.
  _onlyRelay(contact: Contact, name: string): any[] {
    const { messenger, setup } = this.ui
    if (!contact.saved || contact.nostr.length === 0 || isAsked(contact)) return []
    const state = contact.onlyRelay
    const chosen = state?.on === true ? state.url : null
    // Set on the phone, which has the relays.
    if (messenger.relay !== null) {
      if (chosen === null) return []
      const words = 'your messages use only ' + hostOf(chosen) + ', set on your phone.'
      return [view({ paddingVertical: 12 }, [says(words)])]
    }
    const urls = new Set(setup.relays.filter((url) => !SUGGESTED_RELAYS.includes(url)))
    if (chosen !== null) urls.add(chosen)
    if (relayStanding(contact) === 'asks') urls.add(state!.theirs!.url!)
    return [...urls].map((url) => {
      const on = url === chosen
      const up = messenger.nostr?.up(url) === true
      return bare(
        switchRow(
          'use only ' + hostOf(url),
          onlyThis(contact, name, url, up),
          on,
          () => messenger.setOnlyRelay(contact, on ? null : url),
          [name, hostOf(url)]
        )
      )
    })
  }

  // Pictures from a machine on relays: off until you pick the one relay they
  // come through. Set on the phone, which has the relays.
  _pictures(contact: Contact): void {
    const { messenger, setup } = this.ui
    const relays = pictureRelays(contact, setup.relays)
    if (relays.length === 0 || messenger.relay !== null || !setup.nostr) return
    const now = picturesThrough(contact, setup.relays)
    const choose = (url: string | null) => {
      this._choosing = false
      messenger.setPictures(contact, url)
    }
    const tap = () => {
      if (now !== null) return choose(null)
      this._choosing = !this._choosing
      this.ui.schedule()
    }
    const about = now === null ? '' : 'through ' + hostOf(now)
    this._page.appendChild(
      group([
        pathRow('pictures', about, now === null ? 'off' : 'on', colors.text, tap, null, [
          ...(now === null ? [] : [hostOf(now)])
        ])
      ])
    )
    if (now !== null || !this._choosing) return
    this._page.appendChild(
      says('pick a relay for them. it keeps them, locked, for as long as it chooses.')
    )
    // Yours first: the public ones are everyone's.
    const isPublic = (url: string) => SUGGESTED_RELAYS.includes(url)
    const sorted = [...relays.filter((r) => !isPublic(r)), ...relays.filter(isPublic)]
    this._page.appendChild(
      view(
        { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        sorted.map((url) =>
          button(hostOf(url) + (isPublic(url) ? ' · public' : ''), () => choose(url), {
            ...chip(colors.text),
            exact: true
          })
        )
      )
    )
  }

  // People matching what's typed in "same person as", nearest name first.
  _match(): void {
    clear(this._matches)
    const contact = this._for
    const typed = this._same.value.trim().toLowerCase()
    if (contact === null || typed === '') return
    const found = this._others(contact, typed)
    if (found.length === 0) {
      this._matches.appendChild(
        text(style.say('nobody by that name'), { color: colors.muted, fontSize: 13 })
      )
    }
    for (const { name, open } of found) {
      this._matches.appendChild(
        button(
          name,
          () => {
            this._same.value = ''
            this.ui.messenger.join(contact, open())
          },
          { ...chip(colors.soft), exact: true }
        )
      )
    }
  }

  // Everyone else who could be them: people with a contact, then those seen
  // on IRC, the radio or a Bitchat place with none yet, who get one when
  // picked.
  _others(contact: Contact, typed: string): { name: string; open: () => Contact }[] {
    const { messenger, presence } = this.ui
    const known = sameAs(messenger.contacts.all(), contact, typed)
    const has = (names: string[]) => names.some((n) => n.toLowerCase().includes(typed))
    const seen = presence
      .people()
      .filter((p) => contactOf(this.ui, p) === null)
      .filter((p) => has([p.name, ...p.nicks.map((n) => n.nick), ...p.nodes.map((n) => n.id)]))
    const wrote = messenger.wrote().filter(({ who, msg }) => {
      return messenger.sender(msg) === null && messenger.canOpen(msg) && has([who.name])
    })
    return [
      ...known.map((c) => ({ name: displayName(c), open: () => c })),
      ...seen.map((p) => ({ name: strangerName(p), open: () => addPerson(this.ui, p) })),
      ...wrote.map(({ who, msg }) => ({ name: who.name, open: () => messenger.placePerson(msg) }))
    ].slice(0, MATCHES)
  }

  // Whose page it is was joined into someone else: theirs now, and what was
  // being typed with it.
  joined(from: string, to: string): void {
    if (this._for?.id === from) this._for = this.ui.messenger.contacts.get(to)
  }

  // Off this page with it open for changes: a name typed is kept, and it's
  // closed next time.
  left(): void {
    this.pick.error = null
    if (!this._editing) return
    this._editing = false
    // Gone, if removed or joined to someone else meanwhile.
    const contact = this.ui.messenger.contacts.get(this._for!.id)
    if (contact !== null) this._rename(contact)
  }

  // As typed, if it was: a join or another device may have named them since.
  _rename(contact: Contact): void {
    const alias = this._alias.value.trim()
    if (alias !== this._named) this.ui.messenger.rename(contact, alias === '' ? null : alias)
  }

  // Edit, or done: done saves the name as typed; a machine's emptied stays.
  _edit(): void {
    if (this._editing) {
      this._rename(this.ui.selected!)
    } else {
      this._named = this._alias.value = named(this.ui.selected!)
    }
    this._editing = !this._editing
    this.render()
  }

  // A room, its chat with it: nothing in it is stopped or changed.
  _remove(contact: Contact): void {
    this.ui.open('chats')
    this.ui.messenger.forget(contact)
    this.ui.render()
  }

  // Into the user's contacts, or out: the conversation stays.
  _save(saved: boolean): void {
    this.ui.messenger.save(this.ui.selected!, saved)
    this.render()
  }

  _copyKey(): void {
    Clipboard.setString(npub(this.ui.swapKey()!))
  }

  _linkAddress(): void {
    const value = this._link.value.trim()
    if (value === '' || this.ui.selected === null) return
    if (parseLink(value) !== null) {
      this._link.value = ''
      return this.ui.openLink(value, this.ui.selected)
    }
    const key = toKey(value)
    const address =
      key !== null
        ? { nostr: key }
        : value.startsWith('!')
          ? { node: value.toLowerCase() }
          : { nick: value }
    const { messenger } = this.ui
    this._link.value = ''
    // Keys are added on the phone, and never your own.
    if (key !== null && (messenger.relay !== null || key === this.ui.swapKey())) {
      return this.ui.openSwap(value)
    }
    // Linking an address someone else holds joins the two into this one.
    const held = key === null || messenger.contacts.byNostr(key) !== null
    const contact = held
      ? messenger.link(this.ui.selected, address)
      : messenger.addKey(this.ui.selected, key)
    this.ui.selected = contact
    this.render()
  }
}

// Connecting saves each in the other's contacts, who get each other's.
const PROFILES = " you'll see each other's profile."

// What two people gain by connecting, over the way they talk now. A chat by
// radio can be private already, so it isn't said to become so.
export function whyConnect(contact: Contact): string {
  return contact.nodes.length > 0
    ? 'you can chat privately over the internet too.'
    : 'new messages are private.'
}

// What saying yes to being asked does, and what to be sure of first.
export function whatConnects(messenger: Messenger, ask: Message): string {
  const holder = messenger.askedAs(ask)
  if (holder !== null) {
    return (
      'they say they are ' +
      displayName(holder) +
      ', ' +
      knownFrom(holder) +
      ". connect only if you're sure, as it joins the two chats."
    )
  }
  return (
    whyConnect(messenger.contacts.get(ask.contact)!) +
    PROFILES +
    " anyone can use a nick or a radio name, so check it's them."
  )
}

// Who `whatConnects` names.
export function namesIn(messenger: Messenger, ask: Message): string[] {
  const holder = messenger.askedAs(ask)
  return holder === null ? [] : [displayName(holder)]
}

// One of the things to do under the name: an icon and a word, as wide as the
// others beside it. `main`: what most come here for.
// Your name for them, or a machine's own, as its field has it.
function named({ machine, name, alias }: Contact): string {
  return (machine === null ? alias : name) ?? ''
}

// Something to do as a row of its own in a group.
function act(words: string, onpress: () => void, color: string, names: string[] = []): any {
  return press(
    view({ paddingVertical: 14, cursor: 'pointer' }, [
      text(style.say(words, names), { color, fontSize: 17 })
    ]),
    onpress
  )
}

// `3 photos`, or nothing for none.
function counted({ length }: unknown[], one: string): string {
  return length === 0 ? '' : length + ' ' + one + (length === 1 ? '' : 's')
}

// A switch in a group, which has the box around it.
function bare(row: any): any {
  row.style = { ...row.style, borderWidth: 0, borderRadius: 0, padding: 0, paddingVertical: 12 }
  return row
}

function says(words: string, names: string[] = []): any {
  return text(style.say(words, names), { color: colors.muted, fontSize: 13, lineHeight: 19 })
}

// The choices of what notifies you.
const NOTIFY: Record<Notify, string> = {
  all: 'every message',
  names: 'only my name',
  none: 'nothing'
}

const PROOF_NAMES: Record<string, string> = {
  nostr: 'nostr',
  ble: 'phone',
  log: 'chat',
  machine: 'key'
}

// Each proof's colour key, read when drawn so a theme change shows.
const PROOF_COLORS: Record<string, 'nostr' | 'ble' | 'ntfy'> = {
  nostr: 'nostr',
  ble: 'ble',
  log: 'ble',
  machine: 'ntfy'
}

// Whether you two can write privately, both ways: met, or a private message
// has come from them or reached them. A key of theirs alone says nothing of
// whether they have yours.
function bothPrivate(messenger: Messenger, contact: Contact): boolean {
  if (contact.verified !== null) return true
  if (!hasPrivateWay(contact)) return false
  return messenger
    .thread(contact)
    .some(
      ({ via, state }) => PRIVATE.includes(via) && (state === 'received' || state === 'delivered')
    )
}

// `12 Aug`, as written on a card, with the year once it's another.
function shortDay(at: number): string {
  return date(at, Date.now())
}

function shortKey(key: string): string {
  return key.slice(0, 4) + '…' + key.slice(-4)
}

// Someone seen and not opened yet, with where: two can share a name.
function strangerName(person: Person): string {
  return person.nicks[0]?.nick ?? person.name + ' · radio'
}

// Other people whose name, nick or node has `typed` in it: names that start
// with it first, at most eight.
export function sameAs(all: Contact[], contact: Contact, typed: string): Contact[] {
  const names = (c: Contact) =>
    [displayName(c), c.name, ...c.nicks, ...c.nodes, ...c.geo.map((g) => g.name)].map((n) =>
      n.toLowerCase()
    )
  return all
    .filter(
      (c) =>
        c !== contact &&
        !c.channel &&
        c.machine === null &&
        c.fleet === null &&
        names(c).some((n) => n.includes(typed))
    )
    .sort(
      (a, b) =>
        Number(names(b).some((n) => n.startsWith(typed))) -
        Number(names(a).some((n) => n.startsWith(typed)))
    )
    .slice(0, MATCHES)
}

export function hostOf(url: string): string {
  return url.replace(/^wss:\/\//, '')
}

// What saying yes to someone's relay does.
export const RELAY_SEES =
  "only this relay sees when you write to each other, never what you say. it also sees your internet address. if you can't reach it, messages wait."

// How keeping to one relay stands with someone, under its switch.
export function onlyThis(contact: Contact, name: string, url: string, up: boolean): string {
  const at = relayStanding(contact)
  const { on = false, url: chosen = null, sent = 0, theirs = null } = contact.onlyRelay ?? {}
  if (!on || chosen !== url) {
    const asks = at === 'asks' && theirs!.url === url
    return asks
      ? name + ' wants to. ' + RELAY_SEES
      : "public relays won't see when you write to each other. " + name + ' has to agree too.'
  }
  const wait = ' until then, messages use every relay.'
  if (at === 'only') {
    return up
      ? 'on for both of you.' +
          (ownRelay(contact) === null ? '' : ' photos and files go through it too.')
      : "can't reach it now, so messages wait. turn this off to use your other relays."
  }
  if (at === 'trying') {
    return up
      ? 'waiting for ' + name + "'s phone to reach it." + wait
      : "can't reach it yet." + wait
  }
  return sent === 0
    ? name + " hasn't been asked yet: no relay is connected." + wait
    : 'asked. waiting for ' + name + ' to accept.' + wait
}

// Whether someone can be connected to directly, once both say yes.
function canDirect(contact: Contact): boolean {
  return contact.saved && contact.nostr.length + contact.ble.length > 0
}

// Whether messages go that way too, before the radio and Nostr: they have a
// log, as someone added in person does.
function goesDirect(contact: Contact): boolean {
  return canDirect(contact) && contact.conversations.length > 0
}

// What a direct connection is and what it shows, before either says yes.
export const EACH =
  "straight to each other over the internet, while you both have ekho open. you'll see each other's internet address."

// How it stands with someone, in the list of how they're reached.
export function directly(
  contact: Contact,
  name: string,
  now: { connected: boolean; reach: Reach | null }
): string {
  const at = standing(contact)
  if (at === 'asks') return name + ' wants to. ' + EACH
  if (at === 'off') return EACH + ' ' + name + ' has to agree too.'
  if (at === 'asked') {
    const { sent, seen, said } = contact.direct!
    if (sent === 0) return name + " hasn't been asked yet."
    return seen >= said.at
      ? 'waiting for ' + name + ' to accept.'
      : name + " hasn't got it yet. they need to open ekho and have you in their contacts."
  }
  if (now.connected) return 'connected straight to each other.'
  if (now.reach === 'blocked') {
    return "couldn't connect between your networks. try wi-fi on either phone."
  }
  return now.reach === 'away'
    ? 'connects once ' + name + ' opens ekho.'
    : 'connects when you chat and both have ekho open.'
}

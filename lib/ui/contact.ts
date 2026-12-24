import type Ui from './index.ts'
import { standing as machineStanding } from './machines.ts'
import { standing as roomStanding, roomLine } from './controls.ts'
import {
  canTakeOff,
  displayName,
  hasPrivateWay,
  inboxOf,
  knownFrom,
  machineRelays,
  onlyInPlaces,
  type Named
} from '../contacts.ts'
import { givenKey } from '../profiling.ts'
import type { Contact, Message, Notify } from '../types.ts'
import { isPlace, isTopic } from '../messenger.ts'
import type Messenger from '../messenger.ts'
import type { Person } from '../presence.ts'
import { NETWORKS } from '../networks.ts'
import { networkMark } from './icons.ts'
import { personRow, writerRow, contactOf, addPerson } from './people.ts'
import { roomOf } from './room.ts'
import PicturePick from './picture.ts'
import { switchRow } from './radio.ts'
import { standing } from '../agreements.ts'
import { standing as relayStanding } from '../only-relay.ts'
import { SUGGESTED_RELAYS } from '../setup.ts'
import { whoisText } from './whois.ts'
import { toKey, shortNpub } from '../npub.ts'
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
  detach,
  label,
  ago,
  back,
  link,
  press,
  avatar,
  topBar,
  titled,
  barButton,
  dayLabel,
  date
} from './kit.ts'
import style from './style.ts'

// People listed under a channel; the contacts tab has everyone.
const HERE = 40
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

  _back: any
  _crumb: any
  _where: any
  _body: any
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
  _editButton: any
  _editing: boolean
  // Taking a channel off the radio: whose, how far, and why it couldn't be.
  _leaving: { of: string; busy: boolean; error: string | null } | null
  // Whois answers asked from here, by nick: shown under their IRC rows.
  _whois: Map<string, string>

  // `side`: shown beside a conversation on a desktop, closed with ×.
  constructor(ui: Ui, opts: { side?: boolean } = {}) {
    this.ui = ui
    this._editing = false
    this._leaving = null
    this._whois = new Map()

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
    this._where = text(style.path('~/contacts/'), {
      color: colors.muted,
      fontSize: 18,
      fontWeight: 'bold'
    })
    // Narrow beside a conversation: the name alone, cut short to fit.
    if (opts.side) this._where.style = { display: 'none' }
    this._crumb = text(
      '',
      { color: colors.text, fontSize: 18, fontWeight: 'bold', flexShrink: 1 },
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
      says('everyone following it gets this, and the server can read it.'),
      button('post', () => this._publish(), primary())
    ])

    this._body = scroll({ padding: 18, gap: 14 })
    this._editButton = view({})

    this.root = view({ flex: 1 }, [
      topBar([
        this._back,
        titled(view({ flexDirection: 'row' }, [this._where, this._crumb])),
        this._editButton
      ]),
      this._body,
      this.pick.root
    ])
  }

  // Who a picture reaches with a path off. Bluetooth links are only ever to
  // people you saved.
  _limits(only = 'it only reaches'): string {
    const { nostr, bluetooth } = this.ui.setup
    if (nostr) return ''
    return bluetooth
      ? ' nostr is off, so ' + only + ' people you saved, close by over bluetooth.'
      : ' nostr and bluetooth are off, so nothing goes out until you turn one on.'
  }

  // Null, or why it couldn't be: the radio may have lost the channel since.
  _share(contact: Contact, picture: Uint8Array | null): string | null {
    if (!this.ui.sharing!.has(contact.id)) {
      return "this channel isn't a private one on your radio now"
    }
    this.ui.sharing!.setPicture(contact.id, picture)
    return null
  }

  // A channel's picture, for everyone in it: who set it, and setting it.
  // Only where its key keeps others out; a linked device leaves that to the
  // phone.
  _picture(contact: Contact, name: string): void {
    const content = this._body.content
    const { sharing, messenger } = this.ui
    const set = this.ui.profiling?.roomSetBy(contact) ?? null
    if (set !== null) {
      const by = messenger.contacts.byNostr(set.by)
      const who =
        set.by === (messenger.phone ?? messenger.mine.nostr) || set.by === sharing?.rooms.publicKey
          ? 'you'
          : by?.saved
            ? displayName(by)
            : 'someone in this channel'
      content.appendChild(
        text(
          style.say('picture set by ' + who + ' · ' + dayLabel(set.at, messenger.now()), [who]),
          {
            color: colors.muted,
            fontSize: 11
          }
        )
      )
    }
    if (this.pick.error !== null) {
      content.appendChild(text(style.say(this.pick.error), { color: colors.failed, fontSize: 11 }))
    }
    if (!sharing?.has(contact.id)) return

    const note = 'everyone in ' + name + ' who uses ekho will see it'
    content.appendChild(
      this._pictureLinks(contact, set !== null, note, () => this._share(contact, null))
    )
    content.appendChild(
      text(
        style.say(
          'everyone in this channel who uses ekho sees it, and can change it.' + this._limits()
        ),
        {
          color: colors.muted,
          fontSize: 11,
          lineHeight: 16
        }
      )
    )
  }

  _pictureLinks(contact: Contact, set: boolean, note: string, remove: () => void): any {
    const open = () => {
      this._picking = contact
      this.pick.note = note
      this.pick.open()
    }
    return view({ flexDirection: 'row', gap: 16 }, [
      link(set ? 'change picture' : 'add picture', open),
      ...(set ? [link('remove', remove)] : [])
    ])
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

  // Giving a machine, a topic or a room to control a picture; a linked device leaves that to the
  // phone.
  _givePicture(contact: Contact): void {
    const { profiling, linking } = this.ui
    if (profiling === null || !profiling.has(contact) || linking.role === 'linked') return
    const content = this._body.content
    if (this.pick.error !== null) {
      content.appendChild(text(style.say(this.pick.error), { color: colors.failed, fontSize: 11 }))
    }
    const set = (profiling.given(contact)?.picture ?? null) !== null
    content.appendChild(
      this._pictureLinks(contact, set, 'only you will see it', () => this._give(contact, null))
    )
  }

  // Who else in a private channel uses ekho, as their cards say, each a tap
  // from a private chat; and whether they see you.
  _members(contact: Contact): void {
    const { sharing, messenger, profiling } = this.ui
    if (!sharing?.has(contact.id) || profiling === null) return
    const content = this._body.content
    const members = sharing.members(contact.id)
    const count =
      members.length === 0
        ? 'nobody yet'
        : members.length + (this.ui.setup.nostr ? ' · tap to message' : '')
    content.appendChild(label('on ekho in this channel · ' + count))
    for (const member of members.slice(0, HERE)) {
      const held = messenger.contacts.byNostr(member.key)
      const saved = held?.saved ? held : null
      const sender = 'nostr:' + member.key
      const muted = saved === null && messenger.muted().some((s) => s.key === sender)
      const called = saved ? displayName(saved) : member.name || shortNpub(member.key)
      const face = saved
        ? this.ui.face(saved)
        : avatar('key:' + member.key, 38, { picture: profiling.member(member), name: called })
      content.appendChild(
        press(
          view({ flexDirection: 'row', gap: 12, paddingVertical: 8, cursor: 'pointer' }, [
            face,
            view({ flex: 1, gap: 3 }, [
              text(called, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
              text(
                style.say(
                  saved
                    ? 'in your contacts'
                    : muted
                      ? 'muted · tap to unmute'
                      : 'not in your contacts'
                ),
                {
                  color: colors.muted,
                  fontSize: 11
                }
              )
            ])
          ]),
          () => {
            if (muted) messenger.unmute(sender)
            else this.ui.select(messenger.addRoommate(member.key)!)
          }
        )
      )
    }
    if (members.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (members.length - HERE) + ' more'), {
          color: colors.muted,
          fontSize: 11
        })
      )
    }

    const mine = profiling.profiles.mine
    if (mine === null || (mine.name === '' && mine.picture === null)) {
      content.appendChild(link('add your name and picture', () => this.ui.open('profile')))
      content.appendChild(
        text(style.say('so people in this channel who use ekho can see who you are.'), {
          color: colors.muted,
          fontSize: 11,
          lineHeight: 16
        })
      )
      return
    }
    const on = sharing.shows(contact.id)
    content.appendChild(
      switchRow(
        'show my name and picture here',
        on
          ? 'people in this channel who use ekho see them.' + this._limits('they only reach')
          : 'nobody in this channel sees them, unless you saved them.',
        on,
        () => {
          sharing.show(contact.id, !on)
          this.ui.schedule()
        }
      )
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

  _invite(contact: Contact): void {
    const index = this._slot(contact)
    if (index === null || !this.ui.messenger.radio!.channels!.get(index)?.name) return
    this._body.content.appendChild(
      button('+ add people', () => this.ui.openChannels({ of: contact.id }), chip(colors.accent))
    )
  }

  // Off your radio, after a second tap: with nobody else in it, its key is
  // gone for good.
  _leave(contact: Contact, name: string): void {
    const index = this._slot(contact)
    if (index === null) return
    const { content } = this._body
    const leaving = this._leaving?.of === contact.id ? this._leaving : null
    const step = (next: ContactScreen['_leaving']) => {
      this._leaving = next
      this.ui.render()
    }
    if (leaving === null) {
      const ask = () => step({ of: contact.id, busy: false, error: null })
      content.appendChild(button('leave ' + name, ask, { ...chip(colors.failed), names: [name] }))
      return
    }
    if (leaving.busy) {
      content.appendChild(says('taking it off your radio…'))
      return
    }
    content.appendChild(
      says(
        "this takes the channel off your radio. others aren't told, and may see your name in it for a while. to come back, someone in it has to send it to you again."
      )
    )
    if (leaving.error !== null) {
      content.appendChild(text(style.say(leaving.error), { color: colors.failed, fontSize: 11 }))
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
    const content = this._body.content
    const now = messenger.notifies(contact)
    const choices: Notify[] = isTopic(contact) ? ['all', 'none'] : ['all', 'names', 'none']
    content.appendChild(label('notify me about'))
    content.appendChild(
      view(
        { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        choices.map((choice) =>
          button(
            NOTIFY[choice].name,
            () => {
              messenger.setNotify(contact, choice)
              this.render()
            },
            choice === now ? primary() : chip(colors.muted)
          )
        )
      )
    )
    content.appendChild(says(NOTIFY[now].what))
  }

  // Writing to a topic, here rather than under its alerts: it's seldom done,
  // and nobody's there to talk to. What's drawn so far goes above it.
  _posting(content: any): void {
    if (this._poster.parent === null) return content.appendChild(this._poster)
    const above = content.children.filter((node: any) => node !== this._poster)
    above.forEach((node: any, i: number) => content.insertChild(node, i))
  }

  // Words shared from another app, to post once they're looked over.
  write(contact: Contact, words: string): void {
    this._for = contact
    this._post.value = words
  }

  _publish(): void {
    const contact = this.ui.selected!
    const words = this._post.value.trim()
    if (words === '') return
    this._post.value = ''
    this.ui.messenger.send(contact, words)
    // Back to its alerts, where it says how it went.
    this.ui.select(contact)
  }

  _mute(contact: Contact): void {
    this.ui.messenger.muteRoommate(contact)
    this.ui.show('chats')
  }

  _ask(nick: string): void {
    const asking = this.ui.whois(nick, (info) => {
      this._whois.set(nick, whoisText(nick, info))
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
    const { content } = this._body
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
      button(
        'add radio ' + radio.id,
        () => {
          messenger.addRadio(contact, radio.id)
          this.render()
        },
        chip(colors.lora)
      )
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
    const { content } = this._body
    if (found.name !== '' && found.name !== name) {
      content.appendChild(
        text(style.say('their name: ' + found.name, [found.name]), {
          color: colors.muted,
          fontSize: 11
        })
      )
    }
    if (found.about !== '') {
      content.appendChild(text(found.about, { color: colors.text, fontSize: 13 }))
    }
    content.appendChild(
      text(
        style.say(
          'from their public profile · ' + dayLabel(found.at * 1000, this.ui.messenger.now())
        ),
        {
          color: colors.muted,
          fontSize: 11
        }
      )
    )
  }

  // The keys got from meeting them, or from adding a machine: a plain list.
  // Nothing for anyone else, as having none is nothing against them.
  _proofs(contact: Contact, name: string): void {
    const content = this._body.content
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
            fontSize: 12,
            fontWeight: 'bold',
            width: 44
          }),
          view({ flex: 1, gap: 2 }, [
            text(
              proof.path === 'nostr' || proof.path === 'machine'
                ? shortNpub(proof.key)
                : shortKey(proof.key),
              {
                color: colors.text,
                fontSize: 12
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
                fontSize: 11
              }
            )
          ])
        ])
      )
    }
    if (contact.machine !== null) return
    content.appendChild(
      text(style.label('ekho knows their messages by these.').words, {
        color: colors.muted,
        fontSize: 11
      })
    )
    // Their IRC login: no check, only a warning when it's someone else's.
    for (const login of contact.logins) {
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 4 }, [
          text(style.say('irc'), {
            color: colors.irc,
            fontSize: 12,
            fontWeight: 'bold',
            width: 44
          }),
          view({ flex: 1, gap: 2 }, [
            text(login.account + ' on ' + login.server, { color: colors.text, fontSize: 12 }),
            text(style.say('their usual login'), {
              color: colors.muted,
              fontSize: 11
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
    this._where.text = style.path(
      isTopic(contact) ? '~/ntfy/' : contact.channel ? '~/channels/' : '~/contacts/'
    )

    clear(this._editButton)
    const edit = contact.machine === null ? 'edit' : 'rename'
    this._editButton.appendChild(barButton(this._editing ? 'done' : edit, () => this._edit()))

    detach(this._alias)
    detach(this._link)
    detach(this._same)
    detach(this._matches)
    if (this._for !== contact) {
      this._same.value = ''
      this.pick.error = null
    }
    // By id: a linked device gets each contact anew from the phone.
    if (this._for?.id !== contact.id) this._post.value = ''
    this._for = contact
    const content = this._body.content
    if (!isTopic(contact) || this.pick.cropping) detach(this._poster)
    for (const node of [...content.children]) if (node !== this._poster) node.destroy()
    // Picked for a channel, and another's details opened meanwhile.
    if (this.pick.cropping && this._picking !== contact) this.pick.cancel()
    if (this.pick.show(this._body)) return

    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 14 }, [
        this.ui.face(contact, 52),
        view({ flex: 1, gap: 4 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            view({ flexShrink: 1 }, [
              text(name, { color: colors.text, fontSize: 17, fontWeight: 'bold' })
            ]),
            ...(network === null ? [] : [networkMark(network)])
          ]),
          text(
            style.say(
              contact.channel
                ? roomOf(messenger, contact).info
                : [
                    this.ui.reachLine(contact),
                    // What the icon means, in words.
                    ...(network === null || onlyInPlaces(contact)
                      ? []
                      : ['on ' + NETWORKS[network]]),
                    known(contact),
                    ...added(contact, messenger.now())
                  ].join(' · '),
              // What's wrong in a room begins with the name a thing gave itself.
              [
                contact.id,
                contact.room ?? '',
                contact.fleet !== null && roomLine(this.ui, contact).wrong
                  ? this.ui.reachLine(contact)
                  : ''
              ]
            ),
            { color: colors.muted, fontSize: 11 }
          )
        ])
      ])
    )

    this._first(contact)

    if (givenKey(contact) !== null) this._givePicture(contact)
    else if (contact.channel) this._picture(contact, name)
    if (contact.channel) {
      this._members(contact)
      this._invite(contact)
      this._notify(contact)
    }
    if (isTopic(contact)) this._posting(content)

    // What they say about themselves, to saved contacts, and where it came
    // from: a picture from someone you haven't met could be anyone's.
    const told = contact.channel ? null : (this.ui.profiling?.from(contact) ?? null)
    if (told !== null) {
      const { profile, via } = told
      if (profile.name !== '' && profile.name !== name) {
        content.appendChild(
          text(style.say('their name: ' + profile.name, [profile.name]), {
            color: colors.muted,
            fontSize: 11
          })
        )
      }
      if (profile.about !== '') {
        content.appendChild(text(profile.about, { color: colors.text, fontSize: 13 }))
      }
      content.appendChild(
        text(
          style.say(
            'profile ' +
              (via === 'phone' ? 'from their phone' : 'from them over nostr') +
              ' · ' +
              dayLabel(profile.v, messenger.now())
          ),
          { color: colors.muted, fontSize: 11 }
        )
      )
    } else this._public(contact, name)

    if (this._editing) {
      // A machine has one name, yours to change; a person's own stays theirs.
      const machine = contact.machine !== null
      this._alias.placeholder = style.say(machine ? 'name' : 'alias, optional')
      this._alias.value = (machine ? contact.name : contact.alias) ?? ''
      content.appendChild(label((machine ? 'name' : 'alias') + ' · press done to save'))
      content.appendChild(this._alias)
    }

    // Known from Bitchat places alone, there's no writing to them but there.
    const placed = onlyInPlaces(contact)
    // In order only where there's more than one.
    const ways = contact.channel
      ? roomOf(messenger, contact).paths.length
      : contact.nodes.length +
        contact.nostr.length +
        contact.nicks.length +
        (contact.fleet === null ? 0 : 1) +
        (contact.machine === null ? 0 : 1)
    if (!placed && ways > 0) {
      const first = ways > 1 ? ' · first that works' : ''
      content.appendChild(label('how ekho reaches ' + name + first, [name]))
    }

    let order = 1
    // With something to tap, that and how it stands go under the address,
    // which a narrow phone would have no room for beside them.
    const row = (
      network: string,
      address: string,
      seen: string,
      color: string,
      end: any = null
    ) => {
      const stands = text(style.say(seen), {
        color: colors.muted,
        fontSize: 11,
        flex: end === null ? 0 : 1
      })
      const line = view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        ...(ways > 1 ? [text(String(order++), { color: colors.muted, fontSize: 12 })] : []),
        text(style.say(network), { color, fontSize: 12, fontWeight: 'bold', width: 56 }),
        text(address, { color: colors.text, fontSize: 12, flex: 1 }, 1),
        ...(end === null ? [stands] : [])
      ])
      const under = { flexDirection: 'row', alignItems: 'center', gap: 10 }
      return view(
        { padding: 12, borderWidth: 1, borderColor: colors.line, borderRadius: style.corner.panel },
        [line, ...(end === null ? [] : [view(under, [stands, end])])]
      )
    }
    // Joined by mistake: taken off again, on the phone if that's linked.
    const separable = canTakeOff(contact) && contact.nodes.length + contact.nicks.length > 0
    const off = (address: Named) =>
      separable && messenger.relay === null
        ? link('not them', () => this._takeOff(contact, address))
        : null

    if (contact.channel) {
      for (const path of roomOf(messenger, contact).paths) {
        const network = path.network === 'lora' ? 'radio' : path.network
        content.appendChild(row(network, path.address, '', path.color))
      }

      // Places a bridge copies into this channel, each one tap from its own
      // chat again.
      if (contact.places.length > 0) {
        content.appendChild(label('bitchat places in this chat'))
        content.appendChild(
          text(
            style.say(
              'a gateway, a bot on the irc server, passes messages between these places and this channel, so you see each one once. what you write goes through the channel, and the gateway passes it on.'
            ),
            { color: colors.muted, fontSize: 11, lineHeight: 16 }
          )
        )
        for (const cell of contact.places) {
          const named = messenger.placeName(cell)
          content.appendChild(
            view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
              text(named, { color: colors.geo, fontSize: 12 }),
              text(named === '#' + cell ? '' : '#' + cell, {
                color: colors.muted,
                fontSize: 11,
                flex: 1
              }),
              ...(messenger.relay === null
                ? [link('split off', () => this.ui.actions.unlinkPlace(contact.id, cell))]
                : [])
            ])
          )
        }
        content.appendChild(
          text(
            style.say(
              'splitting gives a place its own chat again; what was said so far stays here.'
            ),
            {
              color: colors.muted,
              fontSize: 11,
              lineHeight: 16
            }
          )
        )
      }

      if (isPlace(contact)) this._wrote(contact)
      else if (!isTopic(contact)) this._present(contact)
    } else {
      for (const node of contact.nodes) {
        const since = messenger.heard.since(node)
        content.appendChild(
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
        content.appendChild(row('nostr', shortNpub(key), 'private', colors.nostr))
      }
      if (contact.fleet !== null) {
        content.appendChild(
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
          content.appendChild(row('ntfy', new URL(inbox).host, 'private', colors.ntfy))
        } else {
          const hosts = machineRelays(contact).map((url) => new URL(url).host)
          content.appendChild(row('nostr', hosts.join(', '), 'private', colors.nostr))
        }
        const parts = contact.saved ? machineStanding(this.ui, contact) : []
        for (const part of parts) content.appendChild(part)
      }
      for (const nick of contact.nicks) {
        content.appendChild(
          row('irc', nick, this.ui.online(nick) ? 'online' : 'offline', colors.irc, off({ nick }))
        )
      }
      if (separable) {
        content.appendChild(
          says(
            messenger.relay === null
              ? '"not them" takes one off: when they write next, it comes as a message request. what was said so far stays here.'
              : 'if one of these is someone else, use your phone to take it off.'
          )
        )
      }
      this._places(contact, name, placed)
      // Who each nick is, asked of IRC: a tap away, the answer under it.
      if (contact.nicks.length > 0) {
        const asks = view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })
        for (const nick of contact.nicks) {
          asks.appendChild(
            button('whois ' + nick, () => this._ask(nick), {
              ...chip(colors.irc),
              names: [nick],
              fontSize: 11,
              paddingVertical: 3,
              paddingHorizontal: 8
            })
          )
        }
        content.appendChild(asks)
        for (const nick of contact.nicks) {
          const said = this._whois.get(nick)
          if (said === undefined) continue
          content.appendChild(
            view(
              {
                padding: 10,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: style.corner.panel,
                backgroundColor: colors.panel
              },
              [text(said, { color: colors.text, fontSize: 12 })]
            )
          )
        }
      }
      for (const nick of contact.nicks) this._radioOf(contact, nick)
      if (contact.fleet !== null) {
        // Only what it can do, and nothing to join it with.
      } else if (contact.machine !== null) {
        this._proofs(contact, name)
      } else {
        if (!placed) {
          content.appendChild(label('add another way to reach ' + name, [name]))
          content.appendChild(this._link)
          this._connecting(contact, name)
          this._direct(contact, name)
          this._onlyRelay(contact, name)
          this._proofs(contact, name)
        }

        // Found by name, nick or node as you type: a list of everyone
        // wouldn't scale.
        content.appendChild(label('same person as… · joins them into one'))
        content.appendChild(this._same)
        content.appendChild(this._matches)
        this._match()

        if (!placed) {
          content.appendChild(
            text(
              style.label(
                name +
                  " doesn't need this app. your messages reach them in whatever client they already use, and their replies land here in one thread.",
                [name]
              ).words,
              { color: colors.muted, fontSize: 11, lineHeight: 17 }
            )
          )
        }
      }
    }

    if (isTopic(contact)) {
      const unfollow = () => this.ui.actions.unfollowTopic(contact.id)
      content.appendChild(button('unfollow', unfollow, chip(colors.failed)))
    }
    if (contact.channel) this._leave(contact, name)
    if (contact.fleet !== null) {
      // Where it's controlled: elsewhere it would be back in a moment.
      if (this.ui.linking.role !== 'linked') {
        content.appendChild(
          button('remove this room', () => this._remove(contact), chip(colors.failed))
        )
      }
    } else if (!contact.channel) {
      if (contact.saved) {
        content.appendChild(
          button('remove from contacts', () => this._save(false), chip(colors.muted))
        )
      }
      if (contact.room !== null && !contact.saved) {
        content.appendChild(
          button('mute and delete this chat', () => this._mute(contact), chip(colors.failed))
        )
        content.appendChild(
          text(
            style.say(
              'nothing more from them reaches you. unmute them in settings › messages › muted.'
            ),
            {
              color: colors.muted,
              fontSize: 11
            }
          )
        )
      }
    }
  }

  // What this page is opened for most, under the name. What takes something
  // away stays at the end.
  _first(contact: Contact): void {
    const { messenger } = this.ui
    const does: any[] = []
    // Known from Bitchat places alone, there's no writing to them but there.
    if (onlyInPlaces(contact)) {
      const chats = new Set(contact.geo.map((g) => messenger.placeChat(g.cell)))
      for (const chat of chats) {
        if (chat === null) continue
        does.push(
          button('open ' + displayName(chat), () => this.ui.select(chat), {
            ...primary(),
            names: [displayName(chat)]
          })
        )
      }
    } else {
      const open = isTopic(contact) ? 'see its alerts' : contact.fleet !== null ? 'open' : 'message'
      const pinned = this.ui.isPinned(contact)
      does.push(
        button(open, () => this.ui.select(contact), primary()),
        button(pinned ? 'unpin' : 'pin', () => this.ui.pin(contact, !pinned), chip(colors.text))
      )
    }
    if (!contact.saved && !contact.channel && contact.fleet === null) {
      does.push(button('save to contacts', () => this._save(true), chip(colors.accent)))
    }
    if (does.length === 0) return
    this._body.content.appendChild(view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, does))
  }

  // Who's in a channel now, as IRC says.
  _present(contact: Contact): void {
    const { content } = this._body
    const here = this.ui.presence.inChannel(contact.id)
    const count = here.length === 0 ? 'nobody' : here.length + ' · tap to message'
    content.appendChild(label('here now · ' + count))
    for (const person of here.slice(0, HERE)) {
      content.appendChild(personRow(this.ui, person, contactOf(this.ui, person)))
    }
    if (here.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (here.length - HERE) + ' more: see contacts'), {
          color: colors.muted,
          fontSize: 11
        })
      )
    }
  }

  // Who wrote in a place: nothing names those only reading.
  _wrote(contact: Contact): void {
    const { content } = this._body
    const wrote = this.ui.messenger.wrote(contact)
    content.appendChild(
      label('wrote here · ' + (wrote.length === 0 ? 'nobody yet' : wrote.length + ' · tap to open'))
    )
    for (const writer of wrote.slice(0, HERE)) content.appendChild(writerRow(this.ui, writer))
    if (wrote.length > HERE) {
      content.appendChild(
        text(style.say('and ' + (wrote.length - HERE) + ' more'), {
          color: colors.muted,
          fontSize: 11
        })
      )
    }
  }

  // Who they are in Bitchat places: each a key of its own, so another place
  // needs joining again. One that turns out to be someone else comes off;
  // on a linked device the phone does that.
  _places(contact: Contact, name: string, placed: boolean): void {
    if (contact.geo.length === 0) return
    const { content } = this._body
    const { messenger } = this.ui
    const joined = !placed || contact.geo.length > 1
    content.appendChild(label(name + ' in bitchat places', true))
    for (const { cell, key, name: called } of contact.geo) {
      const town = messenger.placeName(cell)
      const line = [
        view({ flex: 1, gap: 2 }, [
          text(called, { color: colors.geo, fontSize: 12, fontWeight: 'bold' }, 1),
          text(
            town === '#' + cell ? town : town + ' · #' + cell,
            { color: colors.muted, fontSize: 11 },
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
          'their messages there show under this name. bitchat makes everyone new in each place, so join them once per place.' +
            (messenger.relay === null ? '' : ' to take someone off again, use your phone.')
        )
      )
    }
    if (!placed) return
    const here = contact.geo.some((g) => messenger.placeChat(g.cell) !== null)
    content.appendChild(
      says(
        (here
          ? "you can only write to them in the place's chat, where everyone reads it."
          : "you've left this place, so you can't write to them.") +
          ' if you know them from somewhere else, join the two below.'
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

  // Someone known only from IRC or the radio: asking them to connect on
  // ekho, or saying yes.
  _connecting(contact: Contact, name: string): void {
    const { messenger } = this.ui
    if (!this.ui.setup.nostr || !messenger.canConnect(contact)) return
    const { content } = this._body
    // As shown: a tap says yes only to what they could read.
    const ask = messenger.asking(contact)
    if (ask !== null) {
      content.appendChild(label(name + ' wants to connect on ekho', true))
      content.appendChild(says(whatConnects(messenger, ask), namesIn(messenger, ask)))
    }
    const asked = messenger.asked(contact)
    const title =
      ask !== null ? 'connect on ekho' : asked ? 'ask again to connect' : 'ask to connect on ekho'
    const connect = () => {
      messenger.connect(contact, ask)
      this.render()
    }
    content.appendChild(button(title, connect, chip(colors.accent)))
    if (ask !== null) return
    content.appendChild(
      says(
        asked
          ? 'asked. waiting for ' + name + ' to say yes in ekho.'
          : 'sends them a short message. if they use ekho and say yes, ' +
              whyConnect(contact) +
              PROFILES,
        [name]
      )
    )
  }

  // Connecting directly over the internet, once they say yes too.
  _direct(contact: Contact, name: string): void {
    if (!contact.saved || contact.nostr.length + contact.ble.length === 0) return
    const { messenger, direct } = this.ui
    const on = contact.direct?.on === true
    this._body.content.appendChild(
      switchRow(
        'connect directly',
        directly(contact, name, {
          connected: messenger.across.has(contact.id),
          failing: direct?.failing(contact.id) ?? false
        }),
        on,
        () => messenger.setDirect(contact, !on),
        [name]
      )
    )
  }

  // Keeping your messages to a relay of your own, or the one they ask for:
  // offered only where there is one, never for the public ones.
  _onlyRelay(contact: Contact, name: string): void {
    const { messenger, setup } = this.ui
    if (!contact.saved || contact.nostr.length === 0) return
    const state = contact.onlyRelay
    const chosen = state?.on === true ? state.url : null
    const { content } = this._body
    // Set on the phone, which has the relays.
    if (messenger.relay !== null) {
      if (chosen === null) return
      content.appendChild(says('your messages use only ' + hostOf(chosen) + ', set on your phone.'))
      return
    }
    const urls = new Set(setup.relays.filter((url) => !SUGGESTED_RELAYS.includes(url)))
    if (chosen !== null) urls.add(chosen)
    if (relayStanding(contact) === 'asks') urls.add(state!.theirs!.url!)
    for (const url of urls) {
      const on = url === chosen
      const up = messenger.nostr?.up(url) === true
      content.appendChild(
        switchRow(
          'use only ' + hostOf(url),
          onlyThis(contact, name, url, up),
          on,
          () => messenger.setOnlyRelay(contact, on ? null : url),
          [name, hostOf(url)]
        )
      )
    }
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
        text(style.say('nobody by that name'), { color: colors.muted, fontSize: 11 })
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

  // Edit, or done: done saves the name as typed; a machine's emptied stays.
  _edit(): void {
    if (this._editing) {
      const alias = this._alias.value.trim()
      this.ui.messenger.rename(this.ui.selected!, alias === '' ? null : alias)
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
    // Linking an address someone else holds joins the two into this one.
    const contact = this.ui.messenger.link(this.ui.selected, address)
    this._link.value = ''
    this.ui.selected = contact
    this.render()
  }
}

// Connecting saves each in the other's contacts, who get each other's.
const PROFILES = " you see each other's profile too."

// What two people gain by connecting, over the way they talk now. A chat by
// radio can be private already, so it isn't said to become so.
export function whyConnect(contact: Contact): string {
  return contact.nodes.length > 0
    ? 'you chat privately over the internet when the radio is out of reach.'
    : 'new messages go privately. on irc, others can read them.'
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
      '. connect only if you know that, as it joins the two chats.'
    )
  }
  return (
    whyConnect(messenger.contacts.get(ask.contact)!) +
    PROFILES +
    " anyone can use a nick or a radio name, so be sure it's them."
  )
}

// Who `whatConnects` names.
export function namesIn(messenger: Messenger, ask: Message): string[] {
  const holder = messenger.askedAs(ask)
  return holder === null ? [] : [displayName(holder)]
}

function says(words: string, names: string[] = []): any {
  return text(style.say(words, names), { color: colors.muted, fontSize: 11, lineHeight: 16 })
}

// The choices of what notifies you, and what each does.
const NOTIFY: Record<Notify, { name: string; what: string }> = {
  all: { name: 'all messages', what: 'every message here notifies you.' },
  names: { name: 'only my name', what: 'only messages with your name in them notify you.' },
  none: { name: 'nothing', what: 'nothing here notifies you, even with your name in it.' }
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

// How you know them, if you do.
function known(contact: Contact): string {
  if (contact.saved) return 'in your contacts'
  return contact.room === null ? 'not in your contacts' : 'in ' + contact.room + ' with you'
}

// Added in person, and when: a fact like any other, no mark of trust. Saving
// someone is that.
function added(contact: Contact, now: number): string[] {
  if (contact.machine !== null || contact.verified === null) return []
  if (contact.verified === 0) return ['added in person']
  return ['added in person ' + date(contact.verified, now)]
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
  "no other relay then sees when you write to each other. whoever runs this one sees that and your internet address, never what you say. if you can't reach it, messages wait."

// How keeping to one relay stands with someone, under its switch.
export function onlyThis(contact: Contact, name: string, url: string, up: boolean): string {
  const at = relayStanding(contact)
  const { on = false, url: chosen = null, sent = 0, theirs = null } = contact.onlyRelay ?? {}
  if (!on || chosen !== url) {
    const asks = at === 'asks' && theirs!.url === url
    return asks
      ? name + ' wants to. ' + RELAY_SEES
      : 'so no public relay sees when you write to each other. ' + name + ' has to say yes too.'
  }
  const wait = " until then, messages go over every relay, so you don't miss any."
  if (at === 'only') {
    return up
      ? 'on for both of you. if one of you is offline, messages wait.'
      : "this phone can't reach it now. messages wait here and send themselves once it can. turn this off to send them over your other relays."
  }
  if (at === 'trying') {
    return up
      ? 'waiting for ' + name + "'s phone to reach it." + wait
      : "this phone can't reach it yet." + wait
  }
  return sent === 0
    ? name + ' is asked once a relay is connected.' + wait
    : 'asked. waiting for ' + name + ' to say yes in ekho.' + wait
}

// What a direct connection is and what it shows, before either says yes.
export const EACH =
  "you connect straight to each other over the internet, with no relay, while you both have ekho open. you'll each see the other's internet address."

// How it stands with someone, under the switch.
export function directly(
  contact: Contact,
  name: string,
  now: { connected: boolean; failing: boolean }
): string {
  const at = standing(contact)
  if (at === 'asks') return name + ' wants to. ' + EACH
  if (at === 'off') return EACH + ' ' + name + ' has to say yes too.'
  if (at === 'asked') {
    return contact.direct!.sent === 0
      ? name + ' is asked once nostr is on, or you are close by over bluetooth.'
      : 'asked. waiting for ' +
          name +
          " to say yes in ekho, where they only see it if you're in their contacts."
  }
  if (now.connected) return 'connected now.'
  return now.failing
    ? "couldn't connect. " + name + ' may not have ekho open, or one of your networks blocks it.'
    : 'connects when you chat and you both have ekho open.'
}

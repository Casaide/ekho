import native from 'bare-native'
import { encode } from 'anypath/geohash'
import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Spot } from '../where.ts'
import type { Position } from '../position.ts'
import type { Point } from '../map.ts'
import { apart, far } from '../map.ts'
import { positionLink, positionText, rough } from '../position.ts'
import { displayName } from '../contacts.ts'
import { privacy, type Privacy } from './privacy.ts'
import { colors, view, text, button, chip, lock, primary, ago } from './kit.ts'
import { buttons, panel } from './map-panel.ts'
import style from './style.ts'

const { Clipboard } = native

// How soon after a chat stops being private a tap on send is taken for one
// made before.
const QUICK = 600

// The town a position is near, as chats and the map say it: the biggest one
// within a few km, so never said to be in it.
export function placeOf(ui: Ui, at: Point): string {
  const town = ui.messenger.towns?.name(encode(at.lat, at.lon, 5)) ?? null
  if (town !== null) return town.startsWith('near ') ? town : 'near ' + town
  return at.lat.toFixed(2) + ', ' + at.lon.toFixed(2)
}

// How far it is from you, empty if your radio doesn't say where you are.
export function awayOf(ui: Ui, at: Point): string {
  const me = ui.where.spots.get(ui.presence.self.node ?? ui.where.own ?? '')
  return me === undefined ? '' : far(apart(me, at)) + ' away'
}

// One someone sent, on the map. `by` is who, as the chat has them.
export function sentPosition(ui: Ui, position: Position, by: string | null): any {
  const said = [...(by === null ? [] : ['sent by ' + by]), awayOf(ui, position)]
  return panel([
    text(
      style.say(placeOf(ui, position)),
      { color: colors.text, fontSize: 16, fontWeight: 'bold' },
      1
    ),
    text(style.say(said.filter((s) => s !== '').join(' · '), [by ?? '']), {
      color: colors.text,
      fontSize: 13
    }),
    ...(position.about > 0
      ? [
          text(style.say('somewhere within ' + far(position.about) + ' of the middle'), {
            color: colors.soft,
            fontSize: 12
          })
        ]
      : []),
    buttons([
      button('open in maps', () => ui.actions.openMaps(position), primary()),
      button('copy link', () => Clipboard.setString(positionLink(position)), chip(colors.text))
    ])
  ])
}

// Choosing a position to send in a conversation: your radio's, or wherever
// the map is moved to, which is only ever rough as the map has no streets.
export default class Choosing {
  ui: Ui
  // The conversation, by id.
  to: string
  // What was asked for; null goes by who can read it.
  exact: boolean | null

  // Whether it was private as last shown, and when it stopped being.
  _locked: boolean
  _opened: number
  _done: boolean

  constructor(ui: Ui, contact: Contact) {
    this.ui = ui
    this.to = contact.id
    this.exact = null
    this._locked = false
    this._opened = -Infinity
    this._done = false
  }

  get contact(): Contact | null {
    return this.ui.messenger.contacts.get(this.to)
  }

  // What would be sent for the middle of the map, or your radio when that's
  // where it is.
  position(aim: Point, mine: Spot | null): Position {
    if (mine === null) return rough({ ...aim, about: 0 })
    if (!this._fine(mine)) return rough(mine)
    return { lat: mine.lat, lon: mine.lon, about: 0 }
  }

  // Before anything of it is drawn. Once others can read it, it's exact only if
  // that's chosen again.
  check(): void {
    const { locked } = this._privacy(this.contact!)
    if (this._locked && !locked) {
      this.exact = null
      this._opened = this.ui.messenger.now()
    }
    this._locked = locked
  }

  // `aim` is null from too far out to mean anywhere.
  panel(aim: Point | null, mine: Spot | null, render: () => void): any {
    const contact = this.contact!
    const { locked, word, says } = this._privacy(contact)
    const cancel = button('cancel', () => this.ui.back(), chip(colors.text))
    const title = text(
      style.say('send a position to ' + displayName(contact), [displayName(contact)]),
      { color: colors.text, fontSize: 16, fontWeight: 'bold' },
      1
    )
    const line = (value: string) =>
      text(style.say(value), { color: colors.soft, fontSize: 12, lineHeight: 17 })
    if (aim === null && mine === null) {
      return panel([
        title,
        line("your radio hasn't shared where it is. zoom in to pick an area."),
        buttons([cancel])
      ])
    }
    const at = this.position(aim!, mine)
    const fine = at.about === 0
    const choice = (label: string, on: boolean, exact: boolean) =>
      button(
        label,
        () => {
          this.exact = exact
          render()
        },
        chip(on ? colors.accent : colors.muted)
      )
    return panel([
      title,
      text(
        style.say(placeOf(this.ui, at) + (mine === null ? '' : ' · ' + whose(mine))),
        { color: colors.text, fontSize: 13 },
        1
      ),
      ...(mine === null || !precise(mine)
        ? [line('a rough area, within ' + far(at.about))]
        : [
            view({ flexDirection: 'row', gap: 10 }, [
              choice('exact', fine, true),
              choice('rough area', !fine, false)
            ])
          ]),
      view({ flexDirection: 'row', gap: 8 }, [
        lock(locked),
        text(style.say(word + ': ' + says, [displayName(contact)]), {
          color: locked ? colors.accent : colors.irc,
          fontSize: 12,
          lineHeight: 17,
          flex: 1
        })
      ]),
      buttons([button('send', () => this._send(at, render), primary()), cancel])
    ])
  }

  _send(at: Position, render: () => void): void {
    const { contact } = this
    // Gone meanwhile, or the second of two quick taps.
    if (contact === null || this._done) return
    // Others can read it by now, which the screen didn't say: said first.
    if (this._locked && !this._privacy(contact).locked) return render()
    // The second of two quick taps doesn't answer that.
    if (Math.abs(this.ui.messenger.now() - this._opened) < QUICK) return
    this._done = true
    this.ui.messenger.send(contact, positionText(at))
    this.ui.back()
  }

  _privacy(contact: Contact): Privacy {
    const { messenger } = this.ui
    return privacy(messenger, contact, messenger.routeFor(contact))
  }

  // Where strangers may read it, rough until you say otherwise.
  _fine(mine: Spot): boolean {
    return precise(mine) && (this.exact ?? this._privacy(this.contact!).locked)
  }
}

// Whether your radio's own place is any finer than a rough one.
function precise({ about }: Spot): boolean {
  return about === 0
}

function whose({ at }: Spot): string {
  if (at === 0) return 'where your radio last was'
  const old = Date.now() - at
  return old < 600_000 ? 'where your radio is' : 'where your radio was ' + ago(old)
}

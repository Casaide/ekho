import native from 'bare-native'
import type Ui from './index.ts'
import type { Radio } from '../types.ts'
import type { Code } from '../qr-image.ts'
import type { Use } from '../radio-plan.ts'
import {
  forCountry,
  forRegion,
  isNothing,
  isShareable,
  news,
  passesOn,
  settingsLink,
  usesIn
} from '../radio-plan.ts'
import { LONG_NAME, SHORT_NAME } from '../radio-settings.ts'
import type { RadioChange, RadioSettings, Setting } from '../radio-settings.ts'
import {
  COUNTRIES,
  REGIONS,
  presetName,
  presetsIn,
  regionCode,
  regionName,
  slotsIn
} from '../radio-words.ts'
import { isPrivate } from '../psk.ts'
import { displayName } from '../contacts.ts'
import {
  back,
  button,
  bytes,
  chip,
  colors,
  group,
  input,
  label,
  link,
  pathRow,
  press,
  primary,
  redraw,
  scroll,
  spinner,
  text,
  titled,
  topBar,
  view
} from './kit.ts'
import type { Content } from './kit.ts'
import { why } from './channel.ts'
import { radioFix } from './parts.ts'
import { picture } from './radio.ts'
import style from './style.ts'

const { Clipboard } = native

// Which setting the screen is for, or settings from a link, with who sent it,
// by id, and whether that's proven.
export type Setup =
  | 'country'
  | 'speed'
  | 'position'
  | 'name'
  | 'share'
  | { change: RadioChange; from: string | null; proven: boolean }

const TITLES: Record<string, string> = {
  country: 'set up your radio',
  speed: 'speed',
  position: 'your position',
  name: "your radio's name",
  share: 'share settings',
  link: 'radio settings'
}

// Said one by one before a change; the rest are counted.
const SAID: Setting[] = ['region', 'preset', 'role', 'reads', 'online', 'longName', 'shortName']

// A radio's position, in bits: about 3 km across, and exactly.
const ROUGH = 13
const EXACT = 32

// Setting the radio up: for a country, one setting at a time, or as a link
// says. What changes is shown first, and nothing does without a tap.
export default class RadioSetupScreen {
  ui: Ui
  root: any

  _back: any
  _title: any
  _body: any
  _search: any
  _long: any
  _short: any
  _country: string | null
  _region: number | null
  _preset: number | null
  _use: Use | null
  // The frequency and speed, or the smaller changes, asked to be seen.
  _more: boolean
  _all: boolean
  _error: string | null
  _code: { url: string; code: Code | null } | null

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._title = text('', { color: colors.text, fontSize: 19, fontWeight: '600' })
    this._search = input('your country')
    this._search.on('change', () => this.render())
    this._long = input('its name')
    this._short = input('up to 4 letters, or an emoji')
    this._body = scroll({ padding: 18, gap: 12 })
    this.root = view({ flex: 1 }, [topBar([this._back, titled(this._title)]), this._body])
    this._country = null
    this._region = null
    this._preset = null
    this._use = null
    this._more = false
    this._all = false
    this._error = null
    this._code = null
  }

  opened(): void {
    this.ui.radioSetup.clear()
    this._pick(null)
    this._search.value = ''
    this._code = null
    const { settings } = this._radio() ?? {}
    this._long.value = settings?.longName ?? ''
    this._short.value = settings?.shortName ?? ''
  }

  render(): void {
    this._back.style = { ...this._back.style, display: 'flex' }
    const fields = [this._search, this._long, this._short]
    redraw(this._body.content, fields, (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const what = this.ui.radioWhat
    this._title.text = style.say(TITLES[typeof what === 'string' ? what : 'link'])
    if (this._progress(content)) return
    const radio = this._radio()
    if (radio === null) {
      content.appendChild(says('connect your radio first.'))
      content.appendChild(radioFix(this.ui))
      return
    }
    const settings = radio.settings!
    if (what === 'country') this._countries(content, settings)
    else if (what === 'speed') this._speed(content, settings)
    else if (what === 'position') this._position(content, radio, settings)
    else if (what === 'name') this._name(content, settings)
    else if (what === 'share') this._share(content, settings)
    else this._link(content, what)
  }

  // A change under way, or what came of it; true while that's all there is.
  _progress(content: Content): boolean {
    const { radioSetup: setup } = this.ui
    if (setup.busy) {
      const wheel = spinner()
      wheel.animating = true
      const words = setup.state === 'changing' ? 'changing your radio' : 'your radio is restarting'
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          wheel,
          says(words, colors.text)
        ])
      )
      if (setup.state === 'restarting') content.appendChild(says('keep it close.'))
      return true
    }
    if (setup.state === 'done') {
      content.appendChild(says('done. your radio kept it.', colors.accent))
      content.appendChild(button('ok', () => this.ui.back(), primary()))
      return true
    }
    if (setup.state === 'failed') content.appendChild(says(failed(setup.error!), colors.failed))
    return false
  }

  // Every country, narrowed as it's typed; once picked, what it changes.
  _countries(content: Content, settings: RadioSettings): void {
    if (this._country === null && this._region === null) {
      content.appendChild(this._search)
      const typed = this._search.value.trim().toLowerCase()
      const found = COUNTRIES.filter(({ name }) => name.toLowerCase().includes(typed))
      content.appendChild(
        group(
          found.map(({ name }) =>
            pathRow(name, '', '›', colors.text, () => this._pick(name), null, [name])
          )
        )
      )
      content.appendChild(label('not here?'))
      content.appendChild(
        says("pick the frequency your country allows. it's often written on the radio.")
      )
      const regions = REGIONS.map(({ code, name, from, to }) =>
        chosen(name + ' · ' + from + ' to ' + to + ' MHz', false, () => {
          this._region = code
          this.ui.render()
        })
      )
      content.appendChild(chips(regions))
      return
    }
    const name = this._country
    const title = name ?? regionCode(this._region!)
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 12 }, [
        text(title, { color: colors.text, fontSize: 22, fontWeight: '600', flex: 1 }, 1),
        link('change', () => this._pick(null))
      ])
    )
    const uses = name === null ? [] : usesIn(name)
    if (uses.length > 0) {
      content.appendChild(label('how do you use it?'))
      content.appendChild(
        group(
          uses.map((use) =>
            option(use.name, use.says, use === this._use, () => {
              this._use = use
              this.ui.render()
            })
          )
        )
      )
      if (this._use === null) return
    }
    const others = COUNTRIES.find((c) => c.name === name)?.regions ?? []
    // One already on another of its frequencies was made for it, whatever
    // the country it was last set for calls it.
    const made = regionName(settings.region)
    const own = settings.region === 0 ? undefined : others.find((o) => regionName(o) === made)
    const region = this._region ?? own ?? others[0]
    const opts = { use: this._use, region, preset: this._preset ?? undefined }
    const change = name === null ? forRegion(region, this._preset ?? 0) : forCountry(name, opts)
    this._review(content, change, name === null ? undefined : 'your radio is ready for ' + name)
    if (!this._more) {
      const words = others.length > 1 ? 'frequency and speed' : 'use another speed'
      content.appendChild(link(words, () => this._show('_more')))
      return
    }
    if (others.length > 1) {
      content.appendChild(label('frequency'))
      content.appendChild(this._frequencies(others, region))
    }
    content.appendChild(label('speed'))
    this._presets(content, region, change.preset!)
  }

  // A radio is made for one of them: most for the first.
  _frequencies(regions: number[], now: number): any {
    return group(
      regions.map((code) => {
        const about = code === regions[0] ? 'most radios' : 'only if your radio or its box says so'
        return option(regionName(code), about, code === now, () => {
          this._region = code
          this._preset = null
          this.ui.render()
        })
      })
    )
  }

  _speed(content: Content, settings: RadioSettings): void {
    content.appendChild(says('radios only hear others with the same speed.'))
    this._presets(content, settings.region, this._preset ?? settings.preset)
    if (this._preset === null) return
    const change = { preset: this._preset, slot: 0 }
    this._review(content, change, 'your radio has this speed already')
  }

  _presets(content: Content, region: number, now: number | null): void {
    content.appendChild(
      group(
        presetsIn(region).map(({ code, name, says }) =>
          option(name, says, code === now, () => {
            this._preset = code
            this.ui.render()
          })
        )
      )
    )
  }

  // Radios say where they are on one channel: who reads that one is said.
  _position(content: Content, radio: Radio, settings: RadioSettings): void {
    const now = settings.position
    const told = this._slots().filter(({ index }) => (radio.precisions!.get(index) ?? 0) > 0)
    if (told.some(({ psk }) => !isPrivate(psk))) {
      content.appendChild(says('now, everyone nearby can see it.'))
    } else if (told.length > 0) {
      const names = told.map(({ name }) => name || 'your first channel')
      const all = names.join(' and ')
      content.appendChild(says('now, only people in ' + all + ' see it.', undefined, [all]))
    }
    const choices = [0, ROUGH, EXACT]
    if (!choices.includes(now)) choices.splice(now > ROUGH ? 2 : 1, 0, now)
    content.appendChild(
      group(
        choices.map((bits) =>
          option(howExactly(bits), '', bits === now, () => {
            // Not at all is said again: a radio that was never told can answer.
            if (bits !== now || bits === 0) this.ui.changeRadio({ position: bits })
          })
        )
      )
    )
    const first = radio.channels!.get(0)
    content.appendChild(
      says(
        isPrivate(first?.psk ?? null)
          ? 'if you share it, only people in your first channel see it.'
          : 'if you share it, everyone nearby sees it, and it can end up on public maps on the internet.'
      )
    )
  }

  _name(content: Content, settings: RadioSettings): void {
    content.appendChild(says('everyone nearby sees it.'))
    content.appendChild(this._long)
    content.appendChild(label('short name'))
    content.appendChild(this._short)
    if (this._error !== null) content.appendChild(says(this._error, colors.failed))
    content.appendChild(
      button(
        'save',
        () => {
          const longName = this._long.value.trim()
          const shortName = this._short.value.trim()
          this._error =
            longName === '' || shortName === ''
              ? 'give it both names'
              : bytes(longName) > LONG_NAME || bytes(shortName) > SHORT_NAME
                ? 'too long. use a shorter name'
                : null
          if (this._error !== null) return this.ui.render()
          if (longName === settings.longName && shortName === settings.shortName) {
            return this.ui.back()
          }
          this.ui.changeRadio({ longName, shortName })
        },
        primary()
      )
    )
  }

  // For a friend, a forum or a note: never with a private channel's key.
  _share(content: Content, settings: RadioSettings): void {
    if (settings.region === 0) {
      content.appendChild(says('set up your radio first.'))
      content.appendChild(button('set up', () => this.ui.setUpRadio('country'), primary()))
      return
    }
    content.appendChild(this._facts(settings))
    if (!isShareable(settings)) {
      content.appendChild(says("ekho can't share these: others couldn't choose them."))
      content.appendChild(
        button('choose your country', () => this.ui.setUpRadio('country'), primary())
      )
      return
    }
    content.appendChild(says('with your public channels. private ones are left out.'))
    const url = settingsLink(settings, this._slots())
    if (this._code?.url !== url) this._code = { url, code: this.ui.code(url) }
    const { code } = this._code
    if (code !== null) content.appendChild(picture(code))
    const { notes } = this.ui
    content.appendChild(
      view({ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, [
        button('copy link', () => Clipboard.setString(url), primary()),
        ...(notes === null
          ? []
          : [button('save to notes', () => this._keep(settings, url), chip(colors.text))])
      ])
    )
    content.appendChild(
      says("in the meshtastic app, this link replaces someone's channels. in ekho it only adds.")
    )
  }

  _keep(settings: RadioSettings, url: string): void {
    const { region, preset } = settings
    const words = 'My radio: ' + regionName(region) + ', ' + presetName(preset)
    this.ui.notes!.add(words + '\n' + url)
    this.ui.open('notes')
  }

  _facts({ region, preset }: RadioSettings): any {
    return text(regionName(region) + ' · ' + presetName(preset), {
      color: colors.text,
      fontSize: 18,
      fontWeight: '600'
    })
  }

  _link(content: Content, what: Exclude<Setup, string>): void {
    const sender = what.from === null ? null : this.ui.messenger.contacts.get(what.from)
    if (sender !== null) {
      const name = displayName(sender)
      const words = what.proven
        ? 'from ' + name
        : 'sent as ' + name + '. anyone can use that name, so check with them first.'
      content.appendChild(says(words, undefined, [name]))
    }
    this._review(content, what.change)
  }

  // What a change does to this radio, and the button that does it.
  _review(content: Content, change: RadioChange, ready = 'your radio has these already'): void {
    const { settings: now } = this._radio()!
    const slots = this._slots()
    const what = news(now!, slots, change)
    if (isNothing(what)) {
      content.appendChild(says(ready + '.', colors.accent, this._country ? [this._country] : []))
      content.appendChild(this._facts(now!))
      content.appendChild(button('done', () => this.ui.back(), primary()))
      return
    }
    content.appendChild(label('what changes'))
    const to = { ...now!, ...change }
    const moves = what.settings.includes('slot') && slotsIn(to.region, to.preset) > 1
    // Between two uses that both pass messages on, there's nothing to say.
    const said = (key: Setting) =>
      key === 'slot'
        ? moves
        : SAID.includes(key) && (key !== 'role' || passesOn(now!.role) !== passesOn(change.role!))
    const rows = what.settings.filter(said).map((key) => changing(key, now!, change))
    if (what.first !== null) {
      const { first } = what
      rows.push(
        changes('first channel', first + ' → the public one', [first]),
        says(
          'radios say who they are on the first channel, so others need it to see yours. ' +
            first +
            ' moves down the list and stays as it is.',
          undefined,
          [first]
        )
      )
    }
    for (const { name } of what.channels) {
      rows.push(changes('new channel', name + ' · anyone nearby can read it', [name]))
    }
    const small = what.settings.filter((key) => !said(key))
    if (this._all) rows.push(...small.map((key) => changing(key, now!, change)))
    for (const row of rows) content.appendChild(row)
    if (small.length > 0 && !this._all) {
      const words = small.length === 1 ? '1 smaller change' : small.length + ' smaller changes'
      content.appendChild(link(words, () => this._show('_all')))
    }
    const { settings } = what
    const away = moves || settings.includes('region') || settings.includes('preset')
    if (now!.region !== 0 && away) {
      const was = regionName(now!.region) + ' ' + presetName(now!.preset)
      content.appendChild(says("you'll stop hearing radios on " + was + '.', colors.text, [was]))
    }
    content.appendChild(button('change my radio', () => this.ui.changeRadio(change), primary()))
  }

  _show(what: '_all' | '_more'): void {
    this[what] = true
    this.ui.render()
  }

  _pick(country: string | null): void {
    this._country = country
    this._region = null
    this._preset = null
    this._use = null
    this._more = false
    this._all = false
    this._error = null
    if (country !== null) this._search.blur()
    this._body.scrollTo?.({ y: 0 })
    this.ui.render()
  }

  _radio(): Radio | null {
    const { radio, relay } = this.ui.messenger
    return relay === null && radio?.change !== undefined && radio.settings ? radio : null
  }

  _slots() {
    return [...this._radio()!.channels!.values()]
  }
}

// The radio's settings as rows, each a tap from changing it. Null where they
// can't be: on a linked device, or before the radio said them.
export function settingRows(ui: Ui): any {
  const { radio, relay } = ui.messenger
  if (relay !== null || radio?.change === undefined || !radio.settings) return null
  const { region, preset, longName, shortName, position } = radio.settings
  const row = (name: string, says: string, what: Setup, names: string[] = []) =>
    pathRow(name, says, '›', colors.text, () => ui.setUpRadio(what), null, names)
  if (region === 0) return group([row('country', 'not chosen yet', 'country')])
  return group([
    row('country', regionName(region), 'country', [regionName(region)]),
    row('speed', presetName(preset), 'speed', [presetName(preset)]),
    row('name', longName + ' · ' + shortName, 'name', [longName, shortName]),
    row('position', howExactly(position), 'position')
  ])
}

// Whether the radio can't send for want of a region.
export function needsCountry(ui: Ui): boolean {
  const { radio, relay } = ui.messenger
  return relay === null && radio?.change !== undefined && radio.settings?.region === 0
}

function howExactly(bits: number): string {
  if (bits === 0) return 'not shared'
  if (bits >= EXACT) return 'exact'
  const metres = 23_905_787 / 2 ** bits
  return metres >= 1000
    ? 'within about ' + Math.round(metres / 1000) + ' km'
    : 'within about ' + Math.round(metres / 10) * 10 + ' m'
}

// What each setting goes from and to, in words.
function changing(key: Setting, now: RadioSettings, change: RadioChange): any {
  const to = { ...now, ...change }
  const words: Record<Setting, (s: RadioSettings) => string> = {
    region: (s) =>
      s.region === 0 ? 'none' : regionName(s.region) + ' (' + regionCode(s.region) + ')',
    preset: (s) => presetName(s.preset),
    role: (s) => (passesOn(s.role) ? 'passed on' : 'not passed on'),
    reads: (s) => (s.reads ? 'people can write to it' : "people can't write to it"),
    online: (s) => (s.online ? 'may be passed on to the internet' : 'kept off the internet'),
    longName: (s) => s.longName,
    shortName: (s) => s.shortName,
    position: (s) => howExactly(s.position),
    hops: (s) => String(s.hops),
    slot: (s) => (s.slot === 0 ? 'the usual' : String(s.slot)),
    boost: (s) => (s.boost ? 'listens harder' : 'saves battery'),
    passes: (s) => (s.passes === 0 ? "any radio's" : s.passes === 2 ? 'in your channels' : 'other'),
    introduces: (s) => 'every ' + Math.round(s.introduces / 3600) + ' h'
  }
  const from = words[key](now)
  const next = words[key](to)
  const names = key === 'region' || key === 'preset' ? [from, next].filter((w) => w !== 'none') : []
  return changes(CALLED[key], from === next ? next : from + ' → ' + next, names)
}

const CALLED: Record<Setting, string> = {
  region: 'frequency',
  preset: 'speed',
  role: "others' messages",
  reads: 'messages to it',
  online: 'your public messages',
  longName: 'name',
  shortName: 'short name',
  position: 'position',
  hops: 'passed on at most',
  slot: 'frequency slot',
  boost: 'receiver',
  passes: 'what it passes on',
  introduces: 'says its name'
}

function changes(name: string, what: string, names: string[]): any {
  return view({ gap: 2, paddingVertical: 4 }, [
    text(style.say(name), { color: colors.muted, fontSize: 14 }),
    text(style.say(what, names), { color: colors.text, fontSize: 16, lineHeight: 22 })
  ])
}

function option(name: string, about: string, on: boolean, onpress: () => void): any {
  const dot = view({
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: on ? 6 : 1.5,
    borderColor: on ? colors.on : colors.muted
  })
  const row = pathRow(name, about, '', colors.text, undefined, dot)
  row.shows = on
  return press(row, onpress)
}

function chips(all: any[]): any {
  return view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, all)
}

function chosen(words: string, on: boolean, onpress: () => void): any {
  return button(words, onpress, { ...(on ? primary() : chip(colors.text)), exact: true })
}

function failed(error: string): string {
  if (error === 'AWAY') return "your radio hasn't come back. check that it's on and close."
  if (error === 'OTHER') return 'another radio connected. connect the one you were changing.'
  if (error === 'REFUSED') return "your radio didn't keep all of it. try again."
  if (error === 'GONE') return 'your radio disconnected. connect it, then try again.'
  if (error === 'NAMED') {
    return 'your radio has another channel with the name of a new one. remove it, then try again.'
  }
  return why(new Error(error))
}

function says(words: string, color: string = colors.muted, names: string[] = []): any {
  return text(style.say(words, names), { color, fontSize: 15, lineHeight: 21 })
}

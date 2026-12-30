import type Ui from './index.ts'
import type Recorder from '../recorder.ts'
import type { Recorded } from '../recorder.ts'
import type { Contact } from '../types.ts'
import { lasts } from '../voice.ts'
import { view, text, press, drag, colors, restyle } from './kit.ts'
import { glyph } from './icons.ts'
import style from './style.ts'
import { filled } from './composer.ts'

// Let go sooner, it was a tap: it goes on without the finger.
const TAP = 400
// How far to the left takes it back.
const AWAY = 90
// How soon after SEND another tap there is still the same one.
const TWICE = 500

// Recording a voice note from the message box: hold the microphone and let go to
// send, or slide away to take it back; or tap it, and send or discard it with a
// button. While it lasts it covers the text, which stays as it was.
export default class RecordingBar {
  ui: Ui
  recorder: Recorder
  mic: any
  root: any
  // Whose it is.
  to: string | null
  // Whether what sending it takes was said: that it means connecting directly.
  told: boolean

  _held: boolean
  _sending: boolean
  _down: number
  // The finger that's down has done what it came for.
  _over: boolean
  _dot: any
  _time: any
  _hint: any
  _discard: any
  _unhear: () => void

  constructor(ui: Ui, recorder: Recorder) {
    this.ui = ui
    this.recorder = recorder
    this.to = null
    this.told = false

    this._held = false
    this._sending = false
    this._down = 0
    this._over = false
    this.mic = view({ ...MIC, display: 'none' }, [glyph('mic', colors.ground)])
    this.mic.icon = 'mic'
    this._dot = view({ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.failed })
    this._time = text('0:00', { color: colors.text, fontSize: 17 })
    this._hint = text('', { color: colors.soft, fontSize: 15, flex: 1 }, 1)
    this._discard = press(
      view({ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, [
        glyph('delete', colors.soft)
      ]),
      () => this.recorder.cancel()
    )
    this._discard.icon = 'delete'
    this.root = view({ ...COVER, display: 'none' }, [
      this._discard,
      this._dot,
      this._time,
      this._hint
    ])

    drag(this.mic, {
      down: () => this._ondown(),
      move: (dx) => this._onmove(dx),
      end: () => this._onend(Date.now() - this._down < TAP),
      cancel: () => this._onend(true)
    })
    const heard: [any, string, (...args: any[]) => void][] = [
      [
        recorder,
        'change',
        () => {
          if (recorder.state === 'off' && !this._sending) this.to = null
          this.paint()
          ui.schedule()
        }
      ],
      [recorder, 'level', (level: number) => this._onlevel(level)],
      [recorder, 'full', () => ui.say("that's as long as a voice note can be")],
      // Whoever it's for joined into someone else, or gone.
      [
        ui.messenger,
        'merged',
        (from: string, to: string) => {
          if (this.to === from) this.to = to
        }
      ],
      [
        ui.messenger,
        'forgotten',
        (id: string) => {
          if (this.to === id) recorder.cancel()
        }
      ]
    ]
    for (const [from, name, fn] of heard) from.on(name, fn)
    this._unhear = () => {
      for (const [from, name, fn] of heard) from.off(name, fn)
    }
  }

  // Another takes its place, as the screens are built again.
  close(): void {
    this._unhear()
  }

  // Whether one is on its way, or waits for a yes, in this chat.
  on(contact: Contact | null): boolean {
    const { state } = this.recorder
    return contact !== null && contact.id === this.to && (state === 'recording' || state === 'held')
  }

  // Whether SEND is what sends it.
  waits(contact: Contact | null): boolean {
    if (this._sending && contact?.id === this.to) return true
    return this.on(contact) && !this._held
  }

  // Asked about, and they still want to send it. `told`: what was said is that
  // it means connecting directly.
  agreed(told: boolean): void {
    this.ui.say(null)
    if (told) this.told = true
    void this.send()
  }

  // Without a finger on it, as from the options.
  begin(contact: Contact, told: boolean): void {
    this._held = false
    this._start(contact, told)
  }

  // Left, with one being recorded: it stays for when its chat is open again.
  left(contact: Contact | null): void {
    if (this.recorder.state !== 'recording' || contact?.id === this.to) return
    this._over = true
    this._held = false
    this.recorder.hold()
  }

  async send(): Promise<void> {
    const { ui, recorder } = this
    if (this._sending) return
    const tapped = !this._held
    this._held = false
    const contact = ui.messenger.contacts.get(this.to!)!
    // Asked now: they may have gone out of reach since it was begun.
    const connects = !this.told && ui.attachments!.connects(contact)
    if (ui.whyNoFile(contact) !== null || connects) {
      recorder.hold()
      this.paint()
      return ui.askNote()
    }
    this._sending = true
    let recorded: Recorded | null = null
    try {
      recorded = await recorder.finish()
      if (recorded === null) ui.say('hold to talk, or tap to start')
      else {
        const to = ui.messenger.contacts.get(this.to!) ?? contact
        await ui.attachments!.sendNote(to, recorded, this.told)
      }
    } catch (err) {
      // Kept for another try, unless whoever it was for is gone.
      const gone = ui.messenger.contacts.get(this.to!) === null
      if (recorded !== null && (gone || !recorder.back(recorded))) {
        await recorder.tape.drop(recorded.file).catch(() => {})
      }
      ui.unsent(err as Error)
    } finally {
      if (tapped) await new Promise((resolve) => setTimeout(resolve, TWICE))
      this._sending = false
      if (recorder.state === 'off') this.to = null
      this.paint()
      ui.schedule()
    }
  }

  // Covers the text while there's one in the chat that's open.
  paint(): void {
    const on = this.on(this.ui.selected)
    const free = on && !this._held
    restyle(this.root, { display: on ? 'flex' : 'none', backgroundColor: filled() })
    restyle(this._discard, { display: free ? 'flex' : 'none' })
    if (!on) return
    const held = this.recorder.state === 'held'
    this._dot.style = { ...this._dot.style, opacity: held ? 0.4 : 1, transform: [{ scale: 1 }] }
    this._time.text = lasts(this.recorder.ms)
    this._hint.text = style.say(held ? 'not sent yet' : free ? '' : '‹ slide to cancel')
    this._hint.style = { ...this._hint.style, transform: [{ translateX: 0 }] }
  }

  _start(contact: Contact, told = false): void {
    const { ui, recorder } = this
    if (this._sending) return
    const whose = this.to === null ? null : ui.messenger.contacts.get(this.to)
    // Held for a chat that isn't there any more.
    if (recorder.state === 'held' && whose === null) recorder.cancel()
    if (recorder.state !== 'off') {
      if (whose === null || recorder.state !== 'held') return
      const { name } = ui.called(whose)
      return ui.say('your voice note to ' + name + " isn't sent yet. it's in that chat", [name])
    }
    ui.voices?.quiet()
    ui.say(null)
    this.to = contact.id
    this.told = told
    recorder.start(ui.attachments!.longest(contact)).then(
      (began) => {
        if (!began) ui.say('hold to talk, or tap to start')
      },
      ({ message }) => {
        ui.say(
          message === 'NOT_ALLOWED'
            ? "allow the microphone for ekho in your phone's settings"
            : "couldn't use the microphone. another app may be using it"
        )
      }
    )
  }

  _ondown(): void {
    const contact = this.ui.selected!
    this._down = Date.now()
    // Something to know first: said once the finger is up.
    this._over = this.ui.asksFirst(contact)
    if (this._over) return
    this._held = true
    this._start(contact)
  }

  _onmove(dx: number): void {
    if (this._over || !this._held || this.recorder.state !== 'recording') return
    this._hint.style = {
      ...this._hint.style,
      transform: [{ translateX: Math.min(0, dx / 2) }]
    }
    if (dx > -AWAY) return
    this._over = true
    this._held = false
    this.recorder.cancel()
  }

  // `stays`: it goes on with no finger on it.
  _onend(stays: boolean): void {
    if (this._over) {
      this._over = false
      const contact = this.ui.selected
      if (contact !== null && this.ui.asksFirst(contact)) this.ui.askNote()
      return
    }
    if (!this._held) return
    if (this.recorder.state === 'recording' && !stays) return void this.send()
    this._held = false
    this.paint()
    this.ui.schedule()
  }

  _onlevel(level: number): void {
    this._time.text = lasts(this.recorder.ms)
    const scale = 0.8 + Math.min(1, level * 2) * 0.8
    this._dot.style = { ...this._dot.style, transform: [{ scale }] }
  }
}

const MIC = {
  // In the middle of a line, and off the edge of the screen.
  marginRight: 10,
  marginBottom: 9,
  width: 40,
  height: 40,
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer'
}

const COVER = {
  position: 'absolute',
  left: 0,
  top: 0,
  bottom: 0,
  right: 0,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 10,
  paddingLeft: 14
}

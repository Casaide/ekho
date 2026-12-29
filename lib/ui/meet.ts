import type Ui from './index.ts'
import type Meeting from '../meet.ts'
import { keysSeed } from '../sigil.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  primary,
  clear,
  back,
  avatar,
  box,
  topBar,
  titled,
  crumbs,
  link
} from './kit.ts'
import style from './style.ts'

// `‹ ~/add in person`: someone next to you, the three words both phones
// show, and the two buttons. Nothing is saved until both people confirm.
export default class MeetScreen {
  ui: Ui
  root: any

  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._body = scroll({ padding: 18, gap: 14 })
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), titled(crumbs('~/', 'add in person'))]),
      this._body
    ])
  }

  render(): void {
    const meeting = this.ui.meeting
    const content = this._body.content
    clear(content)
    if (meeting === null) {
      const problem = this.ui.setup.bluetooth
        ? this.ui.bluetoothProblem()
        : 'bluetooth is off in ekho'
      content.appendChild(
        say(
          this.ui.nearby === null
            ? "this device can't use bluetooth."
            : problem !== null
              ? problem + '. turn it on to start looking.'
              : 'looking… keep the phones close. your friend taps add someone too.'
        )
      )
      // On the first run there's more to choose before leaving it.
      if (this.ui.onboarded && this.ui.swapKey() !== null) {
        content.appendChild(link('far away? swap keys', () => this._far()))
      }
      return
    }

    const name = meeting.card?.name ?? null
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 12 }, [
        avatar(keysSeed(meeting.card ?? {}), 38),
        view({ flex: 1, gap: 3 }, [
          text(name ?? style.say('connecting…'), {
            color: colors.text,
            fontSize: 15,
            fontWeight: 'bold'
          }),
          text(style.say('next to you'), { color: colors.muted, fontSize: 11 })
        ])
      ])
    )

    if (meeting.state === 'refused') {
      return content.appendChild(say("the words didn't match. nothing was saved."))
    }
    if (meeting.state === 'closed') {
      return content.appendChild(say('disconnected before you both confirmed. nothing was saved.'))
    }
    if (meeting.words === null) return

    content.appendChild(
      say(
        'check that ' +
          (name ?? 'their') +
          (name ? "'s" : '') +
          ' phone shows the same three words. you then save each other as contacts.'
      )
    )
    content.appendChild(
      view(
        { flexDirection: 'row', gap: 8 },
        meeting.words.map((word) =>
          view({ ...box(), flex: 1, alignItems: 'center', paddingVertical: 18 }, [
            text(word, { color: colors.accent, fontSize: 15, fontWeight: 'bold' })
          ])
        )
      )
    )

    if (meeting.state === 'comparing') {
      content.appendChild(
        view({ flexDirection: 'row', gap: 8 }, [
          button('they match', () => this.confirm(meeting), primary()),
          button("they don't", () => meeting.refuse(), chip(colors.muted))
        ])
      )
    } else if (meeting.state === 'waiting') {
      content.appendChild(say('waiting for ' + (name ?? 'them') + ' to confirm.'))
    }
  }

  // In place of looking for someone near.
  _far(): void {
    this.ui.goBack()
    this.ui.openSwap('')
  }

  confirm(meeting: Meeting): void {
    meeting.confirm()
    this.render()
  }
}

function say(value: string): any {
  return text(style.say(value), { color: colors.soft, fontSize: 13, lineHeight: 19 })
}

import type Ui from './index.ts'
import type Meeting from '../meet.ts'
import { keysSeed } from '../sigil.ts'
import {
  colors,
  view,
  text,
  scroll,
  action,
  clear,
  back,
  breathes,
  cardHeight,
  lettered,
  topBar,
  titled,
  crumbs,
  link
} from './kit.ts'
import { bluetoothFix } from './parts.ts'
import card from './card.ts'
import { held } from './ways.ts'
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
      topBar([back(() => this.ui.goBack()), titled(crumbs('someone beside you'))]),
      this._body
    ])
  }

  render(): void {
    const meeting = this.ui.meeting
    const content = this._body.content
    clear(content)
    if (meeting === null) {
      const fix = bluetoothFix(this.ui)
      if (fix !== null) return content.appendChild(fix)
      if (this.ui.nearby === null) {
        return content.appendChild(say("this device can't use bluetooth."))
      }
      content.appendChild(lettered(style.say('looking…'), 29, colors.ground))
      content.appendChild(say('both of you open this page, with the phones close.'))
      content.appendChild(this._table(null))
      // On the first run there's more to choose before leaving it.
      if (this.ui.onboarded && this.ui.swapKey() !== null) {
        content.appendChild(link('far away? swap keys', () => this._far()))
      }
      return
    }

    const name = meeting.card?.name ?? null
    if (meeting.words === null || meeting.state === 'refused' || meeting.state === 'closed') {
      // A name is theirs to choose: any letters, and long enough to wrap.
      content.appendChild(
        name === null
          ? lettered(style.say('connecting…'), 29, colors.ground)
          : text(name, style.title(27))
      )
      content.appendChild(this._table(meeting))
    }

    if (meeting.state === 'refused') {
      return content.appendChild(say("the words didn't match. nothing was saved."))
    }
    if (meeting.state === 'closed') {
      return content.appendChild(say('disconnected before you both confirmed. nothing was saved.'))
    }
    if (meeting.words === null) return

    const wide = Math.min((this.ui.compact ? this.ui.width : this.ui.width - 320) - 36, 420)
    content.appendChild(
      view({ borderRadius: 22, overflow: 'hidden', alignSelf: 'center' }, [
        card(keysSeed(meeting.card ?? {}), wide, { name: name ?? '?' })
      ])
    )
    content.appendChild(
      view(
        { alignItems: 'center', gap: 6, paddingVertical: 10 },
        meeting.words.map((word) => lettered(word, 34, colors.ground))
      )
    )
    content.appendChild(
      say(
        meeting.state === 'waiting'
          ? 'waiting for ' + (name ?? 'them') + ' to confirm.'
          : 'the same three words on both phones? then you save each other.'
      )
    )
    if (meeting.state === 'comparing') {
      content.appendChild(
        view({ marginHorizontal: -14 }, [action('they match', () => this.confirm(meeting))])
      )
      content.appendChild(
        view({ alignItems: 'center' }, [link("they don't match", () => meeting.refuse())])
      )
    }
  }

  // Your card on the table, and beside it a place for theirs.
  _table(meeting: Meeting | null): any {
    const wide = 128
    const place =
      meeting === null || meeting.card === null
        ? breathes(
            view({
              width: wide + 5,
              height: cardHeight(wide) + 5,
              borderRadius: 40,
              backgroundColor: colors.line,
              transform: [{ rotate: '6deg' }],
              marginLeft: -14,
              marginTop: 26
            })
          )
        : held(this.ui, keysSeed(meeting.card), wide, 6, { marginLeft: -14, marginTop: 26 })
    return view(
      {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingVertical: 36
      },
      [place, held(this.ui, this.ui.ownSeed(), wide, -6, { marginLeft: -14 })]
    )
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
  return text(style.say(value), { color: colors.soft, fontSize: 15, lineHeight: 21 })
}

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
  rule,
  back,
  avatar,
  box
} from './kit.ts'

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
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 10
        },
        [
          back(() => this.ui.goBack()),
          view({ flexDirection: 'row', flex: 1 }, [
            text('~/', { color: colors.muted, fontSize: 15, fontWeight: 'bold' }),
            text('add in person', { color: colors.text, fontSize: 15, fontWeight: 'bold' })
          ])
        ]
      ),
      rule(),
      this._body
    ])
  }

  render(): void {
    const meeting = this.ui.meeting
    const content = this._body.content
    clear(content)
    if (meeting === null) {
      content.appendChild(
        say(
          this.ui.nearby === null
            ? "this device can't use bluetooth."
            : 'looking for a phone close by. ask your friend to open add in person on their phone too, and keep the phones near each other.'
        )
      )
      return
    }

    const name = meeting.card?.name ?? null
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 12 }, [
        avatar(keysSeed(meeting.card ?? {})),
        view({ flex: 1, gap: 3 }, [
          text(name ?? 'connecting…', { color: colors.text, fontSize: 15, fontWeight: 'bold' }),
          text('next to you', { color: colors.muted, fontSize: 11 })
        ])
      ])
    )

    if (meeting.state === 'refused') {
      return content.appendChild(say("the words didn't match, so nothing was saved."))
    }
    if (meeting.state === 'closed') {
      return content.appendChild(
        say('the connection ended before you both confirmed, so nothing was saved.')
      )
    }
    if (meeting.words === null) return

    content.appendChild(
      say(
        'check that ' +
          (name ?? 'their') +
          (name ? "'s" : '') +
          ' phone shows the same three words. if they match, you both save each other and can message on any path.'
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
      content.appendChild(
        say(
          'waiting for ' + (name ?? 'them') + ' to confirm too. nothing is saved until you both do.'
        )
      )
    }
  }

  confirm(meeting: Meeting): void {
    meeting.confirm()
    this.render()
  }
}

function say(value: string): any {
  return text(value, { color: colors.soft, fontSize: 13, lineHeight: 19 })
}

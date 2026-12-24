import type Ui from './index.ts'
import type { Notice, Source } from '../updates.ts'
import { linesOf } from '../release.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  press,
  clear,
  label,
  back,
  heading,
  link,
  primary,
  titled,
  topBar
} from './kit.ts'
import style from './style.ts'

const RELEASES = 'https://github.com/Casaide/ekho/releases'

// Where an update comes from, and what a tap on its button does.
const PLACES: Record<Source, string> = {
  play: 'Google Play',
  store: 'your app store',
  github: 'GitHub'
}
const HOW: Record<Source, string> = {
  play: 'Updates come from Google Play, as for your other apps. It asks you first.',
  store: 'Updates come from the app store you got ekho from. A tap on update opens it.',
  github:
    'Updates come from GitHub. A tap on update downloads the new one in your browser, and you open it from there.'
}
const RESTART = 'It has downloaded. A restart closes ekho for a moment to put it in place.'

// One line over your chats: a newer ekho, or that this one is new. A tap on
// the words says what's new, the button gets it, and the cross puts it away.
// Where it comes from is said before the tap, as not everyone expects a store
// to open.
export function newsLine(ui: Ui, notice: Notice): any {
  const { kind, notes } = notice
  const small = [
    ...(kind === 'out' ? ['from ' + PLACES[ui.updates!.source!]] : []),
    ...(notes === '' ? [] : ["what's new ›"])
  ]
  const words = view({ gap: 2, ...(notes === '' ? {} : { cursor: 'pointer' }) }, [
    text(style.say(says(notice)), { color: colors.text, fontSize: 13 }, 1),
    ...(small.length === 0
      ? []
      : [
          view(
            { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
            small.map((words) => text(style.say(words), { color: colors.muted, fontSize: 11 }))
          )
        ])
  ])
  return view(
    {
      ...style.panel(),
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8,
      paddingRight: 4
    },
    [
      view({ flex: 1 }, [notes === '' ? words : press(words, () => ui.open('whats-new'))]),
      ...(kind === 'out' || kind === 'ready'
        ? [getIt(ui, notice, { ...chip(colors.accent), alignSelf: 'center' })]
        : []),
      ...(kind === 'downloading' ? [] : [away(ui)])
    ]
  )
}

// As big as a thumb needs, though the cross is small.
function away(ui: Ui): any {
  const box = { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }
  return press(
    view({ ...box, cursor: 'pointer' }, [text('×', { color: colors.muted, fontSize: 18 })]),
    () => ui.updates!.dismiss()
  )
}

export function says({ kind, version, percent }: Notice): string {
  if (kind === 'updated') return 'updated to ekho ' + version
  if (kind === 'ready') return 'ekho ' + version + ' is ready'
  if (kind === 'downloading') {
    return 'getting ekho ' + version + (percent === 0 ? '' : ' · ' + percent + '%')
  }
  return 'ekho ' + version + ' is out'
}

function getIt(ui: Ui, { kind }: Notice, look: object): any {
  return button(kind === 'ready' ? 'restart' : 'update', () => ui.actions.update(), look as any)
}

// `‹ ~/what's new`: what's in the newer ekho, if there is one, with the way to
// get it, then what's in this one.
export default class WhatsNew {
  ui: Ui
  root: any

  _body: any
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this._key = ''
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), titled(heading('~/', "what's new"))]),
      this._body
    ])
  }

  render(): void {
    const { updates } = this.ui
    if (updates === null) return
    updates.seen()
    const { out, build } = updates
    // Read where it is, not sent back to the top as chats come in.
    const key = [out?.kind, out?.version, out?.notes, build.version].join()
    if (key === this._key) return
    this._key = key

    const content = this._body.content
    clear(content)
    if (out !== null) {
      content.appendChild(title(says({ ...out, percent: 0 })))
      if (out.kind !== 'downloading') {
        const how = out.kind === 'ready' ? RESTART : HOW[updates.source!]
        content.appendChild(text(style.say(how), { color: colors.soft, fontSize: 13 }))
      }
      if (out.kind !== 'downloading') content.appendChild(getIt(this.ui, out, primary()))
      for (const line of drawn(out.notes)) content.appendChild(line)
    }
    if (build.notes !== '') {
      content.appendChild(title('ekho ' + build.version + ' · the one you have'))
      for (const line of drawn(build.notes)) content.appendChild(line)
    }
    content.appendChild(
      link('every version ›', () => this.ui.actions.openUrl(RELEASES), {
        color: colors.muted,
        fontSize: 12,
        paddingVertical: 12
      })
    )
  }
}

function title(value: string): any {
  return text(style.say(value), {
    color: colors.text,
    fontSize: 16,
    fontWeight: 'bold',
    paddingTop: 6
  })
}

function drawn(notes: string): any[] {
  // The screen's own name says the first one.
  const lines = linesOf(notes).filter((l) => l.kind !== 'heading' || l.text !== "What's new")
  return lines.map(({ kind, lead, text: said }) => {
    if (kind === 'heading') return label(said.toLowerCase())
    return view({ gap: 2, paddingVertical: 4 }, [
      ...(lead === ''
        ? []
        : [text(lead, { color: colors.text, fontSize: 14, fontWeight: 'bold' })]),
      ...(said === '' ? [] : [text(said, { color: colors.soft, fontSize: 13 })])
    ])
  })
}

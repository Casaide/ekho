import type Ui from './index.ts'
import type { Contact, Kept } from '../types.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  primary,
  press,
  pathRow,
  group,
  clear,
  label,
  link,
  back
} from './kit.ts'
import { titleBar } from './radio.ts'
import style from './style.ts'

const CALLED: Record<Kept, string> = { month: 'a month', all: 'everything' }

// How long private chats are kept: `~/settings/kept` for all of them, and the
// same for one chat, from its info, with deleting its messages by hand.
export default class KeptScreen {
  ui: Ui
  root: any

  // For the chat selected, or for all of them.
  _one: boolean
  _back: any
  _body: any
  // Asked to be sure: before a choice that removes some now, and before all of
  // them go.
  _sure: { kept: Kept | null } | 'delete' | null

  constructor(ui: Ui, one: boolean) {
    this.ui = ui
    this._one = one
    this._sure = null
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 12 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'older messages'), this._body])
  }

  // Off the page: nothing half agreed to is left.
  left(): void {
    this._sure = null
  }

  render(): void {
    const trimmer = this.ui.trimmer!
    const contact = this._one ? this.ui.selected : null
    if (this._one && contact === null) return
    const { content } = this._body
    this._back.style = {
      ...this._back.style,
      display: this.ui.compact || this._one ? 'flex' : 'none'
    }
    clear(content)
    const add = (node: any) => content.appendChild(node)

    const now = contact === null ? trimmer.kept : contact.kept
    add(note(contact === null ? 'how much of your private chats this phone keeps.' : 'this chat.'))
    const choices: (Kept | null)[] = contact === null ? ['month', 'all'] : [null, 'month', 'all']
    add(
      view(
        { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        choices.map((kept) =>
          button(
            kept === null ? 'as the others' : CALLED[kept],
            () => this._choose(contact, kept),
            kept === now ? primary() : chip(colors.muted)
          )
        )
      )
    )
    if (this._sure !== null && this._sure !== 'delete') this._ask(add, contact, this._sure.kept)
    else if (contact !== null && contact.kept === null) {
      add(note('the others: ' + CALLED[trimmer.keptIn(contact)] + '.'))
    }

    add(note('a month: older messages go by themselves, with their photos.'))
    add(note('everything: they stay until you delete them.'))
    add(
      note(
        "only your copy goes, here and on your linked computer, if its ekho is up to date. the other person keeps theirs. what you haven't read, or wasn't sent, stays."
      )
    )
    add(
      note(
        "ekho can't clear these: photos in your downloads, backups made before, what an always-on device kept from irc, and its own files of what you wrote on your computer."
      )
    )
    if (contact !== null) this._delete(add, contact)
    else this._own(add)
  }

  // Chats with a choice of their own, each a tap from it.
  _own(add: (node: any) => void): void {
    const own = this.ui.messenger.contacts.all().filter((c) => c.kept !== null)
    if (own.length === 0) return
    add(label('kept in their own way'))
    add(
      group(
        own.map((c) => {
          const { name } = this.ui.called(c)
          return pathRow(name, '', CALLED[c.kept!], colors.text, () => this.ui.openKept(c), null, [
            name
          ])
        })
      )
    )
  }

  _delete(add: (node: any) => void, contact: Contact): void {
    if (this.ui.messenger.thread(contact).length === 0) return
    if (this._sure !== 'delete') {
      return add(link('delete the messages', () => this._be('delete'), { color: colors.failed }))
    }
    add(note("the messages in this chat go for good. ekho can't bring them back.", colors.text))
    add(
      this._yes('yes, delete them', () => {
        this.ui.trimmer!.clear(contact)
      })
    )
  }

  // Which would go now: said before they do.
  _ask(add: (node: any) => void, contact: Contact | null, kept: Kept | null): void {
    const count = this.ui.trimmer!.older(contact)
    const [some, they] =
      count === 1
        ? ['1 message is older than a month. it goes', 'it']
        : [count + ' messages are older than a month. they go', 'them']
    add(note(some + " now, for good. ekho can't bring " + they + ' back.', colors.text))
    add(this._yes('yes, keep a month', () => this._keep(contact, kept)))
  }

  _yes(words: string, run: () => void): any {
    return view({ flexDirection: 'row', alignItems: 'center', gap: 18 }, [
      button(
        words,
        () => {
          this._sure = null
          run()
          this.ui.render()
        },
        chip(colors.failed)
      ),
      link('not now', () => this._be(null))
    ])
  }

  _be(sure: 'delete' | null): void {
    this._sure = sure
    this.ui.render()
  }

  // One that removes messages now is asked about first.
  _choose(contact: Contact | null, kept: Kept | null): void {
    const trimmer = this.ui.trimmer!
    const month = (kept ?? trimmer.kept) === 'month'
    this._sure = month && trimmer.older(contact) > 0 ? { kept } : null
    if (this._sure === null) this._keep(contact, kept)
    this.ui.render()
  }

  _keep(contact: Contact | null, kept: Kept | null): void {
    if (contact === null) this.ui.trimmer!.choose(kept!)
    else this.ui.trimmer!.chooseFor(contact, kept)
  }
}

function note(words: string, color = colors.muted): any {
  return text(style.say(words), { color, fontSize: 12, lineHeight: 18 })
}

// One line over your chats, until you say which.
export function keptLine(ui: Ui): any {
  return press(
    view({ ...style.panel(), paddingVertical: 10, cursor: 'pointer' }, [
      text(style.say('keep older private messages? ›'), { color: colors.text, fontSize: 13 }, 1)
    ]),
    () => ui.open('kept')
  )
}

import native from 'bare-native'
import type Ui from './index.ts'
import type { Code } from '../qr-image.ts'
import { npub, shortNpub, toKey } from '../npub.ts'
import {
  colors,
  view,
  text,
  scroll,
  redraw,
  input,
  back,
  button,
  action,
  press,
  clear,
  drawings,
  fitOnApple,
  primary,
  topBar,
  titled
} from './kit.ts'
import type { Content } from './kit.ts'
import card from './card.ts'
import traits from '../cards/traits.ts'
import { keysSeed } from '../sigil.ts'
import style from './style.ts'

const { Clipboard, Image } = native

// How long after the last letter of a name its card is drawn again.
const SETTLED = 300

// Adding someone who isn't here: your key for them, and theirs for you. Nobody
// gets through until both have added each other, so each of you does it.
export default class SwapScreen {
  ui: Ui
  root: any

  _body: any
  _key: any
  _name: any
  _wrong: string | null
  // Where their card goes, with what draws it under it.
  _slot: any
  _card: any
  _dealt: string
  _code: { key: string; code: Code | null } | null
  _timer: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui
    this._wrong = null
    this._code = null
    this._timer = null
    this._key = input('their key (npub1…)', { exact: ['npub1'] })
    this._key.returnKeyType = 'next'
    this._key.on('submit', () => this._name.focus())
    this._name = input('their name')
    this._name.returnKeyType = 'done'
    this._name.on('submit', () => this._add())
    this._key.on('change', () => this._deal())
    // Drawing it takes a moment: once they've stopped typing, not a letter at a
    // time.
    this._name.on('change', () => {
      if (this._timer !== null) clearTimeout(this._timer)
      this._timer = setTimeout(() => {
        this._timer = null
        if (this.ui.page === 'swap' && !this._card.destroyed) this._deal()
      }, SETTLED)
    })
    this._dealt = ''
    this._card = view({})
    this._slot = view(
      { borderRadius: 22, borderWidth: 1.5, borderColor: colors.edge, overflow: 'hidden' },
      [this._card, view({ padding: 14, gap: 10 }, [this._key, this._name])]
    )
    this._body = scroll({ padding: 18, gap: 14 })
    this.root = view({ flex: 1 }, [
      topBar([
        back(() => this.ui.back()),
        titled(
          text(style.say('someone far away'), {
            color: colors.text,
            fontSize: 18,
            fontWeight: 'bold'
          })
        )
      ]),
      this._body
    ])
  }

  // With a key pasted somewhere else, or none.
  opened(key: string): void {
    this._wrong = null
    this._key.value = key
    this._name.value = ''
  }

  render(): void {
    redraw(this._body.content, [this._slot], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const own = this.ui.swapKey()
    if (own === null) {
      content.appendChild(says('add people by key on your phone.'))
      return
    }
    if (!this.ui.setup.nostr) {
      content.appendChild(says('this needs nostr.'))
      content.appendChild(row([button('turn on nostr', () => this._turnOn(), primary())]))
      return
    }
    content.appendChild(this._yours(own))
    content.appendChild(this._slot)
    this._deal()
    if (this._wrong !== null) content.appendChild(says(this._wrong, colors.failed))
    content.appendChild(view({ marginHorizontal: -14 }, [action('add', () => this._add())]))
    content.appendChild(says('you can write once you both add each other.', colors.soft))
  }

  // Your card turned over: the code to scan, or the key to send.
  _yours(own: string): any {
    if (this._code?.key !== own) this._code = { key: own, code: this.ui.code(npub(own)) }
    const { code } = this._code
    const seed = this.ui.ownSeed()
    const [paper, ink] = traits(seed).paper
    const wide = this._across()
    const name = this.ui.profiling?.profiles.mine?.name || this.ui.suggestedName()?.name || 'you'
    const back = view({ borderRadius: 22, overflow: 'hidden', backgroundColor: paper }, [
      strip(seed, wide, 74),
      view({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 }, [
        view({ flex: 1, gap: 4 }, [
          text(name, { color: ink, fontSize: 26, fontWeight: '700' }, 1),
          text(shortNpub(own), { color: ink, fontSize: 14 }, 1),
          view({ height: 8 }),
          press(
            view(
              {
                alignSelf: 'flex-start',
                paddingHorizontal: 16,
                paddingVertical: 11,
                borderRadius: 14,
                backgroundColor: ink,
                cursor: 'pointer'
              },
              [text(style.say('copy key'), { color: paper, fontSize: 16, fontWeight: '600' })]
            ),
            () => Clipboard.setString(npub(own))
          )
        ]),
        ...(code === null ? [] : [scan(code)])
      ])
    ])
    return back
  }

  // Theirs: an empty place for a card until their key is in, then the card
  // that key draws, the one they see too.
  _deal(): void {
    const key = toKey(this._key.value)
    const name = this._name.value.trim()
    const as = [key, name, this._across()].join()
    if (as === this._dealt && !this._slot.children[0]?.destroyed) return
    this._dealt = as
    clear(this._card)
    const wide = this._across()
    if (key !== null) {
      return this._card.appendChild(card(keysSeed({ nostr: key }), wide, { name: name || '?' }))
    }
    this._card.appendChild(
      view({ height: 96, alignItems: 'center', justifyContent: 'center' }, [
        text(style.say('their card'), { color: colors.muted, fontSize: 17 })
      ])
    )
  }

  _across(): number {
    return Math.min((this.ui.compact ? this.ui.width : this.ui.width - 320) - 36, 560)
  }

  _turnOn(): void {
    this.ui.actions.setNostr(true)
    this.render()
  }

  _add(): void {
    const key = toKey(this._key.value)
    if (key === null) this._wrong = "that isn't a key. it starts with npub1."
    else if (key === this.ui.swapKey()) this._wrong = "that's your own key. paste theirs."
    else {
      const contact = this.ui.messenger.addByKey(key, this._name.value.trim())
      this.opened('')
      // Theirs in its place: there's nothing here to come back to.
      this.ui.back()
      return this.ui.showInfo(contact)
    }
    this.render()
  }
}

function row(children: any[]): any {
  return view({ flexDirection: 'row' }, children)
}

function says(words: string, color: string = colors.muted): any {
  return text(style.say(words, ['npub1']), { color, fontSize: 14, lineHeight: 20 })
}

// The landscape of someone's card, along the top of something.
function strip(seed: string, width: number, height: number): any {
  const image = new Image()
  image.style = { width, height }
  const file = drawings()?.land(seed, Math.round(width), height) ?? null
  if (file !== null) image.source = file
  return image
}

// A code to scan, on white whatever the page is.
function scan({ source }: Code): any {
  const image = new Image()
  image.style = { width: 150, height: 150, resizeMode: 'cover' }
  image.source = source
  fitOnApple(image)
  return view({ padding: 8, borderRadius: 14, backgroundColor: '#FFFFFF' }, [image])
}

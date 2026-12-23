import { view, text, press, scroll, detach } from './kit.ts'
import style from './style.ts'

export interface Offer {
  key: string
  // Their square, if it's someone.
  face: (() => any) | null
  label: string
  // Said beside it, quieter.
  about: string
  // The one Return takes.
  lit: boolean
  take: () => void
}

// What could complete the word being typed, over the conversation just above
// the message box: a row each, narrowing with every letter, and a tap takes
// one. A tap anywhere else puts it away until that word is done with.
export default class Offers {
  root: any
  open: boolean
  offers: Offer[]

  _away: boolean
  _above: number
  _panel: any
  _list: any
  _rows: Map<string, Row>

  constructor() {
    this.open = false
    this.offers = []
    this._away = false
    this._above = 0
    this._list = scroll({}, { flex: 1 })
    this._rows = new Map()
    const away = press(view({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }), () =>
      this.dismiss()
    )
    this._panel = view(style.offers.panel(0), [this._list])
    this.root = view({ ...style.offers.over(0), display: 'none' }, [away, this._panel])
  }

  // Clear of the message box, which grows as you type.
  over(above: number): void {
    this._above = above
    this._place()
  }

  // Those there are now; none, and it's gone.
  show(offers: Offer[]): void {
    if (offers.length === 0) this._away = false
    this.offers = this._away ? [] : offers
    const { offers: now } = this
    const changed = now.map((o) => o.key).join('\n') !== [...this._rows.keys()].join('\n')
    this.open = now.length > 0
    if (changed) this._list.contentOffset = { y: 0 }

    // Rows still wanted are kept: a face is many views, and this runs on every
    // letter typed.
    const rows = new Map(now.map((o) => [o.key, this._rows.get(o.key) ?? row()]))
    for (const [key, { node }] of this._rows) {
      if (!rows.has(key)) node.destroy()
      else if (changed) detach(node)
    }
    this._rows = rows
    for (const offer of now) {
      const one = rows.get(offer.key)!
      one.fill(offer)
      if (changed) this._list.content.appendChild(one.node)
    }
    if (this.open) this._panel.style = style.offers.panel(now.length)
    this._place()
  }

  dismiss(): void {
    if (!this.open) return
    this._away = true
    this.show(this.offers)
  }

  // Another conversation: whatever was put away was in the last one.
  reset(): void {
    this._away = false
    this.show([])
  }

  _place(): void {
    this.root.style = {
      ...style.offers.over(this._above),
      display: this.open ? 'flex' : 'none'
    }
  }
}

interface Row {
  node: any
  fill: (offer: Offer) => void
}

function row(): Row {
  let offer: Offer | null = null
  const look = style.offers.row(false)
  const label = text('', look.label, 1)
  const about = text('', look.about, 1)
  const node = press(view(look.box, [label, about]), () => offer!.take())
  const fill = (next: Offer) => {
    if (offer === null && next.face !== null) node.insertBefore(next.face(), label)
    if (offer?.lit !== next.lit) node.style = { ...node.style, ...style.offers.row(next.lit).box }
    offer = next
    label.text = next.label
    about.text = next.about
  }
  return { node, fill }
}

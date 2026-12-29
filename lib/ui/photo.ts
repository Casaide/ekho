import native from 'bare-native'
import type Ui from './index.ts'
import { displayName } from '../contacts.ts'
import { icon } from './icons.ts'
import {
  colors,
  view,
  text,
  clear,
  back,
  button,
  chip,
  topBar,
  titled,
  fitOnApple,
  clock,
  dayLabel
} from './kit.ts'
import style from './style.ts'

const { Image } = native

// A photo from a chat, as large as the screen: whose it is, and for one of
// theirs a way to open the file itself, in the app for photos.
export default class PhotoScreen {
  ui: Ui
  root: any

  _bar: any
  _stage: any
  // What's shown, so a redraw doesn't make it blink.
  _shown: Ui['looking']
  _image: any

  constructor(ui: Ui) {
    this.ui = ui
    this._bar = view({})
    this._stage = view({ flex: 1, padding: 8 })
    this._shown = null
    this._image = null
    this.root = view({ flex: 1 }, [this._bar, this._stage])
  }

  render(): void {
    const { looking, selected, attachments } = this.ui
    if (looking === null || looking === this._shown) return
    const { msg, photo, away } = looking
    this._shown = looking
    const record = attachments?.of(msg) ?? null
    const from = msg.state !== 'received' ? 'you' : selected === null ? '' : displayName(selected)
    const { name } = msg.file!
    const now = this.ui.messenger.now()
    const about = dayLabel(msg.time, now) + ' ' + clock(msg.time) + ' · ' + name
    clear(this._bar)
    this._bar.appendChild(
      topBar([
        back(() => this.ui.back()),
        titled(
          text(from, { color: colors.text, fontSize: 18, fontWeight: 'bold' }, 1),
          text(style.say(about, [name]), { color: colors.muted, fontSize: 12 }, 1)
        ),
        ...(away ? [icon('message', () => this.ui.showMessage(msg))] : []),
        ...(record !== null && record.way === 'in' && record.saved !== null
          ? [button('open', () => this.ui.openFile(record), chip(colors.accent))]
          : [])
      ])
    )
    clear(this._stage)
    const image = new Image()
    image.style = { flex: 1, width: '100%', resizeMode: 'contain' }
    image.source = photo.large
    fitOnApple(image)
    // Undecodable: an empty screen, with the way back and to the file.
    image.on('error', () => {})
    this._image = image
    this._stage.appendChild(image)
  }

  // The large one came: in place of the small, with nothing else redrawn.
  pictured(): void {
    const { looking } = this.ui
    if (looking === null || looking !== this._shown) return
    if (this._image.source !== looking.photo.large) this._image.source = looking.photo.large
  }
}

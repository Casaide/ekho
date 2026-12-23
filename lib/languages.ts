import EventEmitter from 'bare-events'
import type Translator from './translator.ts'

export interface Language {
  code: string
  name: string
}

// The languages what you type can go out in, each with a model of its own
// (lib/bergamot.ts), fetched when first picked. `fetch` asks which there
// are; until it's known, or with no internet, those there have been all
// along are offered. One model is loaded at a time: they're big.
//
// Events: change, when the list or a translator's state changed; translated,
// when one has something back.
export default class Languages extends EventEmitter {
  open: (code: string) => Translator
  fetch: () => Promise<string[]>
  codes: string[]

  _translators: Map<string, Translator>
  _asked: boolean

  constructor(
    open: (code: string) => Translator,
    opts: { fetch?: () => Promise<string[]>; codes?: string[] } = {}
  ) {
    super()
    this.open = open
    this.fetch = opts.fetch ?? (async () => [])
    this.codes = opts.codes ?? KNOWN
    this._translators = new Map()
    this._asked = false
  }

  // By name, those we have a name for.
  get all(): Language[] {
    return this.codes
      .filter((code) => NAMES[code] !== undefined)
      .map((code) => ({ code, name: NAMES[code] }))
      .sort((a, b) => (a.name < b.name ? -1 : 1))
  }

  // Ask which there are, once; again next time if it couldn't be asked.
  async load(): Promise<void> {
    if (this._asked) return
    this._asked = true
    try {
      const codes = await this.fetch()
      if (codes.length === 0) return
      this.codes = codes
      this.emit('change')
    } catch {
      this._asked = false
    }
  }

  // The translator into a language, not started.
  to(code: string): Translator {
    let translator = this._translators.get(code)
    if (translator === undefined) {
      translator = this.open(code)
      translator.on('change', () => this.emit('change'))
      translator.on('translated', () => this.emit('translated'))
      this._translators.set(code, translator)
    }
    return translator
  }

  // Start one, unloading any other.
  start(code: string): void {
    for (const [other, translator] of this._translators) {
      if (other !== code && translator.state !== 'off') translator.stop()
    }
    const translator = this.to(code)
    if (translator.state === 'off' || translator.state === 'failed') translator.start()
  }

  // For when ekho ends (Translator.close).
  close(): void {
    for (const translator of this._translators.values()) translator.close()
  }
}

export function languageName(code: string): string {
  return NAMES[code] ?? code
}

const KNOWN = ['ar', 'bg', 'cs', 'es', 'fr', 'it', 'ja', 'pt', 'ru', 'zh-Hans']

const NAMES: Record<string, string> = {
  ar: 'Arabic',
  az: 'Azerbaijani',
  be: 'Belarusian',
  bg: 'Bulgarian',
  bn: 'Bengali',
  bs: 'Bosnian',
  ca: 'Catalan',
  cs: 'Czech',
  da: 'Danish',
  de: 'German',
  el: 'Greek',
  es: 'Spanish',
  et: 'Estonian',
  fa: 'Persian',
  fi: 'Finnish',
  fr: 'French',
  gu: 'Gujarati',
  he: 'Hebrew',
  hi: 'Hindi',
  hr: 'Croatian',
  hu: 'Hungarian',
  id: 'Indonesian',
  is: 'Icelandic',
  it: 'Italian',
  ja: 'Japanese',
  kn: 'Kannada',
  ko: 'Korean',
  lt: 'Lithuanian',
  lv: 'Latvian',
  ml: 'Malayalam',
  ms: 'Malay',
  nb: 'Norwegian',
  nl: 'Dutch',
  nn: 'Norwegian Nynorsk',
  no: 'Norwegian',
  pl: 'Polish',
  pt: 'Portuguese',
  ro: 'Romanian',
  ru: 'Russian',
  sk: 'Slovak',
  sl: 'Slovenian',
  sq: 'Albanian',
  sr: 'Serbian',
  sv: 'Swedish',
  ta: 'Tamil',
  te: 'Telugu',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  vi: 'Vietnamese',
  'zh-Hans': 'Chinese',
  'zh-Hant': 'Chinese (traditional)'
}

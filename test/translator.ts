import tap from 'bare-tap'
import Translator, { bulgarian, cyrillic, forModel } from '../lib/translator.ts'
import Languages from '../lib/languages.ts'
import { pickFiles, targets } from '../lib/bergamot.ts'
import { settle } from './helpers.ts'

const { test } = tap

const files = { model: 'm', srcVocab: 'v', dstVocab: 'v' }

function translator(batches: string[][] = []) {
  const tr = new Translator(
    async (onprogress) => {
      onprogress(0.5)
      onprogress(1)
      return files
    },
    async () => ({
      runBatch: async (texts: string[]) => {
        batches.push(texts)
        return texts.map((t) => 'en:' + t)
      },
      unload: async () => {}
    }),
    { detect: bulgarian, prepare: forModel }
  )
  return tr
}

test('Bulgarian is told from English by its letters', (t) => {
  t.ok(bulgarian('Да аз днеска за 6 часа го вдигнах'))
  t.ok(bulgarian('Обиждам лесно'))
  t.notOk(bulgarian('claude ? codex ?'))
  t.notOk(bulgarian('ok'))
  t.ok(bulgarian('В malla колко е hop to gw'), 'English terms in a Bulgarian line')
  t.ok(bulgarian('и hops to gateway в malla'), 'two Cyrillic words, however short')
  t.notOk(bulgarian('see you в 9'), 'one letter alone isn’t enough')
})

test('once on, a Bulgarian message comes back in English', async (t) => {
  const batches: string[][] = []
  const tr = translator(batches)
  const states: string[] = []
  tr.on('change', () => states.push(tr.state))
  const done: string[][] = []
  tr.on('translated', (texts: string[]) => done.push(texts))

  tr.want(['Обиждам лесно'])
  t.equal(tr.translation('Обиждам лесно'), null, 'not until the model is in')
  await tr.start()
  t.deepStrictEqual([...new Set(states)], ['downloading', 'loading', 'on'])

  tr.want(['Обиждам лесно', 'hello there'])
  await settle()
  t.equal(tr.translation('hello there'), null, 'English is left alone')
  t.deepStrictEqual(done, [['Обиждам лесно']])
  t.equal(tr.translation('Обиждам лесно'), 'en:Обиждам лесно')
  t.deepStrictEqual(batches, [['Обиждам лесно']], 'translated once')
})

test('a failed download says why, and can be tried again', async (t) => {
  let tries = 0
  const tr = new Translator(
    async () => {
      if (tries++ === 0) throw new Error('offline')
      return files
    },
    async () => ({ runBatch: async (texts: string[]) => texts, unload: async () => {} })
  )
  await tr.start()
  t.equal(tr.state, 'failed')
  t.equal(tr.error, 'offline')
  await tr.start()
  t.equal(tr.state, 'on')
})

// A model that says when it's unloaded, and never answers a batch.
function stuck(unloaded: string[], name = 'model') {
  return new Translator(
    async () => files,
    async () => ({
      runBatch: () => new Promise<string[]>(() => {}),
      unload: async () => unloaded.push(name)
    })
  )
}

test('closed, the model is unloaded at once, even with a batch under way', async (t) => {
  const unloaded: string[] = []
  const tr = stuck(unloaded)
  await tr.start()
  tr.translate('Обиждам лесно')
  await settle()
  t.ok(tr.pending('Обиждам лесно'))
  tr.close()
  t.deepStrictEqual(unloaded, ['model'], 'before close returned')
})

test('closed while being turned off, the model is unloaded too', async (t) => {
  const unloaded: string[] = []
  const tr = stuck(unloaded)
  await tr.start()
  tr.translate('Обиждам лесно')
  await settle()
  tr.stop()
  t.deepStrictEqual(unloaded, [], 'it waits for its batch')
  tr.close()
  t.deepStrictEqual(unloaded, ['model'])
})

test('closed while its model loads, the model is unloaded once it’s in', async (t) => {
  const unloaded: string[] = []
  const model = {
    runBatch: async (texts: string[]) => texts,
    unload: async () => unloaded.push('model')
  }
  let loaded = (_model: typeof model) => {}
  const tr = new Translator(
    async () => files,
    () => new Promise((resolve) => (loaded = resolve))
  )
  const starting = tr.start()
  await settle()
  t.equal(tr.state, 'loading')
  tr.close()
  loaded(model)
  await starting
  t.deepStrictEqual(unloaded, ['model'])
})

test('closed with a batch that then comes back, nobody is told and it’s unloaded once', async (t) => {
  const unloaded: string[] = []
  const told: string[][] = []
  let answer = (_texts: string[]) => {}
  const tr = new Translator(
    async () => files,
    async () => ({
      runBatch: () => new Promise<string[]>((resolve) => (answer = resolve)),
      unload: async () => unloaded.push('model')
    })
  )
  tr.on('translated', (texts: string[]) => told.push(texts))
  await tr.start()
  tr.translate('Обиждам лесно')
  await settle()
  const stopping = tr.stop()
  tr.close()
  answer(['I offend easily'])
  await stopping
  await settle()
  t.deepStrictEqual(unloaded, ['model'])
  t.deepStrictEqual(told, [])
})

test('closing the languages unloads the one in use', async (t) => {
  const unloaded: string[] = []
  const languages = new Languages((code) => stuck(unloaded, code))
  languages.start('bg')
  await settle()
  languages.close()
  t.deepStrictEqual(unloaded, ['bg'])
})

test('the newest released model of a pair is picked, with its vocabulary', (t) => {
  const at = (location: string) => ({ location, size: 1 })
  const records = [
    {
      name: 'model.bgen.intgemm.alphas.bin',
      fromLang: 'bg',
      toLang: 'en',
      fileType: 'model',
      version: '1.0',
      attachment: at('a')
    },
    {
      name: 'model.bgen.intgemm.alphas.bin',
      fromLang: 'bg',
      toLang: 'en',
      fileType: 'model',
      version: '2.0',
      attachment: at('b')
    },
    {
      name: 'model.bgen.intgemm.alphas.bin',
      fromLang: 'bg',
      toLang: 'en',
      fileType: 'model',
      version: '3.0',
      filter_expression: 'nightly',
      attachment: at('c')
    },
    {
      name: 'vocab.bgen.spm',
      fromLang: 'bg',
      toLang: 'en',
      fileType: 'vocab',
      version: '2.0',
      attachment: at('d')
    },
    {
      name: 'model.enbg.intgemm.alphas.bin',
      fromLang: 'en',
      toLang: 'bg',
      fileType: 'model',
      version: '9.0',
      attachment: at('e')
    }
  ]
  const pick = pickFiles(records, 'bg', 'en')!
  t.equal(pick.model.attachment!.location, 'b')
  t.equal(pick.srcVocab.name, 'vocab.bgen.spm')
  t.equal(pick.dstVocab.name, 'vocab.bgen.spm')
  t.equal(pickFiles(records, 'bg', 'de'), null)
  t.deepStrictEqual(targets(records, 'bg'), ['en'], 'only what has a whole model')
})

test('any text can be translated when asked, Latin Bulgarian spelled in Cyrillic first', async (t) => {
  const batches: string[][] = []
  const tr = translator(batches)
  await tr.start()

  tr.want(['eiiiii kvo gotvite ?'])
  await settle()
  t.equal(tr.translation('eiiiii kvo gotvite ?'), null, 'not taken for Bulgarian by itself')
  t.deepStrictEqual(batches, [])

  tr.translate('eiiiii kvo gotvite ?')
  await settle()
  t.deepStrictEqual(batches, [['еиииии кво готвите ?']])
  t.equal(tr.translation('eiiiii kvo gotvite ?'), 'en:еиииии кво готвите ?')
})

test('Latin Bulgarian in Cyrillic: letters, pairs and chat habits', (t) => {
  t.equal(cyrillic('Zdravei, kak si?'), 'Здравеи, как си?')
  t.equal(cyrillic('shte doida v 6'), 'ще доида в 6')
  t.equal(cyrillic('4akai, 6efe'), 'чакаи, шефе')
  t.equal(cyrillic('Zhivotat e hubav'), 'Животат е хубав')
})

test('translations are kept, and the next session needs no model run', async (t) => {
  const store = new Map<string, string>()
  const kept = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => store.set(k, v)
  }
  const first: string[][] = []
  const one = new Translator(
    async () => files,
    async () => ({
      runBatch: async (texts: string[]) => (first.push(texts), texts.map((x) => 'en:' + x)),
      unload: async () => {}
    }),
    { detect: bulgarian, kept }
  )
  await one.start()
  one.want(['Обиждам лесно'])
  await new Promise((r) => setTimeout(r, 100))

  const second: string[][] = []
  const two = new Translator(
    async () => files,
    async () => ({
      runBatch: async (texts: string[]) => (second.push(texts), texts),
      unload: async () => {}
    }),
    { detect: bulgarian, kept }
  )
  await two.start()
  two.want(['Обиждам лесно'])
  await new Promise((r) => setTimeout(r, 100))
  t.equal(two.translation('Обиждам лесно'), 'en:Обиждам лесно')
  t.deepStrictEqual(second, [], 'from what was kept')
})

test('a store that fails to read or keep a translation stops nothing', async (t) => {
  const rejected: unknown[] = []
  const onrejected = (err: unknown) => rejected.push(err)
  Bare.on('unhandledRejection', onrejected)
  t.teardown(() => Bare.off('unhandledRejection', onrejected))

  const closed = () => Promise.reject(new Error('store closed'))
  const kept = {
    get: (k: string) => (k === 'Обиждам лесно' ? closed() : Promise.resolve(null)),
    put: closed
  }
  const tr = new Translator(
    async () => files,
    async () => ({
      runBatch: async (texts: string[]) => texts.map((x) => 'en:' + x),
      unload: async () => {}
    }),
    { detect: bulgarian, kept }
  )
  await tr.start()
  tr.want(['Обиждам лесно', 'Добро утро'])
  await new Promise((r) => setTimeout(r, 100))
  t.equal(tr.translation('Обиждам лесно'), 'en:Обиждам лесно', 'translated though unread')
  t.equal(tr.translation('Добро утро'), 'en:Добро утро', 'translated though not kept')

  tr.want(['Как си днес'])
  await new Promise((r) => setTimeout(r, 100))
  t.equal(tr.translation('Как си днес'), 'en:Как си днес', 'and the next one too')
  t.equal(rejected.length, 0, 'nothing left unhandled')
})

test('the newest asked go first, and only so many wait', async (t) => {
  const batches: string[][] = []
  const tr = translator(batches)
  const texts = Array.from({ length: 70 }, (_, i) => 'съобщение ' + i)
  tr.want(texts)
  await tr.start()
  t.deepStrictEqual(batches[0], texts.slice(-8).reverse(), 'the newest first')
  await new Promise((r) => setTimeout(r, 600))
  t.equal(batches.flat().length, 60, 'the oldest ten dropped')
})

test('what was translated before comes back at once, before the model is asked', async (t) => {
  const kept = new Map(
    Array.from({ length: 20 }, (_, i) => ['Добро утро ' + i, 'Good morning ' + i])
  )
  let answer = () => {}
  const tr = new Translator(
    async () => files,
    async () => ({
      runBatch: (texts: string[]) =>
        new Promise<string[]>((resolve) => (answer = () => resolve(texts.map(() => 'New')))),
      unload: async () => {}
    }),
    {
      detect: bulgarian,
      kept: { get: async (text) => kept.get(text) ?? null, put: async () => {} }
    }
  )
  await tr.start()
  const done: string[][] = []
  tr.on('translated', (texts: string[]) => done.push(texts))
  tr.want(['Ново съобщение', ...kept.keys()])
  t.ok(tr.pending('Добро утро 3'))
  await settle()
  t.equal(done.length, 1)
  t.equal(done[0].length, 20, 'all together')
  t.notOk(tr.pending('Добро утро 3'))
  t.ok(tr.pending('Ново съобщение'), 'with the model')
  answer()
  await settle()
  t.equal(tr.translation('Ново съобщение'), 'New')
  t.notOk(tr.pending('Ново съобщение'))
})

// A model whose files and batches come when told to.
function slow() {
  const wait: { files: (() => void)[]; batch: ((err?: Error) => void)[] } = { files: [], batch: [] }
  let loaded = 0
  const tr = new Translator(
    () => new Promise((resolve) => wait.files.push(() => resolve(files))),
    async () => {
      loaded++
      return {
        runBatch: (texts: string[]) =>
          new Promise((resolve, reject) =>
            wait.batch.push((err) => (err ? reject(err) : resolve(texts.map((t) => 'de:' + t))))
          ),
        unload: async () => loaded--
      }
    }
  )
  return { tr, wait, loaded: () => loaded }
}

test('stopped and started again while it downloads: one download, one model', async (t) => {
  const { tr, wait, loaded } = slow()
  tr.start()
  await tr.stop()
  t.equal(tr.state, 'off')
  tr.start()
  await settle()
  t.equal(wait.files.length, 1)
  wait.files[0]()
  await settle()
  t.equal(tr.state, 'on')
  t.equal(loaded(), 1)
  await tr.stop()
  t.equal(loaded(), 0)
})

test('stopped in the middle of a batch: its words come back, then the model goes', async (t) => {
  const { tr, wait, loaded } = slow()
  tr.start()
  await settle()
  wait.files[0]()
  await settle()
  tr.translate('see you')
  await settle()
  const stopped = tr.stop()
  await settle()
  t.equal(loaded(), 1, 'not taken from under it')
  wait.batch[0]()
  await stopped
  t.equal(loaded(), 0)
  t.equal(tr.translation('see you'), 'de:see you')

  tr.start()
  await settle()
  wait.files[1]()
  await new Promise((r) => setTimeout(r, 100))
  tr.translate('and you?')
  await settle()
  wait.batch[1]()
  await settle()
  t.equal(tr.translation('and you?'), 'de:and you?', 'and it works again')
})

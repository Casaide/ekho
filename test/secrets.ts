import fs from 'bare-fs'
import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import native from 'bare-native'
import b4a from 'b4a'
import Hub from '../lib/hub.ts'
import Messenger from '../lib/messenger.ts'
import Notes, { backedUp, newId } from '../lib/notes.ts'
import Secrets, { LONGEST } from '../lib/secrets.ts'
import type { Lock } from '../lib/secrets.ts'
import { fresh } from '../lib/setup.ts'
import Ui from '../lib/ui/index.ts'
import { FakeLog, FakeRelay, press, settle, texts } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap
const { Window } = native

// A phone's screen lock: it seals by keeping, and forgets as Android does.
class Phone implements Lock {
  keys: Map<string, Uint8Array>
  locked: boolean
  // Whether they give their finger.
  willing: boolean
  asked: string[]
  copied: string | null

  constructor() {
    this.keys = new Map()
    this.locked = true
    this.willing = true
    this.asked = []
    this.copied = null
  }

  ready() {
    return this.locked
  }

  async seal(name: string, data: Uint8Array, title: string) {
    await settle()
    this.asked.push(title)
    // Its key is made before the finger is asked for.
    this.keys.set(name, b4a.from(data))
    if (!this.willing) return null
    return b4a.from(name)
  }

  async open(name: string, sealed: Uint8Array, title: string) {
    await settle()
    this.asked.push(title)
    const key = this.keys.get(name)
    if (key === undefined) throw Object.assign(new Error('gone'), { code: 'GONE' })
    if (!this.willing) return null
    if (b4a.toString(sealed) !== name) throw new Error('not what was sealed')
    return b4a.from(key)
  }

  has(name: string) {
    return this.keys.has(name)
  }

  forget(name: string) {
    this.keys.delete(name)
  }

  copy(words: string) {
    this.copied = words
  }
}

const saved = (value: unknown) => JSON.parse(JSON.stringify(value))

// What app.ts does for a backup.
async function backUp(notes: Notes, secrets: Secrets): Promise<any> {
  const key = await secrets.key('backup')
  const file = saved(backedUp(notes.toJSON(), b4a.toString(key!, 'hex')))
  notes.setBacked(notes.relay, notes.vault!.public)
  return file
}

async function ready() {
  const phone = new Phone()
  const notes = new Notes()
  const secrets = new Secrets(notes, phone)
  await secrets.setUp()
  const file = await backUp(notes, secrets)
  return { phone, notes, secrets, file }
}

test('secrets: a screen lock, a key and a backup, then they open one at a time', async (t) => {
  const phone = new Phone()
  const notes = new Notes()
  const secrets = new Secrets(notes, phone)
  phone.locked = false
  t.equal(secrets.standing, 'lockless')
  phone.locked = true
  t.equal(secrets.standing, 'new')
  phone.willing = false
  t.notOk(await secrets.setUp(), 'not without their finger')
  t.equal(secrets.standing, 'new')
  phone.willing = true
  t.ok(await secrets.setUp())
  t.equal(secrets.standing, 'unbacked')
  await backUp(notes, secrets)
  t.equal(secrets.standing, 'open')

  phone.asked = []
  secrets.add('Garage door', '4471')
  secrets.add('alarm', '0912')
  t.deepStrictEqual(phone.asked, [], 'writing one asks for nothing')
  const [alarm, garage] = secrets.list()
  t.deepStrictEqual([alarm.name, garage.name], ['alarm', 'Garage door'])
  t.equal(await secrets.read(garage.id), '4471')
  t.deepStrictEqual(phone.asked, ['Open Garage door'])
  phone.willing = false
  t.equal(await secrets.read(garage.id), null)

  phone.willing = true
  secrets.edit(garage.id, 'Garage', '9000')
  t.equal(await secrets.read(garage.id), '9000')
  const gone = secrets.remove(garage.id)
  t.equal(secrets.list().length, 1)
  secrets.putBack(gone)
  t.equal(await secrets.read(garage.id), '9000')
})

test('secrets: neither they nor their key are in what is saved, and they are not notes', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', 'open sesame')
  const text = JSON.stringify(notes)
  t.notOk(text.includes(file.vault.open))
  t.notOk(text.includes('open sesame'))
  t.deepStrictEqual(notes.list(), [])
  t.deepStrictEqual(notes.find('garage'), [])
  t.notOk(notes.bodies().some((body) => JSON.stringify(body).includes('open sesame')))

  const again = new Notes({ saved: saved(notes) })
  const later = new Secrets(again, phone)
  t.equal(later.standing, 'open')
  t.equal(await later.read(later.list()[0].id), 'open sesame')
})

test('secrets: nothing of them is in the feed, and only locked on the relay', async (t) => {
  const { ui, notes, secrets } = await screen(t)
  ui.setSecrets(secrets)
  const feed = new FakeLog()
  const hub = new Hub(ui.messenger, feed as never)
  const note = notes.add('the hut wifi')
  secrets.add('garage', 'sesame')
  const lena = ui.messenger.addContact({ name: 'Lena', nicks: ['lena'] })
  hub.snapshot()
  ui.showNotes()
  await press(ui, 'Secrets')
  await ui._secrets._ask(secrets.list()[0].id)
  t.notOk(/share/i.test(shown(ui)), 'there is no way to share one')
  ui.swap('notes')
  ui._notes._share(note)
  ui.shareWith(lena)
  hub.snapshot()
  await settle()
  const { public: key, sealed } = notes.vault!
  const fed = JSON.stringify(feed.values)
  t.ok(fed.includes('Lena'))
  const { secret } = notes.toJSON()
  for (const it of ['the hut wifi', 'garage', 'sesame', key, sealed!, secret]) {
    t.notOk(fed.includes(it))
  }

  const relay = new FakeRelay()
  notes.setRelay('wss://relay.example.test')
  notes.attach('wss://relay.example.test', relay.connect())
  for (let i = 0; i < 20 && notes.waiting > 0; i++) await settle()
  t.equal(relay.events.length, 2)
  const kept = JSON.stringify(relay.events)
  for (const it of ['wifi', 'garage', 'sesame', key, sealed!, secret]) t.notOk(kept.includes(it))
})

// AGENTS.md, decision 21: what sends to other devices never handles them.
test('notes and secrets are out of reach of everything that sends device to device', (t) => {
  const senders = [
    'live',
    'hub',
    'mirror',
    'nearby',
    'direct',
    'files',
    'file-core',
    'rooms',
    'logbook'
  ]
  senders.push('photo-link', 'linked-photos')
  senders.push('devices', 'linker', 'keep', 'keeping', 'always-on', 'profiling', 'agreements')
  // The tests run from an app built inside test/native, which a Mac doesn't start
  // in the repository.
  const root = decodeURI(import.meta.url.slice('file://'.length)).split('/test/native/')[0]
  for (const name of senders) {
    const code = fs.readFileSync(root + '/lib/' + name + '.ts', 'utf8') as string
    t.notOk(/from '\.\/(notes|secrets)\.ts'/.test(code), name)
  }
})

test('secrets: a backup opens them on another phone, once locked there', async (t) => {
  const { notes, secrets } = await ready()
  secrets.add('garage', '4471')
  const file = await backUp(notes, secrets)

  const other = new Phone()
  const there = new Notes({ saved: file })
  const restored = new Secrets(there, other)
  t.equal(restored.standing, 'restored')
  t.ok(await restored.setUp())
  t.equal(restored.standing, 'open', 'the backup it came from is one')
  t.equal(there.vault!.open, null, 'and the key is off the disk')
  t.equal(await restored.read(restored.list()[0].id), '4471')
})

test('secrets: a lock taken off loses the key, said, and a new one leaves the old', async (t) => {
  const { notes, secrets, phone } = await ready()
  secrets.add('garage', '4471')
  phone.keys.clear()
  const { id } = secrets.list()[0]
  await t.rejects(secrets.read(id), /gone/)
  t.equal(secrets.standing, 'gone')
  t.ok(await secrets.setUp())
  t.equal(secrets.standing, 'unbacked', 'a new key needs a backup of its own')
  t.equal(secrets.list().length, 1, 'kept')
  t.notOk(secrets.list()[0].opens)
  t.notOk(notes.vault!.backed)
})

test('secrets: a backup of one key does not count for the next', async (t) => {
  const { notes, secrets, phone } = await ready()
  const old = notes.vault!.public
  phone.keys.clear()
  secrets.check()
  await secrets.setUp()
  notes.setBacked(null, old)
  t.equal(secrets.standing, 'unbacked')
  notes.setBacked(null, notes.vault!.public)
  t.equal(secrets.standing, 'open')
})

test('secrets: a key that only seemed lost is used again, never replaced', async (t) => {
  const { notes, secrets, phone } = await ready()
  secrets.add('garage', '4471')
  const { keys } = phone
  const before = notes.vault!
  phone.keys = new Map()
  secrets.check()
  t.equal(secrets.standing, 'gone')
  phone.keys = keys
  t.ok(await secrets.setUp())
  t.equal(secrets.standing, 'open')
  t.equal(notes.vault, before)
  t.equal(await secrets.read(secrets.list()[0].id), '4471')

  phone.keys = new Map()
  secrets.check()
  phone.keys = keys
  secrets.check()
  t.equal(secrets.standing, 'open', 'found again by itself')
})

test('secrets: an older key never takes the place of one that only seemed lost', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', '4471')
  phone.keys.clear()
  secrets.check()
  await secrets.setUp()
  secrets.add('new', '1')
  const now = notes.vault!.public
  const { keys } = phone
  phone.keys = new Map()
  secrets.check()
  phone.keys = keys
  await t.rejects(secrets.recover(file.vault), /UNBACKED/)
  t.equal(notes.vault!.public, now)
  t.deepStrictEqual(
    secrets.list().map((s) => s.opens),
    [false, true],
    'nothing locked to a key no backup has'
  )
  await backUp(notes, secrets)
  t.ok(await secrets.recover(file.vault))
  t.equal(notes.vault!.public, now)
  t.deepStrictEqual([...phone.keys.keys()], [notes.vault!.name])
  for (const { id } of secrets.list()) t.ok(await secrets.read(id))
})

async function screen(t: any) {
  const all = await ready()
  const covered: boolean[] = []
  const actions = { cover: (on: boolean) => covered.push(on), openUrl() {} }
  const ui = new Ui(new Messenger(), actions as never, {
    compact: true,
    setup: fresh()
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.setNotes(all.notes)
  return { ...all, ui, covered }
}

const shown = (ui: Ui) => texts(ui.root).join('\n')

function type(ui: Ui, name: string, words: string): void {
  for (const [field, value] of [
    [ui._secrets._name, name],
    [ui._secrets._words, words]
  ]) {
    field.value = value
    field.emit('change', value)
  }
}

test('secrets: no way in without a screen lock to keep them', async (t) => {
  const { ui, secrets } = await screen(t)
  ui.showNotes()
  t.equal(ui._notes._halves.style.display, 'none')
  ui.setSecrets(secrets)
  ui.render()
  t.equal(ui._notes._halves.style.display, 'flex')
})

test('secrets: written, opened, shut on leaving, and out of screenshots', async (t) => {
  const { ui, secrets, phone, covered } = await screen(t)
  ui.setSecrets(secrets)
  ui.showNotes()
  await press(ui, 'Secrets')
  t.equal(ui.page, 'secrets')
  t.deepStrictEqual(covered, [true])
  await press(ui, 'Add a secret')
  t.ok(ui._secrets._words.secureTextEntry, 'the keyboard learns nothing')
  type(ui, 'garage', 'x'.repeat(LONGEST + 1))
  t.ok(/too long/i.test(shown(ui)))
  await press(ui, 'Save')
  t.equal(secrets.list().length, 0)
  type(ui, 'garage', 'sesame')
  await press(ui, 'Save')
  t.equal(ui._secrets._words.value, '')
  t.ok(shown(ui).includes('garage'))
  t.notOk(low(shown(ui)).includes('sesame'))

  const { id } = secrets.list()[0]
  await ui._secrets._ask(id)
  t.ok(shown(ui).includes('sesame'))
  await press(ui, 'Copy')
  t.equal(phone.copied, 'sesame')
  ui.away()
  t.notOk(low(shown(ui)).includes('sesame'), 'shut as ekho goes off screen')

  const asking = ui._secrets._ask(id)
  ui.goBack()
  await asking
  t.equal(ui.page, 'chats', 'one way back from both halves')
  t.deepStrictEqual(covered, [true, false])
  ui.showNotes()
  ui.swap('secrets')
  t.notOk(low(shown(ui)).includes('sesame'), 'asked for before leaving, not shown after')
})

test('secrets: changed, deleted and put back on the screen', async (t) => {
  const { ui, secrets } = await screen(t)
  ui.setSecrets(secrets)
  secrets.add('garage', 'sesame')
  ui.showNotes()
  ui.swap('secrets')
  await ui._secrets._ask(secrets.list()[0].id)
  await press(ui, 'Edit')
  t.equal(ui._secrets._words.value, 'sesame')
  t.ok(ui.goBack(), 'back closes the form')
  t.equal(ui.page, 'secrets')
  t.equal(ui._secrets._words.value, '')
  await ui._secrets._ask(secrets.list()[0].id)
  await press(ui, 'Edit')
  type(ui, 'garage', 'parsley')
  await press(ui, 'Save')
  t.equal(await secrets.read(secrets.list()[0].id), 'parsley')
  await ui._secrets._ask(secrets.list()[0].id)
  await press(ui, 'Delete')
  t.equal(secrets.list().length, 0)
  await press(ui, 'Undo')
  t.equal(secrets.list().length, 1)
})

test('secrets: one passed off as another, or planted, is not shown', async (t) => {
  const { notes, secrets } = await ready()
  secrets.add('bank', 'x')
  secrets.add('router', 'a longer one than that')
  const [bank, router] = notes.bodies().sort((a, b) => (a.name! < b.name! ? -1 : 1))
  t.equal((bank.locked as string).length, (router.locked as string).length, 'how long says little')
  notes.put({ ...router, locked: bank.locked })
  const { id } = secrets.list().find((s) => s.name === 'router')!
  await t.rejects(secrets.read(id), /DAMAGED/)
  notes.put({ ...router, name: 'garage' })
  await t.rejects(secrets.read(id), /DAMAGED/)
  notes.put(router)
  t.equal(await secrets.read(id), 'a longer one than that')
})

test('secrets: a lost key is seen without asking, and comes back from a backup alone', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', '4471')
  phone.keys.clear()
  phone.asked = []
  secrets.check()
  t.equal(secrets.standing, 'gone')
  t.deepStrictEqual(phone.asked, [])

  await t.rejects(secrets.recover({ public: 'ab'.repeat(32), open: 'cd'.repeat(32) }), /OTHER_KEY/)
  phone.willing = false
  t.notOk(await secrets.recover(file.vault))
  t.equal(secrets.standing, 'gone')
  phone.willing = true
  t.ok(await secrets.recover(file.vault))
  t.equal(secrets.standing, 'open')
  t.equal(notes.vault!.open, null)
  t.equal(await secrets.read(secrets.list()[0].id), '4471', 'written since that backup')
})

test('secrets: with a new key since, those from before are locked to it', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', '4471')
  phone.keys.clear()
  secrets.check()
  await secrets.setUp()
  await backUp(notes, secrets)
  secrets.add('new', '1')
  phone.asked = []
  t.ok(await secrets.recover(file.vault))
  t.deepStrictEqual(phone.asked, [], 'writing asks for nothing')
  t.ok(secrets.list().every((s) => s.opens))
  t.equal(await secrets.read(secrets.list()[0].id), '4471')
})

test('secrets: one that is no secret stops nothing', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', '4471')
  const [good] = notes.bodies()
  // Whoever has the notes' key can write any of these.
  for (const locked of [5, null, 'not base64!', '']) {
    notes.put({ ...good, id: newId(), locked } as never)
  }
  for (const words of [{}, 5, true, ['a']]) secrets.add('odd', words as never)
  for (const { id, name } of secrets.list().filter((s) => s.name === 'odd' || s.id !== good.id)) {
    try {
      await secrets.read(id)
      t.fail(name)
    } catch (err) {
      t.equal((err as { code: string }).code, 'DAMAGED')
    }
  }
  phone.keys.clear()
  secrets.check()
  await secrets.setUp()
  await backUp(notes, secrets)
  t.ok(secrets.older)
  t.ok(await secrets.recover(file.vault))
  t.equal(await secrets.read(good.id), '4471')
})

test('secrets: no key is left on the phone that is not in use, and one in use stays', async (t) => {
  const { notes, secrets, phone } = await ready()
  const before = notes.vault!
  t.ok(await secrets.setUp())
  t.equal(notes.vault, before)
  phone.keys.clear()
  secrets.check()
  phone.willing = false
  t.notOk(await secrets.setUp())
  t.equal(phone.keys.size, 0)
  phone.willing = true
  t.ok(await secrets.setUp())
  t.deepStrictEqual([...phone.keys.keys()], [notes.vault!.name])

  phone.forget = () => {
    throw new Error('the keystore says no')
  }
  phone.keys.clear()
  secrets.check()
  t.ok(await secrets.setUp(), 'one left behind does no harm')
})

test('secrets: a vault a newer ekho wrote goes in a backup as it is', async (t) => {
  const { notes } = await ready()
  const vault = { v: 2, open: 'aa' }
  const again = new Notes({ saved: { ...saved(notes), vault } as never })
  t.deepStrictEqual(backedUp(again.toJSON()).vault as unknown, vault)
  t.ok(again.guarded)
})

test('secrets: a vault that is not one is left out, and what is locked stays', async (t) => {
  const { notes, secrets, phone, file } = await ready()
  secrets.add('garage', '4471')
  for (const vault of [7, {}, { ...notes.vault, public: 'zz' }, { ...notes.vault, open: 5 }]) {
    const again = new Notes({ saved: { ...saved(notes), vault } as never })
    t.equal(again.vault, null)
    t.deepStrictEqual(saved(again).vault, vault, 'kept as it was')
    t.equal(new Secrets(again, phone).list().length, 1)
  }
  const again = new Notes({ saved: { ...saved(notes), vault: 7 } as never })
  const later = new Secrets(again, phone)
  t.ok(await later.recover(file.vault))
  t.equal(await later.read(later.list()[0].id), '4471')
  t.equal(saved(again).unread, 7)
})

test('secrets: the page gets a lost key back from a backup, and nothing else of it', async (t) => {
  const { ui, secrets, phone, file } = await screen(t)
  ui.setSecrets(secrets)
  secrets.add('garage', '4471')
  phone.keys.clear()
  phone.locked = false
  const backups: any = Object.assign(new EventEmitter(), {
    forKey: false,
    picks: true,
    restoring: 'none',
    wrong: null as string | null,
    shown: '',
    choose({ forKey }: any) {
      Object.assign(this, { forKey, restoring: 'none', wrong: 'NOT_A_BACKUP' })
      ui.render()
    },
    async key(words: string) {
      this.shown = words
      this.wrong = words === 'right' ? null : 'WRONG_PASSPHRASE'
      return words === 'right' ? file.vault : null
    },
    cancel() {
      if (this.restoring === 'none' && this.wrong === null) return
      Object.assign(this, { restoring: 'none', wrong: null })
    }
  })
  ui.backups = backups
  ui.showNotes()
  await press(ui, 'Secrets')
  t.ok(/set a screen lock again/i.test(shown(ui)))
  phone.locked = true
  ui.render()
  await press(ui, 'Get it from a backup')
  t.ok(/isn't an ekho backup/i.test(shown(ui)))
  Object.assign(backups, { restoring: 'asking', wrong: null })
  ui.render()
  t.ok(/only the key is restored/i.test(shown(ui)))
  ui._secrets._phrase.value = 'wrong'
  await ui._secrets._recover()
  t.ok(/wrong passphrase/i.test(shown(ui)))
  ui._secrets._phrase.value = 'right'
  await ui._secrets._recover()
  t.equal(secrets.standing, 'open')
  t.equal(ui._secrets._phrase.value, '')
  t.ok(/the key is back/i.test(shown(ui)))
})

test('secrets: one can be kept before there is a backup, asked for once it is', async (t) => {
  const { ui, secrets, phone, notes } = await screen(t)
  notes.setVault({ ...notes.vault!, backed: false })
  t.equal(secrets.standing, 'unbacked')
  ui.setSecrets(secrets)
  ui.backups = Object.assign(new EventEmitter(), {
    picks: true,
    wrong: null,
    shown: '',
    cancel() {}
  }) as never
  ui.showNotes()
  await press(ui, 'Secrets')
  t.ok(/only a backup opens them/i.test(shown(ui)))
  t.notOk(/make a backup/i.test(shown(ui)), 'nothing to lose yet')
  await press(ui, 'Add a secret')
  type(ui, 'garage', 'sesame')
  await press(ui, 'Save')
  t.equal(secrets.list().length, 1)
  t.ok(/make a backup/i.test(shown(ui)))
  await ui._secrets._ask(secrets.list()[0].id)
  t.ok(shown(ui).includes('sesame'))

  phone.keys.clear()
  ui._secrets.left()
  ui.render()
  t.ok(/no backup has it/i.test(shown(ui)), 'never told a backup has what it has not')
})

test('secrets: an older key is offered back only once a backup has the one in use', async (t) => {
  const { ui, notes, secrets, phone, file } = await screen(t)
  ui.setSecrets(secrets)
  const backups = { picks: true, wrong: null, shown: '', cancel() {} }
  ui.backups = Object.assign(new EventEmitter(), backups) as never
  secrets.add('garage', '4471')
  phone.keys.clear()
  secrets.check()
  await secrets.setUp()
  ui.showNotes()
  await press(ui, 'Secrets')
  t.ok(/only a backup opens them/i.test(shown(ui)))
  t.notOk(/get an older key/i.test(shown(ui)))
  await backUp(notes, secrets)
  ui.render()
  t.ok(/get an older key/i.test(shown(ui)))
  Object.assign(ui.backups!, { key: async () => file.vault })
  await ui._secrets._recover()
  t.ok(/make a new backup, so it opens these too/i.test(shown(ui)))
  t.ok(secrets.list()[0].opens)
})

test('secrets: a passphrase that guards them is longer, and copied as one is', async (t) => {
  const { ui, notes, secrets, phone } = await screen(t)
  ui.setSecrets(secrets)
  let words = 'eight words'
  const made: string[] = []
  ui.backups = Object.assign(new EventEmitter(), {
    forKey: false,
    picks: false,
    restoring: 'none',
    shown: '',
    failed: null,
    made: null,
    suggestion: () => words,
    make: (said: string) => made.push(said),
    cancel() {}
  }) as never
  ui.open('backup')
  words = 'twelve words'
  ui.render()
  t.equal(ui._backup._words.value, 'twelve words', 'while nobody changed them')
  ui._backup._words.value = 'my own passphrase'
  ui.render()
  t.equal(ui._backup._words.value, 'my own passphrase')
  await press(ui, 'Show the words')
  ui._backup.make()
  t.deepStrictEqual(made, [])
  t.ok(/at least 24/.test(shown(ui)))
  await press(ui, 'Copy')
  t.equal(phone.copied, 'my own passphrase')
  t.ok(/clears in a minute/i.test(shown(ui)))
  phone.keys.clear()
  secrets.check()
  ui.render()
  t.ok(/this backup can't open your secrets/i.test(shown(ui)))

  // Started again with a new key: those from before are said too.
  secrets.add('garage', '4471')
  await secrets.setUp()
  ui.render()
  t.ok(/some secrets use an older key/i.test(shown(ui)))
  Object.assign(ui.backups!, { picks: true })
  await backUp(notes, secrets)
  ui.showNotes()
  await press(ui, 'Secrets')
  t.ok(/get an older key from a backup/i.test(shown(ui)))
  await press(ui, 'Delete')
  t.equal(secrets.list().length, 0, 'one nothing opens can go')
  Object.assign(ui.backups!, { picks: false })
  ui.open('backup')
  ui.render()
  t.notOk(/use an older key/i.test(shown(ui)))
})

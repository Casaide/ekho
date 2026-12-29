import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import Messenger from '../lib/messenger.ts'
import Kept from '../lib/kept.ts'
import Photos from '../lib/photos.ts'
import Pictures from '../lib/pictures.ts'
import Previews from '../lib/previews.ts'
import Storage from '../lib/storage.ts'
import type { KeptPreview } from '../lib/previews.ts'

const { test } = tap

const HUT = 'https://example.com/hut'
const TRAIL = 'https://example.com/trail'
const PHOTO = 'ab'.repeat(16)

// Ana sent a link, and you sent her a photo; Marko sent another link.
async function setup(t: any) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ekho-storage-'))
  const store = new Corestore(path.join(dir, 'p2p'))
  t.teardown(async () => {
    await store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const messenger = new Messenger()
  const said = (id: number, contact: string, text: string, more = {}) => ({
    id,
    contact,
    text,
    from: 'x',
    via: 'nostr',
    state: 'received',
    reason: null,
    time: Date.now(),
    ...more
  })
  messenger.adopt({
    contacts: [
      { id: 'irc:ana', name: 'ana', nick: 'ana', saved: true },
      { id: 'irc:marko', name: 'marko', nick: 'marko', saved: true }
    ],
    threads: {
      'irc:ana': [
        said(1, 'irc:ana', 'the hut has power ' + HUT),
        said(2, 'irc:ana', '', {
          from: null,
          state: 'delivered',
          file: { id: PHOTO, name: 'hut.jpg', size: 9 }
        })
      ],
      'irc:marko': [said(3, 'irc:marko', TRAIL)]
    }
  } as never)

  fs.mkdirSync(path.join(dir, 'photos'))
  fs.writeFileSync(path.join(dir, 'photos', 'out-' + PHOTO + '.jpg'), b4a.alloc(4000))
  fs.writeFileSync(path.join(dir, 'photos', 'out-' + PHOTO + '-640x480.jpg'), b4a.alloc(1000))
  fs.mkdirSync(path.join(dir, 'voice'))
  fs.writeFileSync(path.join(dir, 'voice', 'out-' + PHOTO + '.m4a'), b4a.alloc(600))
  fs.mkdirSync(path.join(dir, 'models', 'bg-en'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'models', 'bg-en', 'model.bin'), b4a.alloc(3000))

  const kept = new Kept<KeptPreview>(store.get({ name: 'previews' }))
  const pictures = new Pictures(path.join(dir, 'previews'))
  let asked = 0
  const previews = new Previews(
    () => {
      asked++
      return Promise.reject(new Error('offline'))
    },
    { kept, read: (name) => pictures.read(name) }
  )
  for (const [url, file, bytes] of [
    [HUT, 'hut.png', 500],
    [TRAIL, 'trail.png', 700]
  ] as const) {
    const preview = { url, site: 'example.com', title: 'x', description: null, imageUrl: null }
    await kept.put(url, { at: Date.now(), preview: { ...preview, image: null }, file })
    await pictures.save(file, b4a.alloc(bytes))
  }
  const photos = new Photos(path.join(dir, 'photos'), async () => {})
  const stopped: string[] = []
  const storage = new Storage(dir, {
    messenger,
    previews,
    pictures,
    photos: () => photos,
    free: async () => 12_000_000_000,
    linked: () => 5,
    stop: async (pair) => stopped.push(pair)
  })
  return { dir, messenger, previews, photos, storage, stopped, asked: () => asked }
}

test('it says what each kind and each chat takes', async (t) => {
  const { storage } = await setup(t)
  let changes = 0
  storage.on('change', () => changes++)
  t.equal(storage.sizes, null)
  await Promise.all([storage.count(), storage.count()])

  t.equal(changes, 1)
  const { total, free, photos, pictured, previews, languages, chats } = storage.sizes!
  t.equal(free, 12_000_000_000)
  t.equal(photos, 5000)
  t.equal(pictured, 1)
  t.equal(previews, 1200)
  t.deepStrictEqual(languages, { 'bg-en': 3000 })
  t.equal(storage.sizes!.linked, 5)
  t.ok(total >= 9200)
  t.equal(chats['irc:ana'].photos, 5000)
  t.equal(chats['irc:ana'].previews, 500)
  t.equal(storage.sizes!.voices, 600)
  t.equal(chats['irc:ana'].voices, 600)
  t.equal(chats['irc:marko'].voices, 0)
  t.equal(chats['irc:marko'].photos, 0)
  t.equal(chats['irc:marko'].previews, 700)
  t.ok(chats['irc:marko'].messages > 0)
})

test('one chat’s photos and previews go, and no other’s, nor its messages', async (t) => {
  const { dir, messenger, previews, photos, storage, asked } = await setup(t)
  await storage.clearChat('irc:ana')

  t.equal(storage.sizes!.chats['irc:ana'].voices, 600, 'nor its voice notes')
  t.equal(storage.sizes!.chats['irc:ana'].photos, 0)
  t.equal(storage.sizes!.chats['irc:ana'].previews, 0)
  t.equal(storage.sizes!.chats['irc:marko'].previews, 700)
  t.equal(messenger.thread(messenger.contacts.get('irc:ana')!).length, 2)

  // Not made or fetched again by itself, after a restart either.
  t.equal(photos.get('out', PHOTO), null)
  const later = new Photos(path.join(dir, 'photos'), async () => {})
  const record = { way: 'out', id: PHOTO, name: 'hut.jpg', size: 9 } as never
  t.notOk(later.wants(record))
  await later.keep(() => new Set(['out-' + PHOTO]))
  t.notOk(new Photos(path.join(dir, 'photos'), async () => {}).wants(record))
  await later.keep(() => new Set())
  t.deepStrictEqual(fs.readdirSync(path.join(dir, 'photos')), [])

  t.equal(previews.get(HUT), null)
  t.ok(previews.tried(HUT))
  t.equal(previews.held(HUT), null)
  t.equal(asked(), 0)
  t.deepStrictEqual([...previews.cleared], [HUT])

  // Until it's asked for.
  previews.again(HUT)
  await new Promise((resolve) => previews.once('preview', resolve))
  t.equal(asked(), 1)
  t.deepStrictEqual([...previews.cleared], [])
})

test('a picture an alert names goes too, and loads again when it is shown', async (t) => {
  const { messenger, previews, storage, asked } = await setup(t)
  const url = 'https://ntfy.example.com/file/hut.jpg'
  const topic = messenger.followTopic('https://ntfy.example.com/hut')
  messenger.receive(topic, {
    id: 9,
    contact: topic.id,
    text: '',
    from: 'x',
    via: 'ntfy',
    state: 'received',
    reason: null,
    time: Date.now(),
    alert: { file: { name: 'hut.jpg', url, type: 'image/jpeg' } }
  } as never)
  // The same picture as a page's in another chat.
  const kept = { at: Date.now(), preview: null, file: 'hut.png' }
  await previews.kept!.put('picture ' + url, kept)
  await storage.count()
  t.equal(storage.sizes!.chats[topic.id].previews, 500)

  await storage.clearChat(topic.id)
  t.equal(storage.sizes!.chats[topic.id].previews, 0)
  t.equal(storage.sizes!.chats['irc:ana'].previews, 500, 'the other chat still shows it')
  t.deepStrictEqual([...previews.cleared], [])
  previews.picture(url)
  await new Promise((resolve) => previews.once('preview', resolve))
  t.equal(asked(), 1)
})

test('every preview goes at once', async (t) => {
  const { previews, storage } = await setup(t)
  await storage.clearPreviews()
  t.equal(storage.sizes!.previews, 0)
  t.deepStrictEqual([...previews.cleared].sort(), [HUT, TRAIL])

  // One no chat has any more isn't remembered.
  await previews.prune([HUT], [])
  t.deepStrictEqual([...previews.cleared], [HUT])
})

test('a language is stopped, then its files go', async (t) => {
  const { dir, storage, stopped } = await setup(t)
  await storage.removeLanguage('bg-en')
  t.deepStrictEqual(stopped, ['bg-en'])
  t.notOk(fs.existsSync(path.join(dir, 'models', 'bg-en')))
  t.deepStrictEqual(storage.sizes!.languages, {})
})

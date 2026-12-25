import tap from 'bare-tap'
import b4a from 'b4a'
import Previews from '../lib/previews.ts'
import { settle } from './helpers.ts'
import { jpegOf, jpegHeld } from './crop.ts'
import { pngOf } from './drawn.ts'

const { test } = tap

// How many answers were closed.
let closed = 0

function chunks(...parts: Uint8Array[]) {
  return body(
    (async function* () {
      yield* parts
    })()
  )
}

function body(source: AsyncGenerator<Uint8Array>) {
  return Object.assign(source, {
    cancel: async () => {
      closed++
    }
  })
}

function redirect(to: string) {
  return {
    ...page(''),
    ok: false,
    status: 302,
    headers: { get: (name: string) => (name === 'location' ? to : null) }
  }
}

function page(body: string, type = 'text/html; charset=utf-8') {
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name === 'content-type' ? type : null) },
    body: chunks(b4a.from(body)),
    text: async () => body,
    arrayBuffer: async () => {
      const bytes = b4a.from(body)
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    }
  }
}

function photo(bytes: Uint8Array, type = 'image/jpeg') {
  return { ...page('', type), body: chunks(bytes) }
}

test('a preview is fetched once, and shown once ready', async (t) => {
  const asked: string[] = []
  const previews = new Previews(async (url) => {
    asked.push(url)
    return page('<meta property="og:title" content="ekho">')
  })
  const ready: string[] = []
  previews.on('preview', (url: string) => ready.push(url))

  t.equal(previews.get('https://a.bg'), null, 'not yet')
  t.equal(previews.get('https://a.bg'), null)
  await settle()

  t.deepStrictEqual(ready, ['https://a.bg'])
  t.equal(previews.get('https://a.bg')!.title, 'ekho')
  t.deepStrictEqual(asked, ['https://a.bg'], 'fetched once')
})

test('a page’s image, and a linked image, are kept in files to show', async (t) => {
  const saved: string[] = []
  const previews = new Previews(
    async (url) =>
      url.endsWith('.png')
        ? photo(pngOf(64, 48), 'image/png')
        : page('<title>a</title><meta property="og:image" content="/card.png">'),
    {
      save: async (name, bytes) => {
        saved.push(name + ':' + bytes.byteLength)
        return '/cache/' + name
      }
    }
  )

  const ready = new Promise((resolve) => {
    let left = 2
    previews.on('preview', () => --left === 0 && resolve(null))
  })
  previews.get('https://a.bg/post')
  previews.get('https://a.bg/photo.png')
  await ready

  const post = previews.get('https://a.bg/post')!
  t.equal(post.title, 'a')
  t.ok(post.image!.endsWith('.png'), 'the page’s image')
  const linked = previews.get('https://a.bg/photo.png')!
  t.equal(linked.title, null, 'an image is its own preview')
  t.ok(linked.image!.startsWith('/cache/'))
  t.equal(saved.length, 2)
})

test('a page that fails or isn’t HTML or an image shows the link plain', async (t) => {
  const previews = new Previews(async (url) => {
    if (url.endsWith('pdf')) return page('', 'application/pdf')
    throw new Error('unreachable')
  })
  previews.get('https://a.bg/x.pdf')
  previews.get('https://down.bg')
  await settle()
  t.equal(previews.get('https://a.bg/x.pdf'), null)
  t.equal(previews.get('https://down.bg'), null)
})

test('a video’s preview comes from its oEmbed, with its thumbnail', async (t) => {
  const asked: string[] = []
  const previews = new Previews(
    async (url) => {
      asked.push(url)
      return url.includes('/oembed')
        ? page(
            '{"title":"Meshtastic in the mountains","author_name":"mesh bg","provider_name":"YouTube","thumbnail_url":"https://i.ytimg.com/vi/x/hq.jpg"}',
            'application/json'
          )
        : photo(jpegOf(64, 48))
    },
    { save: async (name) => '/cache/' + name }
  )
  const ready = new Promise((resolve) => previews.on('preview', resolve))
  previews.get('https://youtu.be/x')
  await ready

  const video = previews.get('https://youtu.be/x')!
  t.equal(video.title, 'Meshtastic in the mountains')
  t.equal(video.description, 'mesh bg')
  t.equal(video.site, 'YouTube')
  t.ok(video.image!.endsWith('.jpg'))
  t.equal(asked.length, 2, 'the oEmbed and the thumbnail, not the page')
})

// Pictures' files, as a Map.
function folder() {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    save: async (name: string, bytes: Uint8Array) => {
      files.set(name, bytes)
      return '/cache/' + name
    },
    read: async (name: string) => {
      const bytes = files.get(name)
      return bytes === undefined ? null : { file: '/cache/' + name, bytes }
    }
  }
}

// Previews kept between sessions, as a Map.
function keeper() {
  const map = new Map<string, any>()
  return {
    map,
    get: async (url: string) => map.get(url) ?? null,
    put: async (url: string, value: any) => map.set(url, value)
  }
}

test('a preview is kept, with its picture, and the next session needs no fetch', async (t) => {
  const kept = keeper()
  let fetches = 0
  const fetch = async (url: string) => {
    fetches++
    return url.endsWith('.png')
      ? photo(b4a.concat([pngOf(64, 48), b4a.alloc(100_000)]), 'image/png')
      : page('<title>hut</title><meta property="og:image" content="/card.png">')
  }
  const { files, save, read } = folder()

  const first = new Previews(fetch, { save, read, kept })
  const ready = new Promise((resolve) => first.on('preview', resolve))
  first.get('https://a.bg/hut')
  await ready
  t.equal(fetches, 2, 'the page and its picture')

  const ages = 1000 * 24 * 60 * 60 * 1000
  const next = new Previews(fetch, { save, read, kept, now: () => Date.now() + ages })
  const again = new Promise((resolve) => next.on('preview', resolve))
  next.get('https://a.bg/hut')
  await again
  const hut = next.get('https://a.bg/hut')!
  t.equal(hut.title, 'hut')
  t.ok(hut.image!.startsWith('/cache/'), 'its picture, from what was kept')
  t.equal(fetches, 2, 'nothing fetched, however long after')

  // Its file let go: that alone is fetched, and kept again.
  files.clear()
  for (let i = 0; i < 2; i++) {
    const later = new Previews(fetch, { save, read, kept })
    const back = new Promise((resolve) => later.on('preview', resolve))
    later.get('https://a.bg/hut')
    await back
    t.ok(later.get('https://a.bg/hut')!.image)
    t.equal(fetches, 3)
  }
})

test('a page with nothing to show is asked once; one in trouble again next session', async (t) => {
  const kept = keeper()
  const asked: string[] = []
  const fetch = async (url: string) => {
    asked.push(url)
    if (url === 'https://a.bg/down') return { ...page(''), ok: false, status: 503 }
    return page('nothing')
  }
  for (const now of [0, 30 * 24 * 60 * 60 * 1000]) {
    const previews = new Previews(fetch, { kept, now: () => now })
    previews.get('https://a.bg/plain')
    previews.get('https://a.bg/down')
    await settle()
    t.equal(previews.get('https://a.bg/plain'), null)
    t.equal(previews.get('https://a.bg/down'), null)
  }
  t.deepStrictEqual(asked.sort(), ['https://a.bg/down', 'https://a.bg/down', 'https://a.bg/plain'])
})

test('one kept by an older version is used as it is, but nothing is asked about again', async (t) => {
  const kept = keeper()
  const { save, read } = folder()
  const asked: string[] = []
  const fetch = async (url: string) => {
    asked.push(url)
    return page('nothing')
  }
  const picture = b4a.toString(pngOf(64, 48), 'base64')
  const about = { site: 'a.bg', title: 'hut', description: null, imageUrl: null, image: null }
  const [hut, none] = ['https://a.bg/hut', 'https://a.bg/none']
  kept.map.set(hut, { at: 0, preview: { url: hut, ...about }, picture, ext: 'png' })
  kept.map.set(none, { at: 0, preview: null, picture: null, ext: null })
  for (let i = 0; i < 2; i++) {
    const previews = new Previews(fetch, { save, read, kept })
    previews.get(hut)
    previews.get(none)
    await settle()
    t.ok(previews.get(hut)!.image)
    t.equal(previews.get(none), null)
  }
  t.deepStrictEqual(asked, [none])
})

test('what is already here of a link is had without asking its site', async (t) => {
  const kept = keeper()
  const { save, read } = folder()
  let fetches = 0
  const fetch = async (url: string) => {
    fetches++
    return url.endsWith('.png')
      ? photo(pngOf(64, 48), 'image/png')
      : page('<title>hut</title><meta property="og:image" content="/card.png">')
  }
  const url = 'https://a.bg/hut'
  const held = async (previews: Previews) => {
    if (previews.held(url) === undefined) {
      const ready = new Promise((resolve) => previews.once('held', resolve))
      t.equal(previews.held(url), undefined, 'being looked up')
      await ready
    }
    return previews.held(url)
  }
  const first = new Previews(fetch, { save, read, kept })
  t.equal(await held(first), null)
  t.equal(fetches, 0)
  t.notOk(first.tried(url), 'the chat still asks for it')
  const ready = new Promise((resolve) => first.once('preview', resolve))
  first.get(url)
  await ready
  t.equal((await held(first))!.title, 'hut', 'and then it is here')

  const next = new Previews(fetch, { save, read, kept })
  const found = (await held(next))!
  t.equal(found.title, 'hut')
  t.equal(found.bytes, 64 * 48 * 4)
  t.equal(fetches, 2)
})

test('three sites are asked at a time, the latest link first, and a dead one frees its turn', async (t) => {
  const asked: string[] = []
  const answers = new Map<string, (dead: boolean) => void>()
  const previews = new Previews((url) => {
    asked.push(url.slice(-1))
    return new Promise((resolve, reject) =>
      answers.set(url.slice(-1), (dead) =>
        dead ? reject(new Error('gone')) : resolve(page('<title>a</title>') as never)
      )
    )
  })
  for (let i = 1; i <= 6; i++) previews.get('https://a.bg/' + i)
  await settle()
  t.deepStrictEqual(asked, ['1', '2', '3'])
  answers.get('2')!(true)
  await settle()
  t.deepStrictEqual(asked, ['1', '2', '3', '6'])
  answers.get('1')!(false)
  answers.get('3')!(false)
  await settle()
  t.deepStrictEqual(asked, ['1', '2', '3', '6', '5', '4'])
  for (const n of ['4', '5', '6']) answers.get(n)!(false)
  await settle()
  for (const n of [1, 3, 4, 5, 6]) t.equal(previews.get('https://a.bg/' + n)!.title, 'a')
  t.equal(previews.get('https://a.bg/2'), null)
})

test('a photo taken with the camera turned says how far to turn it, kept or not', async (t) => {
  const kept = keeper()
  const fetch = async (url: string) => {
    if (url === 'https://a.bg/down.jpg') return photo(jpegHeld(3))
    if (url === 'https://a.bg/up.jpg') return photo(jpegOf(640, 480))
    return page('<title>hut</title><meta property="og:image" content="/down.jpg">')
  }
  const save = async (name: string) => '/cache/' + name

  for (const session of ['fetched', 'kept']) {
    const previews = new Previews(fetch, { save, kept })
    for (const [url, turn] of [
      ['https://a.bg/down.jpg', 180],
      ['https://a.bg/hut', 180],
      ['https://a.bg/up.jpg', 0]
    ] as const) {
      const ready = new Promise((resolve) => previews.once('preview', resolve))
      previews.get(url)
      await ready
      t.equal(previews.get(url)!.turn, turn, url + ' ' + session)
    }
  }
})

test('a picture that changed at the same address is turned as the new one says', async (t) => {
  let held = 3
  const previews = new Previews(
    async (url) =>
      url.endsWith('.jpg')
        ? { ...page('', 'image/jpeg'), body: chunks(jpegHeld(held)) }
        : page('<title>hut</title><meta property="og:image" content="/latest.jpg">'),
    { save: async (name) => '/cache/' + name }
  )
  for (const [url, orientation, turn] of [
    ['https://a.bg/monday', 3, 180],
    ['https://a.bg/tuesday', 1, 0]
  ] as const) {
    held = orientation
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.get(url)
    await ready
    t.equal(previews.get(url)!.turn, turn)
  }
})

test('a picture named in an alert is fetched again once it is a week old', async (t) => {
  const kept = keeper()
  let now = 0
  let fetches = 0
  const fetch = async () => {
    fetches++
    return photo(pngOf(64, 48), 'image/png')
  }
  const first = new Previews(fetch, { ...folder(), kept, now: () => now })
  const ready = new Promise((resolve) => first.on('preview', resolve))
  first.picture('https://a.bg/hut')
  await ready

  now = 8 * 24 * 60 * 60 * 1000
  const next = new Previews(fetch, { ...folder(), kept, now: () => now })
  const again = new Promise((resolve) => next.on('preview', resolve))
  next.picture('https://a.bg/hut')
  await again
  t.equal(fetches, 2)
})

test('a page an alert names as its picture still has its preview', async (t) => {
  const kept = keeper()
  const url = 'https://a.bg/hut'
  const day = 24 * 60 * 60 * 1000
  let fetches = 0
  const fetch = async () => {
    fetches++
    return page('<title>hut</title>')
  }
  for (const [now, what, title] of [
    [0, 'get', 'hut'],
    [8 * day, 'picture', null],
    [400 * day, 'get', 'hut']
  ] as const) {
    const previews = new Previews(fetch, { kept, now: () => now })
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews[what](url)
    await ready
    t.equal(previews[what](url)?.title ?? null, title)
  }
  t.equal(fetches, 2)
})

test('one kept shows even when it can no longer be written', async (t) => {
  const kept = keeper()
  const url = 'https://a.bg/hut'
  const preview = { url, site: 'a.bg', title: 'hut', description: null, imageUrl: url, image: null }
  kept.map.set(url, { at: 0, preview, file: 'gone.png' })
  kept.put = async () => {
    throw new Error('no space')
  }
  const previews = new Previews(async () => photo(pngOf(64, 48), 'image/png'), {
    ...folder(),
    kept
  })
  previews.get(url)
  await settle()
  t.equal(previews.get(url)!.title, 'hut')
  t.ok(previews.get(url)!.image)
})

test('only https is fetched, wherever a link redirects', async (t) => {
  const asked: string[] = []
  const previews = new Previews(async (url) => {
    asked.push(url)
    if (url === 'https://a.bg/short') return redirect('/long')
    if (url === 'https://a.bg/router') return redirect('http://192.168.1.1/reboot')
    if (url === 'https://a.bg/loop') return redirect('/loop')
    return page('<title>hut</title><meta property="og:image" content="http://192.168.1.1/x.png">')
  })
  const links = ['http://192.168.1.1/', 'https://a.bg/router', 'https://a.bg/short']
  for (const url of links) {
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.get(url)
    await ready
  }
  t.equal(previews.get('http://192.168.1.1/'), null)
  t.equal(previews.get('https://a.bg/router'), null)
  t.equal(previews.get('https://a.bg/short')!.title, 'hut', 'a redirect is followed')
  t.deepStrictEqual(asked, ['https://a.bg/router', 'https://a.bg/short', 'https://a.bg/long'])

  const ready = new Promise((resolve) => previews.once('preview', resolve))
  previews.get('https://a.bg/loop')
  await ready
  t.equal(previews.get('https://a.bg/loop'), null, 'one that never ends is given up on')
})

test('no more of a page is read than its preview needs', async (t) => {
  let sent = 0
  async function* endless() {
    yield b4a.from('<title>hut</title>')
    for (;;) {
      sent++
      yield b4a.alloc(64 * 1024, 'x')
    }
  }
  const previews = new Previews(async () => ({ ...page(''), body: body(endless()) }))
  const ready = new Promise((resolve) => previews.on('preview', resolve))
  previews.get('https://a.bg')
  await ready
  t.equal(previews.get('https://a.bg')!.title, 'hut')
  t.ok(sent <= 8, 'stopped at 512 KB')
})

test('an image bigger than it says is not kept', async (t) => {
  const saved: string[] = []
  const big = b4a.concat([pngOf(64, 48), b4a.alloc(6 * 1024 * 1024)])
  const previews = new Previews(async () => ({ ...page('', 'image/png'), body: chunks(big) }), {
    save: async (name) => {
      saved.push(name)
      return name
    }
  })
  const ready = new Promise((resolve) => previews.on('preview', resolve))
  previews.get('https://a.bg/big.png')
  await ready
  t.deepStrictEqual(saved, [])
  t.equal(previews.get('https://a.bg/big.png'), null)
})

test("an answer that isn't wanted is closed", async (t) => {
  closed = 0
  const previews = new Previews(async (url) =>
    url === 'https://a.bg/gone'
      ? { ...page('not here'), ok: false, status: 404 }
      : url === 'https://a.bg/x.pdf'
        ? page('pdf', 'application/pdf')
        : redirect('https://a.bg/gone')
  )
  for (const url of ['https://a.bg/gone', 'https://a.bg/x.pdf', 'https://a.bg/old']) {
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.get(url)
    await ready
  }
  await settle()
  t.equal(closed, 4, 'each of them, and the redirect')
})

test('a small file that is a huge picture is never shown, kept or not', async (t) => {
  const kept = keeper()
  const url = 'https://a.bg/bomb.png'
  const save = async (name: string) => '/cache/' + name
  const tried = async (previews: Previews) => {
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.get(url)
    await ready
    return previews.get(url)
  }
  const fetch = async () => photo(pngOf(6000, 6000), 'image/png')
  t.equal(await tried(new Previews(fetch, { save })), null)

  const picture = b4a.toString(pngOf(6000, 6000), 'base64')
  const preview = { url, site: 'a.bg', title: null, description: null, imageUrl: url, image: null }
  kept.map.set(url, { at: Date.now(), preview, picture, ext: 'png' })
  t.equal(await tried(new Previews(fetch, { save, kept })), null)
})

test("a stranger's picture is only a picture, from only there", async (t) => {
  const asked: string[] = []
  const previews = new Previews(
    async (url) => {
      asked.push(url)
      if (url.endsWith('/moved')) return redirect('/alerts/trigger')
      if (url.endsWith('/page')) return page('<meta property="og:image" content="/x">')
      return photo(pngOf(64, 48), 'image/png')
    },
    { save: async (name) => '/cache/' + name }
  )
  const links = ['https://a.bg/file/moved', 'https://a.bg/file/page', 'https://a.bg/file/a.png']
  for (const url of links) {
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.picture(url)
    await ready
  }
  t.deepStrictEqual(asked, links)
  t.equal(previews.picture(links[0]), null)
  t.equal(previews.picture(links[1]), null)
  t.equal(previews.picture(links[2])!.bytes, 64 * 48 * 4)
})

test("a stranger's picture too big to keep is fetched again from only there", async (t) => {
  const kept = keeper()
  const asked: string[] = []
  let moved = false
  const big = b4a.concat([pngOf(64, 48), b4a.alloc(100_000)])
  const fetch = async (url: string) => {
    asked.push(url)
    return moved ? redirect('https://other.example/') : photo(big, 'image/png')
  }
  const save = async (name: string) => '/cache/' + name
  const url = 'https://a.bg/file/a.png'
  for (const now of [false, true]) {
    moved = now
    const previews = new Previews(fetch, { save, kept })
    const ready = new Promise((resolve) => previews.once('preview', resolve))
    previews.picture(url)
    await ready
    t.equal(previews.picture(url) === null, moved)
  }
  t.deepStrictEqual(asked, [url, url])
})

// The preview of the page linked in scripts/demo-state.py's `--link`, and the
// picture of an alert on its topic, kept as if ekho had fetched them: neither
// exists, and nothing online is asked.
//   node docs/screenshots/previews.ts ~/.ekho
import fs from 'node:fs'
import path from 'node:path'
import Corestore from 'corestore'
import Kept from '../../lib/kept.ts'
import type { KeptPreview } from '../../lib/previews.ts'

const hut = fs.readFileSync(path.join(import.meta.dirname, 'demo-hut.jpg'), 'base64')
const url = 'https://trails.example.org/ridge-hut'
const store = new Corestore(path.join(process.argv[2], 'p2p'))
const kept = new Kept<KeptPreview>(store.get({ name: 'previews' }))

await kept.put(url, {
  at: Date.now(),
  preview: {
    url,
    site: 'trails.example.org',
    title: 'Ridge hut: the way up, water and beds',
    description: 'Two hours from the car park. Open all year, with a stove and room for twelve.',
    imageUrl: null,
    image: null
  },
  picture: hut,
  ext: 'jpg'
})

const webcam = 'http://ntfy.example.net:7777/file/hut.jpg'
await kept.put('picture ' + webcam, {
  at: Date.now(),
  preview: {
    url: webcam,
    site: 'ntfy.example.net:7777',
    title: null,
    description: null,
    imageUrl: webcam,
    image: null
  },
  picture: hut,
  ext: 'jpg'
})
await store.close()

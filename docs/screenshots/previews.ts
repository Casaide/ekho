// The preview of the page linked in scripts/demo-state.py's `--link`, kept as
// if ekho had fetched it: the page doesn't exist, and nothing online is asked.
//   node docs/screenshots/previews.ts ~/.ekho
import fs from 'node:fs'
import path from 'node:path'
import Corestore from 'corestore'
import Kept from '../../lib/kept.ts'
import type { KeptPreview } from '../../lib/previews.ts'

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
  picture: fs.readFileSync(path.join(import.meta.dirname, 'demo-hut.jpg'), 'base64'),
  ext: 'jpg'
})
await store.close()

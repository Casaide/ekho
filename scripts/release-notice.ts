// A release told to those running an older ekho, run by CI on Node.
//
//   node scripts/release-notice.ts build <version> <notes.md>
//     Writes lib/release.json, which the app is built with: its version,
//     what's new in it, and whose word to take for the next.
//
//   node scripts/release-notice.ts publish <platform>...
//     Signs a notice of the release in lib/release.json and gives it to the
//     relays every ekho starts with. The platforms are those it can be had for.
//
// Both take the key in RELEASE_NOTICE_KEY, 64 hex digits. Without one, a
// release goes out as ever and nobody is told.

import fs from 'node:fs'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { notice } from '../lib/release.ts'
import type { Release } from '../lib/release.ts'
import { SUGGESTED_RELAYS } from '../lib/relays.ts'
import { NONE } from './notes.ts'

const FILE = 'lib/release.json'
// How long a relay has to take it, in ms.
const ANSWER = 20_000

const [command, ...args] = process.argv.slice(2)
const hex = (process.env.RELEASE_NOTICE_KEY ?? '').trim()

if (hex !== '' && !/^[0-9a-f]{64}$/i.test(hex)) {
  console.error('RELEASE_NOTICE_KEY is not 64 hex digits.')
  process.exit(1)
}
const secret = hex === '' ? null : Uint8Array.from(Buffer.from(hex, 'hex'))

if (command === 'build') {
  const [version, file] = args
  // Nothing to notice: nothing to say of it either.
  const text = fs.readFileSync(file, 'utf8').replace(/^\*\*Full Changelog\*\*.*$/m, '')
  const notes = text.includes(NONE) ? '' : text.trim()
  const key = secret === null ? '' : getPublicKey(secret)
  fs.writeFileSync(FILE, JSON.stringify({ version, notes, key }) + '\n')
  if (key === '') console.log('No RELEASE_NOTICE_KEY: this ekho will hear of no newer one.')
} else if (command === 'publish') {
  const release: Release = JSON.parse(fs.readFileSync(FILE, 'utf8'))
  if (secret === null) {
    console.log('No RELEASE_NOTICE_KEY: nobody is told.')
  } else if (release.notes === '') {
    console.log('Nothing to notice in this one: nobody is told.')
  } else {
    await publish(finalizeEvent(notice(release, args, Math.floor(Date.now() / 1000)), secret))
  }
} else {
  console.error('Usage: release-notice.ts build <version> <notes.md> | publish <platform>...')
  process.exit(2)
}

async function publish(event: { id: string }): Promise<void> {
  const took = await Promise.all(SUGGESTED_RELAYS.map((url) => give(url, event)))
  if (!took.includes(true)) {
    console.error('No relay took it: run this job again.')
    process.exit(1)
  }
  process.exit(0)
}

function give(url: string, event: { id: string }): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url)
    const done = (took: boolean, why: string) => {
      clearTimeout(timer)
      console.log(url + ': ' + why)
      socket.close()
      resolve(took)
    }
    const timer = setTimeout(() => done(false, 'no answer'), ANSWER)
    socket.onopen = () => socket.send(JSON.stringify(['EVENT', event]))
    socket.onerror = () => done(false, 'could not connect')
    socket.onmessage = ({ data }) => {
      const [type, id, took, reason] = JSON.parse(String(data))
      if (type === 'OK' && id === event.id) done(took, took ? 'told' : 'refused: ' + reason)
    }
  })
}

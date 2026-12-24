import fs from 'bare-fs'
import NDKObject from 'bare-ndk/object'
import './own-theme.ts'
import prompt from './prompt.ts'

const original = (NDKObject as any).prototype._dispatch
// Any answer from another thread wakes ekho, and this one takes a moment.
prompt(NDKObject as any, (done) => fs.access('/', done))

// PROBE: how long after an event a timer set in it runs, with the poke and without.
const plain = (NDKObject as any).prototype
const poked = plain._dispatch
let last = 0
let n = 0
let quiet = false
plain._dispatch = function (name: string, ...args: unknown[]) {
  const now = Date.now()
  if (name === 'down' && !quiet && now - last > 700) {
    last = now
    const without = n++ % 2 === 1
    quiet = without
    setTimeout(() => {
      quiet = false
      console.error('probe', without ? 'without' : 'with', Date.now() - now)
    }, 0)
  }
  ;(quiet ? original : poked).call(this, name, ...args)
}

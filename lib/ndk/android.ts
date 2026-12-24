import fs from 'bare-fs'
import NDKObject from 'bare-ndk/object'
import './own-theme.ts'
import prompt from './prompt.ts'

// Any answer from another thread wakes ekho, and this one takes a moment.
prompt(NDKObject as any, (done) => fs.access('/', done))

// PROBE: how long after an event a timer set in it runs, with the poke and without.
const plain = (NDKObject as any).prototype
const poked = plain._dispatch
let last = 0
let n = 0
plain._dispatch = function (name: string, ...args: unknown[]) {
  const touch = /pointer|touch|up|down/i.test(name)
  const now = Date.now()
  if (touch && now - last > 700) {
    last = now
    const without = n++ % 2 === 1
    setTimeout(() => console.error('probe', without ? 'without' : 'with', name, Date.now() - now), 0)
    if (without) return this.emit(name)
  }
  poked.call(this, name, ...args)
}

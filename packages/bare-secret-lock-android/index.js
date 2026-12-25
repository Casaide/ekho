const registry = require('bare-jni-registry')
const binding = require('./binding')

let ready = false
let last = 0
const waiting = new Map()

function start() {
  if (ready) return
  ready = true
  binding.init((id, data, problem) => {
    const { resolve, reject } = waiting.get(id)
    waiting.delete(id)
    // LockBridge.java says these two so.
    if (problem === null) resolve(new Uint8Array(data))
    else if (problem === 'cancelled') resolve(null)
    else reject(failed(problem))
  })
}

// Whether the phone has a screen lock to ask for.
exports.ready = function () {
  return binding.ready()
}

// `data`, a key or so, sealed under a new key of the phone's own named `name`.
// The phone asks for the fingerprint or screen lock, with `title` over it.
// Resolves with null if they cancelled.
exports.seal = function (name, data, title) {
  return run(true, name, data, title)
}

// What `seal` gave, opened the same way. Rejects with the code GONE when the
// phone no longer has the key: its screen lock was taken off, or this is
// another phone; with REFUSED and Android's own words when it wouldn't ask.
exports.open = function (name, sealed, title) {
  return run(false, name, sealed, title)
}

// Whether the phone still has the key of that name, asking for nothing.
exports.has = function (name) {
  return binding.has(name)
}

// The phone's key thrown away: what it sealed never opens again.
exports.forget = function (name) {
  binding.forget(name)
}

// Copied without being shown, and off the clipboard after `ms`.
exports.copy = function (words, ms) {
  binding.copy(words, ms)
}

// Keep the window `view` is in, a bare-ndk view, out of screenshots and the
// list of recent apps, or let it be in them again.
exports.hide = function (view, on) {
  binding.hide(registry.adopt(binding, view), on)
}

function run(seal, name, data, title) {
  start()
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    try {
      binding.run(id, seal, name, data, title)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

function failed(problem) {
  // What Android says to the user, as after too many tries.
  const said = problem.startsWith('said:') ? problem.slice(5) : null
  const err = new Error(said ?? 'The lock failed: ' + problem)
  err.code = problem === 'gone' ? 'GONE' : said === null ? 'FAILED' : 'REFUSED'
  return err
}

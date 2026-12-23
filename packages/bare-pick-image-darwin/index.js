const binding = require('./binding')

let ready = false
let waiting = null

let last = 0
const shrinking = new Map()

function start() {
  if (ready) return
  ready = true
  binding.init(
    (data) => {
      const resolve = waiting
      waiting = null
      if (resolve !== null) resolve(data === null ? null : new Uint8Array(data))
    },
    (id, problem) => {
      const { resolve, reject } = shrinking.get(id)
      shrinking.delete(id)
      if (problem === null) resolve()
      else reject(new Error("Couldn't make a small copy: " + problem))
    }
  )
}

// Ask the user for a picture with the system file dialog. Resolves with a
// JPEG of the whole picture, fitted within `size` by `size` pixels and at
// most `max` bytes, or null if they cancelled or it couldn't be made that
// small. One at a time.
module.exports = function pick({ size = 640, max = 300 * 1024 } = {}) {
  start()
  // A pick that never came back (its screen was closed without an answer)
  // gives way to the new one.
  if (waiting !== null) waiting(null)
  return new Promise((resolve, reject) => {
    waiting = resolve
    try {
      binding.pick(size, max)
    } catch (err) {
      waiting = null
      reject(err)
    }
  })
}

// The square at `x`, `y`, `side` pixels across, of a picture `pick` gave,
// scaled to `size` across, as a JPEG of at most `max` bytes, or null if it
// couldn't be made that small.
module.exports.crop = function crop(picture, { x, y, side }, { size = 160, max = 10 * 1024 } = {}) {
  const data = binding.crop(picture, x, y, side, size, max)
  return data === null ? null : new Uint8Array(data)
}

// A small copy of the picture at `from`, a path, as a JPEG at the
// path `to`, upright, fitted within `size` by `size` pixels and at most `max`
// bytes. Rejects if it couldn't be read, or is too large to.
module.exports.shrink = function shrink(from, to, { size = 640, max = 300 * 1024 } = {}) {
  start()
  const id = ++last
  return new Promise((resolve, reject) => {
    shrinking.set(id, { resolve, reject })
    try {
      binding.shrink(id, from, to, size, max)
    } catch (err) {
      shrinking.delete(id)
      reject(err)
    }
  })
}

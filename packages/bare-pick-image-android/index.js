const binding = require('./binding')

let ready = false
let waiting = null

// Ask the user for a picture with the system photo picker. Resolves with a
// JPEG of the whole picture, fitted within `size` by `size` pixels and at
// most `max` bytes, or null if they cancelled or it couldn't be made that
// small. One at a time.
module.exports = function pick({ size = 640, max = 300 * 1024 } = {}) {
  if (!ready) {
    ready = true
    binding.init((data) => {
      const resolve = waiting
      waiting = null
      if (resolve !== null) resolve(data === null ? null : new Uint8Array(data))
    })
  }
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

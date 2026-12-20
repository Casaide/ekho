const binding = require('./binding')

let ready = false
let waiting = null

// Ask the user for a picture with the system photo picker. Resolves with a
// square JPEG `size` pixels across and at most `max` bytes, or null if they
// cancelled or it couldn't be made that small. One at a time.
module.exports = function pick({ size = 160, max = 10 * 1024 } = {}) {
  if (!ready) {
    ready = true
    binding.init((data) => {
      const resolve = waiting
      waiting = null
      if (resolve !== null) resolve(data === null ? null : new Uint8Array(data))
    })
  }
  if (waiting !== null) return Promise.reject(new Error('Already picking'))
  return new Promise((resolve) => {
    waiting = resolve
    binding.pick(size, max)
  })
}

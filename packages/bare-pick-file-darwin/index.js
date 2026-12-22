const binding = require('./binding')

let ready = false
let waiting = null

// Ask the user for a file with the system file dialog. Resolves with its
// path, or null if they cancelled. One at a time.
module.exports = function pick() {
  if (!ready) {
    ready = true
    binding.init((path) => {
      const resolve = waiting
      waiting = null
      if (resolve !== null) resolve(path)
    })
  }
  // A pick that never came back gives way to the new one.
  if (waiting !== null) waiting(null)
  return new Promise((resolve, reject) => {
    waiting = resolve
    try {
      binding.pick()
    } catch (err) {
      waiting = null
      reject(err)
    }
  })
}

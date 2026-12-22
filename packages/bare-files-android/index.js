const binding = require('./binding')

let ready = false
let waiting = null

// Ask the user for a file with the system's file picker. Resolves with it
// open for reading, or null if they cancelled; rejects if it couldn't be
// opened. One at a time.
exports.pick = function pick() {
  if (!ready) {
    ready = true
    binding.init((fd, name, size) => {
      const pending = waiting
      waiting = null
      if (pending === null) return
      if (fd === -1) pending.resolve(null)
      else if (fd < 0) pending.reject(new Error("Couldn't open the file"))
      else pending.resolve({ fd, name, size: size < 0 ? null : size })
    })
  }
  // A pick that never came back (its screen was closed without an answer)
  // gives way to the new one.
  if (waiting !== null) waiting.resolve(null)
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject }
    try {
      binding.pick()
    } catch (err) {
      waiting = null
      reject(err)
    }
  })
}

exports.create = binding.create
exports.write = binding.write
exports.commit = binding.commit
exports.discard = binding.discard
exports.open = binding.open

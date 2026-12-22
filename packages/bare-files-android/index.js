const binding = require('./binding')

let ready = false
let last = 0
// Those not back yet, by number: a slow one, as a file kept online is, still
// goes to whoever asked for it.
const waiting = new Map()

// Ask the user for a file with the system's file picker. Resolves with it
// open for reading, or null if they cancelled; rejects if it couldn't be
// opened.
exports.pick = function pick() {
  if (!ready) {
    ready = true
    binding.init((id, fd, name, size) => {
      const pending = waiting.get(id)
      waiting.delete(id)
      if (fd === -1) pending.resolve(null)
      else if (fd < 0) pending.reject(new Error("Couldn't open the file"))
      else pending.resolve({ fd, name, size: size < 0 ? null : size })
    })
  }
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    try {
      binding.pick(id)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

exports.create = binding.create
exports.write = binding.write
exports.commit = binding.commit
exports.discard = binding.discard
exports.open = binding.open

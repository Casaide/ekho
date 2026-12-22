const binding = require('./binding')

let ready = false
let last = 0
// Those not back yet, by number, so each goes to whoever asked for it.
const waiting = new Map()

// Ask the user for a file with the system file dialog. Resolves with its
// path, or null if they cancelled.
module.exports = function pick() {
  if (!ready) {
    ready = true
    binding.init((id, path) => {
      const resolve = waiting.get(id)
      waiting.delete(id)
      resolve(path)
    })
  }
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, resolve)
    try {
      binding.pick(id)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

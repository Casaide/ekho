const binding = require('./binding')

let ready = false
// From anywhere: the system can end ekho while its picker is open, and an
// answer to the last run's pick mustn't be taken for one of this run's.
let last = Math.floor(Math.random() * 1e9)
// Those not back yet, by number: a slow one, as a file kept online is, still
// goes to whoever asked for it.
const waiting = new Map()

// Ask the user for a file with the system's file picker. Resolves with it
// open for reading, or null if they cancelled; rejects if it couldn't be
// opened.
exports.pick = function pick() {
  return ask(binding.pick)
}

// Have the user take a photo in the phone's camera app. Resolves as `pick`
// does; rejects with NO_CAMERA when no app here takes one, or NO_PHOTO if
// what it took couldn't be read. If the system ended this app meanwhile, the
// photo is in `shared` at its next start.
exports.take = function take() {
  return ask(binding.take)
}

function ask(open) {
  if (!ready) {
    ready = true
    binding.init((id, fd, name, size) => {
      const pending = waiting.get(id)
      if (pending === undefined) {
        if (fd >= 0) binding.close(fd)
        return
      }
      waiting.delete(id)
      if (fd === -1) pending.resolve(null)
      else if (fd === -3) pending.reject(new Error('NO_CAMERA'))
      else if (fd === -4) pending.reject(new Error('NO_PHOTO'))
      else if (fd < 0) pending.reject(new Error("Couldn't open the file"))
      else pending.resolve({ fd, name, size: size < 0 ? null : size })
    })
  }
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    try {
      open(id)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

// What another app shared with this one (ShareActivity), once: null if
// nothing was since it was last asked. Ask on starting and on coming back to
// the app. Its files are open for reading, and the caller's to close.
exports.shared = function shared() {
  const json = binding.shared()
  return json === null ? null : JSON.parse(json)
}

// Called when something is shared while the app runs, for `shared` to give.
// One function, for as long as the app runs.
exports.onshared = binding.onshared

exports.create = binding.create
exports.write = binding.write
exports.commit = binding.commit
exports.discard = binding.discard
exports.open = binding.open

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

// Ask the user for photos they have, with the phone's photo picker: several at
// once. Resolves with them open for reading, none if they cancelled, and how
// many couldn't be opened.
exports.photos = function photos() {
  return ask(binding.photos, { files: [], left: 0 })
}

// Have the user take a photo in the phone's camera app. Resolves as `pick`
// does; rejects with NO_CAMERA when no app here takes one, or NO_PHOTO if
// what it took couldn't be read. If the system ended this app meanwhile, the
// photo is in `shared` at its next start.
exports.take = function take() {
  return ask(binding.take)
}

// Have the user pick a folder on this phone, to write to from now on, also
// after a restart: its address, or null if they cancelled. Rejects with
// NOT_HERE for one that isn't on it.
exports.folder = function folder() {
  return ask(binding.folder)
}

// `all`: where the answers gather, when more than one can come.
function ask(open, all = null) {
  if (!ready) {
    ready = true
    binding.init((id, fd, name, size) => {
      const pending = waiting.get(id)
      if (pending === undefined) {
        if (fd >= 0) binding.close(fd)
        return
      }
      if (pending.all !== null && fd !== -1) {
        if (fd < 0) pending.all.left++
        else pending.all.files.push(file(fd, name, size))
        return
      }
      waiting.delete(id)
      if (fd === -1) pending.resolve(pending.all)
      else if (fd === -3) pending.reject(new Error('NO_CAMERA'))
      else if (fd === -4) pending.reject(new Error('NO_PHOTO'))
      else if (fd === -5) pending.reject(new Error('NOT_HERE'))
      else if (fd === -6) pending.resolve({ uri: name })
      else if (fd < 0) pending.reject(new Error("Couldn't open the file"))
      else pending.resolve(file(fd, name, size))
    })
  }
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, all })
    try {
      open(id)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

function file(fd, name, size) {
  return { fd, name, size: size < 0 ? null : size }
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

// The chats the share menu offers by name, the first to come first, in place of
// those before: `[{ id, name, picture, person, files, link, used }]`. `picture` is an
// image file or null, `files` whether it takes more than words, `link` what
// opens the chat, `used` whether it was written in since the last time, which
// some phones rank them by. One picked comes with what was shared, as `to`.
exports.offer = function offer(chats) {
  binding.offer(JSON.stringify(chats))
}

exports.create = binding.create
exports.createIn = binding.createIn
exports.read = binding.read
exports.write = binding.write
exports.commit = binding.commit
exports.discard = binding.discard
exports.remove = binding.remove
exports.release = binding.release
exports.open = binding.open

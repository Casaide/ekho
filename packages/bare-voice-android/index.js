const EventEmitter = require('bare-events')
const binding = require('./binding')

let ready = false
let last = 0
// Asked for and not answered yet, by number.
const waiting = new Map()
// What hears of what happens: `end` and `interrupted`.
let speaker = null
let microphone = null

function init() {
  if (ready) return
  ready = true
  binding.init(
    (id, done) => {
      const { resolve, reject } = waiting.get(id)
      waiting.delete(id)
      if (done) resolve()
      else reject(new Error('FAILED'))
    },
    (event) => {
      if (event === 0) speaker.emit('end')
      else if (event === 1) speaker.emit('interrupted')
      else microphone.emit('interrupted')
    }
  )
}

function ask(call) {
  init()
  const id = ++last
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    try {
      call(id)
    } catch (err) {
      waiting.delete(id)
      reject(err)
    }
  })
}

// Records to a file: AAC in MP4, one voice at 16 kHz. `permission` says whether
// the app may (`granted()`), and asks (`ask()`). One per app.
//
// Events: interrupted, when something else, as a call, takes the sound.
exports.Microphone = class Microphone extends EventEmitter {
  constructor(permission) {
    super()
    this._permission = permission
    microphone = this
  }

  get granted() {
    return this._permission.granted()
  }

  ask() {
    return this._permission.ask()
  }

  // Resolves once it listens.
  start(file) {
    return ask((id) => binding.record(id, file))
  }

  // How loud it was since last asked, 0 to 1.
  level() {
    return binding.level()
  }

  // Resolves once the file is whole.
  stop() {
    return ask((id) => binding.finish(id))
  }
}

// Plays a file. One per app.
//
// Events: end, once it's played; interrupted, when something else has to be
// heard or the headphones are pulled out.
exports.Speaker = class Speaker extends EventEmitter {
  constructor() {
    super()
    speaker = this
  }

  play(file, { at = 0, speed = 1 } = {}) {
    return ask((id) => binding.play(id, file, Math.round(at), speed))
  }

  // How far in it is, in ms.
  at() {
    return binding.at()
  }

  setSpeed(speed) {
    init()
    binding.setSpeed(speed)
  }

  stop() {
    init()
    binding.halt()
  }
}

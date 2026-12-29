const EventEmitter = require('bare-events')
const binding = require('./binding')

// Plays a file. One per app.
//
// Events: end, once it's played.
exports.Speaker = class Speaker extends EventEmitter {
  constructor() {
    super()
    this._ready = false
    this._last = 0
    // Asked for and not answered yet, by number.
    this._waiting = new Map()
  }

  play(file, { at = 0, speed = 1 } = {}) {
    this._init()
    const id = ++this._last
    return new Promise((resolve, reject) => {
      this._waiting.set(id, { resolve, reject })
      binding.play(id, file, at / 1000, speed)
    })
  }

  // How far in it is, in ms.
  at() {
    return Math.round(binding.at() * 1000)
  }

  setSpeed(speed) {
    binding.setSpeed(speed)
  }

  stop() {
    binding.stop()
  }

  _init() {
    if (this._ready) return
    this._ready = true
    // `id` 0: what played is over.
    binding.init((id, done) => {
      if (id === 0) {
        this.emit('end')
        return
      }
      const { resolve, reject } = this._waiting.get(id)
      this._waiting.delete(id)
      if (done) resolve()
      else reject(new Error('FAILED'))
    })
  }
}

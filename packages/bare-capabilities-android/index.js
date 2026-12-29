const EventEmitter = require('bare-events')
const binding = require('./binding')

// The app's capabilities, offered to Boldly (Casaide/boldly docs/android.md):
// Boldly binds the app's CapabilitiesService and asks one verb at a time;
// each comes here as a `call` event, to be answered once with `answer` or
// `fail`. `news` tells whoever watches an event that it happened. One
// instance per app. Until `ready`, and once the app's code stops, every call
// is away.
//
// Nothing here throws: a call that fails on the Java side says why through
// `broken`.
//
// Events: call ({ id, caller, verb, params }), broken (reason).
class Capabilities extends EventEmitter {
  constructor() {
    super()
    this._inited = false
    this.error = null
  }

  ready() {
    if (this._inited) return true
    this._inited = this._call(() => {
      binding.init((type, json) => this._event(type, json))
      return true
    }, false)
    return this._inited
  }

  answer(id, value) {
    this._call(() => binding.answer(id, JSON.stringify(value ?? null)), undefined)
  }

  // code: away, denied, unknown or failed.
  fail(id, code, text) {
    this._call(() => binding.fail(id, code, text), undefined)
  }

  news(event) {
    this._call(() => binding.news(event), undefined)
  }

  _event(type, json) {
    try {
      if (type === 'call') this.emit('call', JSON.parse(json))
    } catch (err) {
      this._broke(err)
    }
  }

  _call(fn, fallback) {
    try {
      const result = fn()
      this.error = null
      return result
    } catch (err) {
      this._broke(err)
      return fallback
    }
  }

  _broke(err) {
    this.error = err instanceof Error ? err.message : String(err)
    try {
      this.emit('broken', this.error)
    } catch {}
  }
}

module.exports = new Capabilities()

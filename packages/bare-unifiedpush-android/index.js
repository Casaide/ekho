const EventEmitter = require('bare-events')
const binding = require('./binding')
const parse = require('./state')

// UnifiedPush on Android, the app's side: register with a push app (ntfy,
// Sunup, any distributor), get its endpoint and the keys to encrypt to, and
// hear wake-ups while the app runs. While it doesn't, the Java side decrypts
// them and posts the notification itself. One instance per app.
//
// Nothing here throws: a call that fails on the Java side gives what it
// would give with nothing set up, and says why through `broken`.
//
// Events: endpoint (url), when the push app gives one; failed (reason);
// unregistered; wake (object), a decrypted wake-up while the app runs;
// broken (reason), when a call failed.
class UnifiedPush extends EventEmitter {
  constructor() {
    super()
    this._inited = false
    this.error = null
  }

  // Started once; one that failed is tried again on the next call.
  ready() {
    if (this._inited) return true
    this._inited = this._call(() => {
      binding.init((type, json) => this._event(type, json))
      return true
    }, false)
    return this._inited
  }

  // The push apps installed: [{ id, name }].
  distributors() {
    if (!this.ready()) return []
    return this._call(() => JSON.parse(binding.distributors()), [])
  }

  // { distributor, endpoint, p256dh, auth, status, reason }; status is none,
  // on, failed, gone, or broken (this addon failed, with the reason).
  state() {
    const broken = () => ({
      distributor: null,
      endpoint: null,
      status: 'broken',
      reason: this.error
    })
    if (!this.ready()) return broken()
    return this._call(() => parse(binding.state()), null) ?? broken()
  }

  // `vapid`: the public key pushes are signed with (base64url). `about`:
  // what the push app shows the user for this registration.
  register(distributor, vapid, about = '') {
    if (!this.ready()) return
    this._call(() => binding.register(distributor, vapid, about), undefined)
  }

  unregister() {
    if (!this.ready()) return
    this._call(() => binding.unregister(), undefined)
  }

  // { address: { id, name } }: the notification id and name for each
  // conversation, for wake-ups shown while the app is closed.
  conversations(map) {
    if (!this.ready()) return
    this._call(() => binding.setConversations(JSON.stringify(map)), undefined)
  }

  _event(type, json) {
    try {
      if (type === 'wake') this.emit('wake', JSON.parse(json))
      else if (type === 'endpoint') this.emit('endpoint', json)
      else if (type === 'failed') this.emit('failed', json || null)
      else if (type === 'unregistered') this.emit('unregistered')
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

module.exports = new UnifiedPush()

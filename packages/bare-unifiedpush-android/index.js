const EventEmitter = require('bare-events')
const binding = require('./binding')

// UnifiedPush on Android, the app's side: register with a push app (ntfy,
// Sunup, any distributor), get its endpoint and the keys to encrypt to, and
// hear wake-ups while the app runs. While it doesn't, the Java side decrypts
// them and posts the notification itself. One instance per app.
//
// Events: endpoint (url), when the push app gives one; failed (reason);
// unregistered; wake (object), a decrypted wake-up while the app runs.
class UnifiedPush extends EventEmitter {
  constructor() {
    super()
    this._ready = false
  }

  ready() {
    if (this._ready) return
    this._ready = true
    binding.init((type, json) => {
      if (type === 'wake') this.emit('wake', JSON.parse(json))
      else if (type === 'endpoint') this.emit('endpoint', json)
      else if (type === 'failed') this.emit('failed', json || null)
      else if (type === 'unregistered') this.emit('unregistered')
    })
  }

  // The push apps installed: [{ id, name }].
  distributors() {
    this.ready()
    return JSON.parse(binding.distributors())
  }

  // { distributor, endpoint, p256dh, auth, status, reason }; status is none,
  // on, failed or gone.
  state() {
    this.ready()
    return JSON.parse(binding.state())
  }

  // `vapid`: the public key pushes are signed with (base64url). `about`:
  // what the push app shows the user for this registration.
  register(distributor, vapid, about = '') {
    this.ready()
    binding.register(distributor, vapid, about)
  }

  unregister() {
    this.ready()
    binding.unregister()
  }

  // { address: { id, name } }: the notification id and name for each
  // conversation, for wake-ups shown while the app is closed.
  conversations(map) {
    this.ready()
    binding.setConversations(JSON.stringify(map))
  }
}

module.exports = new UnifiedPush()

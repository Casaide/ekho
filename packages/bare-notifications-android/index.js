const EventEmitter = require('bare-events')
const binding = require('./binding')

// Notifications on Android: show, cancel, ask for the permission, and hear
// when one is tapped. One instance per app.
const NOTIFY = 'android.permission.POST_NOTIFICATIONS'

class Notifications extends EventEmitter {
  constructor() {
    super()
    this._ready = false
    this._asking = Promise.resolve()
    this._opened = null
  }

  // Set up the channel, named as the user sees it in the app's settings.
  // Called by the first other call if not before.
  ready(channel = 'Messages') {
    if (this._ready) return
    this._ready = true
    binding.init(
      channel,
      (id) => {
        // Tapped before anyone listens, as when it started the app.
        if (!this.emit('open', id)) this._opened = id
      },
      (granted) => this.emit('permission', granted)
    )
  }

  // The one tapped before anyone listened, as when it started the app, once,
  // or null.
  opened() {
    this.ready()
    const id = this._opened ?? binding.tapped()
    this._opened = null
    return id === -1 ? null : id
  }

  get granted() {
    return this.allowed([NOTIFY])
  }

  // Whether every runtime permission named is granted.
  allowed(names) {
    this.ready()
    return binding.granted(names.join(','))
  }

  // Ask for runtime permissions (notifications by default), once an activity
  // is on screen; resolves with true if all were granted. One dialog at a
  // time: a request made while another is open waits for it.
  request(names = [NOTIFY]) {
    this.ready()
    const asked = this._asking.then(
      () =>
        new Promise((resolve) => {
          this.once('permission', resolve)
          binding.request(names.join(','))
        })
    )
    this._asking = asked
    return asked
  }

  // `person` ({ key, name, picture }): who it's from, shown as a conversation
  // the user can make a priority one, with the image file at `picture`, if any. `quiet`: no sound or vibration.
  show(id, { title, body = '', quiet = false, person = null }) {
    this.ready()
    const { key = '', name = '', picture = null } = person || {}
    binding.show(id, title, body, quiet, key, name, picture || '')
  }

  cancel(id) {
    this.ready()
    if (id === undefined) binding.cancel()
    else binding.cancel(id)
  }
}

module.exports = new Notifications()

const binding = require('./binding')

// Open a link in the default browser, or a page of the phone's settings:
// `settings:bluetooth`, `settings:lock` (screen lock) or `settings:app` (this
// app's own, with what it's allowed). Throws if nothing can open it.
module.exports = function open(url) {
  binding.open(url)
}

// The link that opened the app (LinkActivity), once: null if none did since
// it was last asked. Ask on starting and on coming back to the app.
module.exports.opened = function opened() {
  return binding.opened()
}

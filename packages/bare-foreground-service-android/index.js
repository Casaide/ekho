const binding = require('./binding')

// Keep the app running while it's off screen, with an ongoing notification
// saying so. Start it while the app is on screen: Android refuses otherwise.

exports.start = function start({
  title,
  body = '',
  channel = 'Running in the background',
  awake = false,
  stopped = null
}) {
  binding.start(channel, title, body, awake, stopped)
}

// Change the notification of a running service, the same way.
exports.update = exports.start

exports.stop = function stop() {
  binding.stop()
}

// Leave the app as the home button does, still running.
exports.background = function background() {
  binding.background()
}

// The icons in the phone's own bars: light ones for a dark page, or dark.
exports.bars = function bars(dark) {
  binding.bars(dark)
}

// Whether battery optimisation leaves the app alone in the background.
exports.unrestricted = function unrestricted() {
  return binding.unrestricted()
}

// Ask, with the system's dialog, to let the app run unrestricted.
exports.askUnrestricted = function askUnrestricted() {
  binding.askUnrestricted()
}

// Wake the phone every `minutes` while running, for the app to check its
// connections: a sleeping phone runs no timers. 0 for never.
exports.check = function check(minutes) {
  binding.check(minutes)
}

// Why the app went the last time it was wanted to run: { reason, at }
// (reason: killed, swiped, boot or update), or null. Read once.
exports.lastStop = function lastStop() {
  const json = binding.lastStop()
  return json === '' ? null : JSON.parse(json)
}

// Why the app's processes ended since last asked, newest first: { process,
// reason, status, description, importance, memory, at, stack, trace }. `stack`
// is an uncaught Java exception's; `trace` a file of what Android wrote of it,
// to delete once read: a tombstone (protobuf) for a native crash.
exports.exits = function exits() {
  return JSON.parse(binding.exits())
}

// Listen for direct messages while the app is closed, in a process of its
// own: { pub, secret, relays, names, chats, others, offered }, or null for off. It opens each
// message and tells it only while the app isn't running: while it's bound.
// Call it on screen. `bound` false lets it go without stopping it, for an app
// that can't hear its own messages off screen.
exports.listen = function listen(config, bound = true) {
  binding.listen(config === null ? '' : JSON.stringify(config), bound)
}

// The listener's config changed off screen (a mute, a contact): written
// for it to read, as nothing can be started off screen.
exports.listenWrite = function listenWrite(config) {
  binding.listenWrite(config === null ? '' : JSON.stringify(config))
}

# bare-voice-android

Records voice notes from the microphone and plays them on Android, for the
[Bare](https://github.com/holepunchto/bare) runtime.

```js
const { Microphone, Speaker } = require('bare-voice-android')

const mic = new Microphone({ granted: () => true, ask: async () => true })
await mic.start('/path/note.m4a')
mic.level() // how loud it was since last asked, 0 to 1
await mic.stop()

const speaker = new Speaker()
speaker.on('end', () => {})
await speaker.play('/path/note.m4a', { at: 0, speed: 1.5 })
```

The app needs `android.permission.RECORD_AUDIO` in its manifest and has to ask
for it: `permission` is how. Opening the microphone or a file happens on a
thread of its own. Other apps' sound stops meanwhile, and both say `interrupted`
when something else, as a call, takes it.

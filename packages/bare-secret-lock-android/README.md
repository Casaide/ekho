# bare-secret-lock-android

Seal a key behind the phone's fingerprint, face or screen lock on Android, for the [Bare](https://github.com/holepunchto/bare) runtime. It's sealed under a key of the Android Keystore, which never leaves the phone's hardware and works once each time the lock is given. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

The app's manifest asks for one permission, which Android gives without asking the user:

```xml
<uses-permission android:name="android.permission.USE_BIOMETRIC" />
```

## Usage

```js
const lock = require('bare-secret-lock-android')

if (lock.ready()) {
  // Asks for the lock; null if they cancelled
  const sealed = await lock.seal('my key', key, 'Lock your secrets')
  // Rejects with the code GONE if the phone's key is no longer there
  const opened = await lock.open('my key', sealed, 'Open your secrets')
}

lock.has('my key') // whether it's still there, asking for nothing: taking the screen lock off ends it
lock.forget('my key')

lock.copy('hunter2', 60_000) // not shown as it's copied, cleared after a minute
lock.hide(view, true) // no screenshots while it's on
```

## License

Apache-2.0

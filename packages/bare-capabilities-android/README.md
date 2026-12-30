# bare-capabilities-android

An app's capabilities, offered to [Boldly](https://github.com/Casaide/boldly) and the apps signed with its key, from the Bare runtime on Android. The format and the wire are Boldly's own: see `docs/android.md` there.

Declare the service and the capabilities file in the app's manifest:

```xml
<service android:name="bare.capabilities.android.CapabilitiesService" android:exported="true">
  <intent-filter><action android:name="casa.cassidy.boldly.CAPABILITIES" /></intent-filter>
  <meta-data android:name="casa.cassidy.boldly.capabilities" android:resource="@raw/boldly" />
</service>
```

Then answer each call:

```js
const capabilities = require('bare-capabilities-android')

capabilities.on('call', ({ id, verb, params }) => {
  try {
    capabilities.answer(id, answer(verb, params))
  } catch (err) {
    capabilities.fail(id, 'failed', err.message)
  }
})
capabilities.ready()
```

A caller is let in only when it's signed with Boldly's key (`Capabilities.trusted()`), checked by its uid as Android gives it, never by what it says, before anything it sent is read. Anyone else's calls are dropped, with no answer. Until `ready()`, and once the app's code stops, every call is `away`: Android may start the process for the bind with no app code running.

`android/Capabilities.java` began as Boldly's `examples/android/Capabilities.java`. Here it also checks the caller on the binder's thread, survives a call it can't read, and says when an answer is too long to carry. Keep those when taking changes from there.

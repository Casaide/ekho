# bare-unifiedpush-android

[UnifiedPush](https://unifiedpush.org) for a [Bare](https://github.com/holepunchto/bare) app on Android: register with the push app the user has (ntfy, Sunup or any other distributor), get an endpoint to push to, and receive Web Push messages (RFC 8291) even while the app is closed. Built like [bare-navigation-android](https://github.com/holepunchto/bare-navigation-android): a native addon with small Java classes, packed into the APK by `bare-build`.

It implements the app side of the UnifiedPush Android spec (AND_3) itself, without the connector library, which needs Gradle.

A Bare app's code runs only while its activity does, so a message that arrives while the app is closed can't wait for it. The Java side decrypts it, with a key kept in the Android Keystore, and posts the notification itself. While the app runs, it hands the message to the app instead.

Lives in the ekho repo for now; built from source by `scripts/build-addons.sh`.

## Installation

```
npm i ./packages/bare-unifiedpush-android --install-links
```

Declare the receiver, and that the app looks for push apps:

```xml
<queries>
  <intent>
    <action android:name="org.unifiedpush.android.distributor.REGISTER" />
  </intent>
</queries>

<application ...>
  <receiver
    android:name="bare.unifiedpush.android.PushReceiver"
    android:exported="true">
    <intent-filter>
      <action android:name="org.unifiedpush.android.connector.MESSAGE" />
      <action android:name="org.unifiedpush.android.connector.NEW_ENDPOINT" />
      <action android:name="org.unifiedpush.android.connector.REGISTRATION_FAILED" />
      <action android:name="org.unifiedpush.android.connector.UNREGISTERED" />
    </intent-filter>
  </receiver>
  <service
    android:name="bare.unifiedpush.android.RaiseService"
    android:exported="true">
    <intent-filter>
      <action android:name="org.unifiedpush.android.connector.RAISE_TO_FOREGROUND" />
    </intent-filter>
  </service>
</application>
```

## Usage

```js
const push = require('bare-unifiedpush-android')

const [distributor] = push.distributors()
push.register(distributor.id, vapidPublicKey, 'messages')
push.on('endpoint', (endpoint) => {
  const { p256dh, auth } = push.state()
  // Give the endpoint and keys to whatever sends the pushes.
})
push.on('wake', (wake) => console.log('woken', wake))
```

## Messages

A message is Web Push (RFC 8291, aes128gcm, one record) of a JSON object:

```
{ "v": 1, "id": "…", "conversation": "irc:#mesh", "from": "ana", "text": "…", "channel": true, "quiet": false, "count": 1 }
```

`id` is shown once however often it arrives. `conversation` is looked up in the map given to `conversations()` for the notification's id and name. `quiet` ones share one low-importance notification. Anything that doesn't decrypt with the app's key and auth secret is dropped: anyone who learns the endpoint can post to it.

## An address per sender

Beside that one registration, any number of senders can each have an address of their own, known by an id the app picks (in ekho, a machine's public key). They share one key, apart from the first registration's.

```js
push.setOpener({
  secret,
  names: { [id]: { id: 7, name: 'nas', key: 'machine:nas', picture: null } }
})
push.addSender(id, distributor.id, vapidPublicKey, 'nas')
push.on('senders', () => console.log(push.senders())) // { p256dh, auth, senders: { [id]: { endpoint, status } } }
push.on('messages', () => {
  const waiting = push.waiting() // [{ name, body }]
  // Save them, then:
  push.taken(waiting.map((m) => m.name))
})
push.onScreen(true) // the app shows what comes; else the addon does
push.removeSender(id)
```

What a sender pushes is a sealed message (a NIP-59 seal around a NIP-17 one), not the JSON above. It's opened with `secret`, by `bare-foreground-service-android`'s `Opened`, and dropped unless it was signed by the sender whose address it came to. It's kept in a file until the app says it's `taken`, so nothing is lost while the app is closed. Its notification is a conversation (`key` is its shortcut's id), and a tap opens `anypath://chat/<id>` through `bare-open-url-android`.

## License

Apache-2.0

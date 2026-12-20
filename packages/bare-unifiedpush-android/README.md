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

## License

Apache-2.0

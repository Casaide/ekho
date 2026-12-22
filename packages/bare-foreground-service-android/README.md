# bare-foreground-service-android

Keep a [Bare](https://github.com/holepunchto/bare) app running on Android while it's off screen, with a foreground service and its ongoing notification. Built like [bare-navigation-android](https://github.com/holepunchto/bare-navigation-android): a native addon with small Java classes, packed into the APK by `bare-build`.

Bare carries on while suspended as long as it has work: open sockets and Bluetooth connections keep its loop busy. What stops it on Android is the system freezing or killing the app once it's in the background. A foreground service prevents that.

Lives in the ekho repo for now; built from source by `scripts/build-addons.sh`.

## Installation

```
npm i ./packages/bare-foreground-service-android --install-links
```

Declare the service and its permissions in your manifest:

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />

<application ...>
  <service
    android:name="bare.foreground.service.android.KeepAliveService"
    android:exported="false"
    android:foregroundServiceType="connectedDevice|remoteMessaging" />
  <!-- Optional: the window edge to edge before Android 15 too, so the app
       hears about the keyboard. With windowSoftInputMode="adjustNothing". -->
  <provider
    android:name="bare.foreground.service.android.EdgeToEdge"
    android:authorities="your.app.id.edgetoedge"
    android:exported="false" />
  <receiver
    android:name="bare.foreground.service.android.RestartReceiver"
    android:exported="false">
    <intent-filter>
      <action android:name="android.intent.action.BOOT_COMPLETED" />
      <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
    </intent-filter>
  </receiver>
</application>
```

The service runs as a connected device when a Bluetooth permission is granted, else as messaging only.

## Usage

```js
const service = require('bare-foreground-service-android')

service.start({ title: 'ekho', body: 'connected to your radio' })
service.update({ title: 'ekho', body: 'on irc' })
service.stop()
```

## API

#### `service.start({ title, body, channel, awake, stopped })`

Start the service, showing an ongoing notification. `channel` names its notification channel in the app's settings. Throws if the app isn't on screen: Android lets only apps on screen start one.

- `awake`: hold a partial wake lock, so the CPU keeps running with the screen off. For connections a server pings, which a sleeping phone doesn't answer. Default `false`.
- `stopped`: what a notification says if the process dies while the service is wanted (swiped from recents, killed, updated, rebooted). Tapping it opens the app. The service is sticky, so the system restarts it to say so. Default `null`, nothing said.

#### `service.update({ title, body, channel, awake, stopped })`

Change the notification of the running service.

#### `service.stop()`

Stop the service and remove its notification. Nothing is said about stopping after this.

#### `service.background()`

Leave the app as the home button does, still running. Finishing a Bare activity ends its process, so use this instead of closing the app while the service runs.

#### `service.unrestricted()`

Whether battery optimisation leaves the app alone in the background.

#### `service.askUnrestricted()`

Show the system's dialog asking to let the app run unrestricted. Google Play allows this for apps that need a connection kept open and can't use push, such as messengers on their own servers.

## License

Apache-2.0

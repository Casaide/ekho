# bare-play-update-android

Google Play's own update prompt, for the [Bare](https://github.com/holepunchto/bare) runtime: whether Play has a newer version of the app, Play's prompt to get it, and putting it in place. The download goes on behind the app. It works only for a copy that Play installed; for any other it says there's no update. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`, which fetches [Google's library](https://developer.android.com/guide/playcore/in-app-updates) as it does. That library is under Google's own terms.

The app's manifest declares the activity that shows the prompt:

```xml
<activity android:name="bare.play.update.android.UpdateActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:configChanges="..." />
```

## Usage

```js
const update = require('bare-play-update-android')

// Which app installed this one: 'com.android.vending' is Play. Null if nothing says.
update.installer()

// Told now, after each `check`, and as a download goes on.
update.watch(({ state, code, percent }) => {
  // state: 'none', 'available', 'downloading' or 'ready'
})
update.check() // on coming back to the app

update.start() // Play's prompt, once it's 'available'
update.finish() // once it's 'ready': Play closes the app and opens the new one
```

## License

Apache-2.0

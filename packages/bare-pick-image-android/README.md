# bare-pick-image-android

Pick a picture with Android's photo picker (no permission needed), cut to the middle square, scaled and saved as a small JPEG, for the [Bare](https://github.com/holepunchto/bare) runtime. Re-encoding from pixels leaves the photo's metadata (where and when it was taken) behind. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

The app's manifest declares the activity that asks for the picture:

```xml
<activity android:name="bare.pick.image.android.PickActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
```

## Usage

```js
const pick = require('bare-pick-image-android')

const jpeg = await pick({ size: 160, max: 10 * 1024 }) // Uint8Array, or null if cancelled
```

## License

Apache-2.0

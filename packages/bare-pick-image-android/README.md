# bare-pick-image-android

Pick a picture with Android's photo picker (no permission needed), then cut the square the user chose from it, scaled and saved as a small JPEG, for the [Bare](https://github.com/holepunchto/bare) runtime. Re-encoding from pixels leaves the photo's metadata (where and when it was taken) behind. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

The app's manifest declares the activity that asks for the picture:

```xml
<activity android:name="bare.pick.image.android.PickActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
```

## Usage

```js
const pick = require('bare-pick-image-android')

// The whole picture, fitted within 640 by 640: Uint8Array, or null if cancelled;
// rejects with the code UNREADABLE if it couldn't be read
const picture = await pick({ size: 640, max: 300 * 1024 })

// The square chosen from it, 160 across: Uint8Array, or null if it won't fit
const jpeg = pick.crop(picture, { x: 40, y: 0, side: 480 }, { size: 160, max: 10 * 1024 })
```

## License

Apache-2.0

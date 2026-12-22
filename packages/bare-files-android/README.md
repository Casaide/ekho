# bare-files-android

Pick any file with Android's file picker, save files to Downloads and open them, for the [Bare](https://github.com/holepunchto/bare) runtime. No permission is needed. Files are handed over as open file descriptors, so one of any size is read and written a piece at a time with `bare-fs`. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

The app's manifest declares the activity that asks for the file:

```xml
<activity android:name="bare.files.android.OpenActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
```

## Usage

```js
const files = require('bare-files-android')

// Open for reading, or null if cancelled. Close `fd` when done.
const { fd, name, size } = await files.pick()

// Hidden from everyone else until it's committed.
const uri = files.create('trip.jpg')
const out = files.write(uri)
// ... write to `out` with bare-fs, sync and close it ...
files.commit(uri)
files.open(uri)
```

## License

Apache-2.0

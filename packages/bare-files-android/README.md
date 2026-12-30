# bare-files-android

Pick any file with Android's file picker, or photos with its photo picker, take a photo with its camera app, save files to Downloads and open them, and take what other apps share, for the [Bare](https://github.com/holepunchto/bare) runtime. No permission is needed. Files are handed over as open file descriptors, so one of any size is read and written a piece at a time with `bare-fs`. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

The app's manifest declares the activities that ask for them:

```xml
<activity android:name="bare.files.android.OpenActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
<activity android:name="bare.files.android.PhotosActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
```

To be in the share menu of other apps, it declares this too. It opens what was shared, then the app:

```xml
<activity android:name="bare.files.android.ShareActivity" android:exported="true" android:taskAffinity="" android:excludeFromRecents="true" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:configChanges="...">
  <intent-filter>
    <action android:name="android.intent.action.SEND" />
    <action android:name="android.intent.action.SEND_MULTIPLE" />
    <category android:name="android.intent.category.DEFAULT" />
    <data android:mimeType="*/*" />
  </intent-filter>
</activity>
```

To offer chats there by name (`files.offer`), its launcher activity names a list of share targets, `<meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />`, with the categories `bare.files.android.WORDS` for words and `bare.files.android.FILES` for anything (ekho's is `android/res/xml/shortcuts.xml`). Each opens its chat, from the menu under the app's icon, through `bare-open-url-android`.

To take a photo, it declares the activity that opens the camera app, and where that puts the photo: a folder of the app's own, lent to it for that one photo and emptied once the photo is handed over. Only the picture is: not where or when it was taken, nor anything else the camera added. The app must not declare `android.permission.CAMERA`, or it would need the user's yes to it too.

```xml
<activity android:name="bare.files.android.TakeActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:configChanges="..." />
<provider android:name="bare.files.android.Taken" android:authorities="${identifier}.taken" android:exported="false" android:grantUriPermissions="true" />
```

To have the user pick a folder to write to, it declares this one. Only folders in Android's own storage are taken: others may be online, where writing would wait.

```xml
<activity android:name="bare.files.android.FolderActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:configChanges="..." />
```

## Usage

```js
const files = require('bare-files-android')

// Open for reading, or null if cancelled. Close `fd` when done.
const { fd, name, size } = await files.pick()

// Photos they have, as many as they like, in one go: none if cancelled. The
// app sees only those, and needs no permission. `left`: how many wouldn't open.
const { files: photos, left } = await files.photos()

// A photo taken now, the same way. Rejects with NO_CAMERA or NO_PHOTO. If
// Android ended the app behind the camera, the photo comes through `shared`.
const photo = await files.take()

// Hidden from everyone else until it's committed.
const uri = files.create('trip.jpg')
const out = files.write(uri)
// ... write to `out` with bare-fs, sync and close it ...
files.commit(uri)
files.open(uri)

// A folder to write to from now on, also after a restart, or null if
// cancelled. Rejects with NOT_HERE for one that isn't on this phone.
const { uri: folder } = await files.folder()
const file = files.createIn(folder, 'backup.bin')
const fd2 = files.write(file) // and files.read(file)
files.remove(file)
files.release(folder)

// What another app shared, once, or null: ask on starting, and when told
// something was (`files.onshared(fn)`).
// Its files are open for reading; close each `fd` when done. `left` is how
// many couldn't be opened.
const shared = files.shared() // { text, files: [{ fd, name, size }], left, to }

// Chats offered by name in the share menu, in place of those before. Android
// shows a few of every app's, by who was shared to before, their order and,
// on some phones, how lately each was used: say so with `used` each time one is
// written in. One picked there is `to` in what was shared.
files.offer([
  {
    id: 'ana',
    name: 'Ana',
    picture: null,
    person: true,
    files: true,
    link: 'app://chat/ana',
    used: true
  }
])
```

## License

Apache-2.0

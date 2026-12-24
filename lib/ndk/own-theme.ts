import NDKActivity from 'bare-ndk/activity'

// The app's own theme (`Ekho` in android/res/values/themes.xml) stays on.
// bare-native sets Android's light or dark one as it loads, by the phone's
// setting: a bar across the top, a white window until ekho draws, and dark
// icons on ekho's dark status bar. It has no option to leave the theme alone.
const activity = NDKActivity as any
activity.setTheme = () => activity

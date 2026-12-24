import AppKitApplication from 'bare-app-kit/application'
import defaultMenu from 'bare-app-kit/default-menu'

// Gives the app a menu: Quit, and Edit with cut, copy, paste and select all
// (and undo, in one-line fields). macOS sends a key held with Command to the
// menu first, so without one those do nothing. bare-native 0.4 makes its own.
export default function appMenu(name: string): void {
  AppKitApplication.mainMenu = defaultMenu(name)
}

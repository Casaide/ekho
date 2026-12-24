import AppKitApplication from 'bare-app-kit/application'
import defaultMenu from 'bare-app-kit/default-menu'

// Gives the app a menu: Quit, and Edit with undo, cut, copy, paste and select
// all. macOS sends a key held with Command to the menu first, so without one
// those do nothing in any field. bare-native 0.4 makes its own.
export default function appMenu(name: string): void {
  const { sharedApplication } = AppKitApplication as any
  sharedApplication.mainMenu = defaultMenu(name)
}

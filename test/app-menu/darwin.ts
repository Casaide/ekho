import AppKitApplication from 'bare-app-kit/application'

// What a key held with Command does: the menu's item for it, run on whatever
// is focused, as macOS does. False with none for it.
export default function command(key: string): boolean {
  const { mainMenu } = AppKitApplication
  for (const item of mainMenu?.items ?? []) {
    const submenu = item.submenu!
    const at = submenu.items.findIndex((command: any) => command.keyEquivalent === key)
    if (at === -1) continue
    submenu.update()
    submenu.performActionForItemAtIndex(at)
    return true
  }
  return false
}

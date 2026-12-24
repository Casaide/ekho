import AppKitApplication from 'bare-app-kit/application'

// What a key held with Command does: the menu's item for it, run on whatever
// is focused, as macOS does. False with none for it.
export default function command(key: string): boolean {
  const { mainMenu } = (AppKitApplication as any).sharedApplication
  for (const { submenu } of mainMenu?.items ?? []) {
    const at = submenu.items.findIndex((item: any) => item.keyEquivalent === key)
    if (at === -1) continue
    submenu.update()
    submenu.performActionForItemAtIndex(at)
    return true
  }
  return false
}

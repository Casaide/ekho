import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { switchRow } from './radio.ts'

// Whether what you type in a chat goes out in Bulgarian, as the switch by its
// message box says, here for any chat. The chat keeps it.
export function bulgarianSwitch(ui: Ui, contact: Contact): any {
  const on = ui.sendsBulgarian(contact)
  return switchRow(
    'write in Bulgarian',
    'type in English, see it in Bulgarian, and send that',
    on,
    () => ui.sendBulgarian(contact, !on)
  )
}

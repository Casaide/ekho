import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { switchRow } from './radio.ts'

// Whether a chat offers what you type in Bulgarian, to turn on in any chat
// or off where it's in the way. The chat keeps it.
export function bulgarianSwitch(ui: Ui, contact: Contact): any {
  const on = ui.offersBulgarian(contact)
  return switchRow(
    'write in Bulgarian',
    'type in English and send it in Bulgarian, if you like',
    on,
    () => ui.offerBulgarian(contact, !on)
  )
}

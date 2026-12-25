// For a read nothing waits for, that ran as its core closed (Hypercore fails it
// then): there's nothing left to do. Any other failure is thrown on.
export function unlessClosed(err: unknown): void {
  const { code } = err as { code?: string }
  if (code !== 'REQUEST_CANCELLED' && code !== 'SESSION_CLOSED') throw err
}

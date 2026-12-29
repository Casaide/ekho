// For a read nothing waits for, that ran as its core closed (Hypercore fails it
// then): there's nothing left to do. Any other failure is thrown on.
export function unlessClosed(err: unknown): void {
  if (!wasClosed(err)) throw err
}

export function wasClosed(err: unknown): boolean {
  const { code } = err as { code?: string }
  return code === 'REQUEST_CANCELLED' || code === 'SESSION_CLOSED'
}

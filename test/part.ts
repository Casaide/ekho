import tap from 'bare-tap'

// The screens' tests, a share at a time: each leaves GTK more to restyle, so
// the last of them all in one run take longer than a test may on a slow
// machine. CI runs the shares side by side (test/screens-1.ts and -2.ts);
// alone, test/ui.ts is all of them.
export const part = { of: 1, take: 0 }

let count = 0

export function test(name: string, fn: (t: any) => void | Promise<void>): void {
  if (count++ % part.of === part.take) tap.test(name, fn)
}

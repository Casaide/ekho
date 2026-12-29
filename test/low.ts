// What's shown, with no capitals: that something is not on screen holds however
// it would be written.
export function low(shown: string): string
export function low(shown: string[]): string[]
export function low(shown: any): any {
  return typeof shown === 'string' ? shown.toLowerCase() : shown.map((s: string) => s.toLowerCase())
}

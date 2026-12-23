declare function pick(opts?: { size?: number; max?: number }): Promise<Uint8Array | null>

declare namespace pick {
  function crop(
    picture: Uint8Array,
    square: { x: number; y: number; side: number },
    opts?: { size?: number; max?: number }
  ): Uint8Array | null

  function shrink(from: string, to: string, opts?: { size?: number; max?: number }): Promise<void>
}

export = pick

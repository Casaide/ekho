declare function safetyCatch(err: unknown): void

declare namespace safetyCatch {
  const logs: boolean | undefined
}

export = safetyCatch

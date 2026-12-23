// A radio that's connected with nobody in range: it works, but there's nobody
// to send to. Not `off`, which reads as the radio being off.
export const NOBODY = 'no radios nearby'

// The radio being found, or sending its list: on its way, not off.
export const LOADING = 'loading'

// What a path is doing: `in use` for the route, `ready` if it could send,
// `off` when it's off or not connected.
export type Role = 'in use' | 'ready' | 'off' | typeof LOADING | typeof NOBODY

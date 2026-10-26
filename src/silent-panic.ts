// Under threat, the phone that sends a panic must not give it away: by default it neither sounds,
// vibrates nor turns red. Neighbors still get the full alarm. The choice belongs to this device.
const key = 'mibarrio-silent-panic';
export function silentPanic() { try { return localStorage.getItem(key) !== 'no'; } catch { return true; } }
export function setSilentPanic(on: boolean) { try { localStorage.setItem(key, on ? 'yes' : 'no'); } catch { /* the default stays on */ } }

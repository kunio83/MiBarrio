// One way to show times everywhere: relative while recent, then day + 24-hour clock.
// "Hace 5 min", "Hoy 14:32", "Ayer 09:05", "26/10 14:32"; the year only when it is not this one.
const clock = (d: Date) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
function day(d: Date, now: number) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === -1) return 'Ayer';
  if (diff === 1) return 'Mañana';
  return d.getFullYear() === today.getFullYear() ? `${d.getDate()}/${d.getMonth() + 1}` : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
export function when(iso: string, now = Date.now()) {
  const d = new Date(iso), seconds = Math.round((now - d.getTime()) / 1000);
  if (seconds >= 0 && seconds < 60) return 'Recién';
  if (seconds >= 0 && seconds < 3600) return `Hace ${Math.floor(seconds / 60)} min`;
  return at(iso, now);
}
// Absolute day and hour, for plans such as a visit's window.
export function at(iso: string, now = Date.now()) { const d = new Date(iso); return `${day(d, now)} ${clock(d)}`; }

import type { VisitState } from './types';
export const visitStateLabels: Record<VisitState, string> = { authorized: 'Autorizada', scheduled: 'Programada', expired: 'Vencida', cancelled: 'Cancelada', inside: 'Dentro del barrio', exited: 'Salida registrada', unavailable: 'Autorización revocada' };
export function visitState(status: string, starts: string, ends: string, active: boolean, clock = Date.now()): VisitState {
  if (status === 'entered') return 'inside';
  if (status === 'exited') return 'exited';
  if (status === 'cancelled') return 'cancelled';
  if (!active) return 'unavailable';
  if (Date.parse(ends) <= clock) return 'expired';
  return Date.parse(starts) > clock ? 'scheduled' : 'authorized';
}
export function visitLink(token: string, origin: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Pase inválido.');
  return `${new URL(origin).origin}/app#pase=${token}`;
}
export function visitToken(code: string, origin?: string): string | null {
  const value = code.trim().replace(/^mibarrio:visit:/, '');
  if (/^[A-Za-z0-9_-]{43}$/.test(value)) return value;
  if (!origin) return null;
  try {
    const url = new URL(code.trim());
    if (url.origin !== new URL(origin).origin || url.username || url.password || url.pathname !== '/app' || url.search) return null;
    const params = new URLSearchParams(url.hash.slice(1));
    const token = params.get('pase');
    return [...params.keys()].length === 1 && token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  } catch { return null; }
}

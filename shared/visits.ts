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
export function visitToken(code: string): string | null {
  const value = code.trim().replace(/^mibarrio:visit:/, '');
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

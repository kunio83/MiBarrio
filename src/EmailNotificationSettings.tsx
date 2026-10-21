import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { api } from './api';
type Status = { available: boolean; email: string; enabled: boolean; last: { status: string; created_at: string } | null };
export function EmailNotificationSettings() {
  const [status, setStatus] = useState<Status | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const load = async () => setStatus(await api<Status>('/notifications/email'));
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, []);
  async function toggle() { if (!status) return; setBusy(true); setMessage(''); try { await api('/notifications/email', status.enabled ? 'DELETE' : 'POST'); await load(); setMessage(status.enabled ? 'Avisos por correo desactivados.' : 'Avisos por correo activados.'); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } }
  return <div className="surface notification-card tone-green"><div className="card-heading"><span className="tile-icon"><Mail size={26} /></span><h2>Avisos por correo</h2>{status && <span className={`status-chip ${status.enabled ? 'on' : 'off'}`}>{status.enabled ? 'Activados' : 'Apagados'}</span>}</div><p>{status?.available ? <>Te llegan a <strong>{status.email}</strong>. Mirá también en spam.</> : 'El barrio todavía no habilitó el correo.'}</p>{status && <button className="button subtle full" disabled={busy} onClick={() => void toggle()}>{status.enabled ? 'Desactivar avisos por correo' : 'Activar avisos por correo'}</button>}{status?.last && <small>Último envío: {({ accepted: 'enviado', pending: 'pendiente', skipped: 'omitido o vencido', quota_exceeded: 'límite gratuito alcanzado', failed: 'no se pudo enviar' } as Record<string,string>)[status.last.status] ?? status.last.status}.</small>}{message && <p className="notice compact" role="status">{message}</p>}</div>;
}

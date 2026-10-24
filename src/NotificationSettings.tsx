import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Smartphone, Trash2 } from 'lucide-react';
import { api } from './api';
import { AlarmSoundSettings } from './AlarmSoundSettings';
import { EmailNotificationSettings } from './EmailNotificationSettings';
import { deviceId, disablePush, enablePush, nativePush, nativePushConfigured, optedIn, type PushConfig } from './notifications';

type Devices = { devices: { id: string; kind: string; label: string; updated_at: string; usable: boolean; sessionExpiresAt: string | null }[]; test: { status: string; created_at: string; errors?: string[] } | null };
export function NotificationSettings({ userId }: { userId: string }) {
  const [config, setConfig] = useState<PushConfig | null>(null), [data, setData] = useState<Devices | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const load = useCallback(async () => { try { setConfig(await api<PushConfig>('/notifications/config')); setData(await api<Devices>('/notifications/devices')); } catch (e) { setMessage((e as Error).message); } }, []);
  useEffect(() => { void load(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000); return () => clearInterval(timer); }, [load]);
  const enabled = data?.devices.some(d => d.id === deviceId() && d.usable);
  const available = config && (nativePush() ? config.android && nativePushConfigured() : config.web);
  async function work(fn: () => Promise<void>, text: string) { setBusy(true); setMessage(''); try { await fn(); setMessage(text); await load(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } }
  const testLabel = data?.test ? ({ pending: 'pendiente', accepted: 'enviada; fijate si te llegó', no_devices: 'sin teléfono activado', expired: 'vencida', failed: 'no se pudo enviar' } as Record<string, string>)[data.test.status] ?? data.test.status : '';
  return <section className="notification-settings"><h1 className="screen-title">Notificaciones</h1>
    <div className="surface notification-card tone-blue"><div className="card-heading"><span className="tile-icon"><Bell size={26} /></span><h2>Avisos en este teléfono</h2><span className={`status-chip ${enabled ? 'on' : 'off'}`}>{enabled ? 'Activados' : 'Apagados'}</span></div>
      <p>{enabled ? 'Te llegan aunque la app esté cerrada.' : 'Activalos para enterarte aunque la app esté cerrada.'}</p>
      {!available && <p className="notice compact">El servidor todavía no tiene configurado este canal.</p>}
      <button className={`button full ${enabled ? 'subtle' : 'primary'}`} disabled={busy || (!available && !enabled)} onClick={() => void work(() => enabled ? disablePush(userId) : enablePush(config!, userId), enabled ? 'Notificaciones desactivadas en este teléfono.' : 'Listo. Ahora enviate una prueba.')}><Smartphone size={20} />{busy ? 'Un momento…' : enabled ? 'Desactivar este dispositivo' : 'Activar notificaciones'}</button>
      {enabled && <button className="button primary full" disabled={busy} onClick={() => void work(async () => { await api('/notifications/test', 'POST', { deviceId: deviceId() }); }, 'Bloqueá el teléfono ahora. En 10 segundos tiene que sonar y aparecer el aviso de MiBarrio.')}><Check size={20} />Enviar prueba</button>}
      {enabled && <small>Tocá Enviar prueba y bloqueá el teléfono: a los 10 segundos tiene que sonar.</small>}
      {data?.test && <small>Última prueba: {testLabel}.</small>}
      {message && <p className="notice compact" role="status">{message}</p>}
    </div>
    <AlarmSoundSettings /><EmailNotificationSettings />
    {data?.devices.length ? <div className="surface notification-card"><h2>Mis dispositivos</h2>{data.devices.map(d => <div className="notification-device" key={d.id}><span>{d.label}{d.id === deviceId() ? ' · Este teléfono' : ''}</span><button className="icon-button" disabled={busy} aria-label={`Desactivar ${d.label}`} onClick={() => void work(async () => { if (d.id === deviceId()) await disablePush(userId); else await api(`/notifications/devices/${d.id}`, 'DELETE'); }, 'Dispositivo desactivado.')}><Trash2 size={20} /></button></div>)}</div> : null}
    <details className="help-details"><summary>¿No te llegan los avisos?</summary>
      <ul><li>Revisá que el teléfono tenga internet y permisos de notificaciones.</li><li>"No molestar" y el ahorro de batería pueden frenarlos.</li><li>Si cerrás sesión, los avisos dejan de llegar a ese teléfono. Volvé a ingresar para recibirlos.</li><li>En iPhone: Safari → Compartir → Agregar a inicio. Abrí MiBarrio desde ese ícono. Requiere iOS 16.4 o más.</li>{!optedIn(userId) && !enabled && <li>Activarlos es voluntario y solo afecta a este teléfono.</li>}</ul>
    </details>
  </section>;
}

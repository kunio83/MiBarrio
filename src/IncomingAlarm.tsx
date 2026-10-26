import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Siren, Volume2, VolumeX } from 'lucide-react';
import type { Incident } from '../shared/types';
import { playAlarmTone, stopAlarmSound, unlockAlarmSound } from './alarm-sound';
import { silentPanic } from './silent-panic';

const previewIncident: Incident = { id: 'local-alarm-preview', kind: 'panic', audience: 'private', status: 'open', creator: { id: 'local-preview', name: 'Solo este dispositivo', house: '', role: 'porter', active: true }, createdAt: '', updatedAt: '', note: '', claimedBy: null, recipients: [], acknowledgedBy: [], position: null, positionReceivedAt: null, tracking: null, events: [] };

export function IncomingAlarm({ incidents, userId, busy, onOpen, onAck }: { incidents: Incident[]; userId: string; busy: boolean; onOpen: (id: string) => void; onAck: (id: string) => void }) {
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const test = () => { setPreview(true); clearTimeout(timer); timer = setTimeout(() => setPreview(false), 10000); };
    window.addEventListener('mibarrio-alarm-demo', test);
    return () => { window.removeEventListener('mibarrio-alarm-demo', test); clearTimeout(timer); };
  }, []);
  const received = incidents.filter(i => ['open', 'claimed'].includes(i.status) && (i.creator.id === userId ? i.kind === 'panic' : !i.acknowledgedBy.includes(userId))).sort((a, b) => Number(b.kind === 'panic') - Number(a.kind === 'panic') || a.createdAt.localeCompare(b.createdAt));
  const pending = received.length ? received : preview ? [previewIncident] : [];
  const incident = pending[0];
  const [muted, setMuted] = useState(false), [soundReady, setSoundReady] = useState(false), [error, setError] = useState('');
  const banner = useRef<HTMLElement>(null);
  const panic = incident?.kind === 'panic';
  const own = incident?.creator.id === userId;
  // Your own panic with silent mode on: a plain bar, no siren, vibration or red screen.
  const quiet = own && panic && silentPanic();
  useEffect(() => {
    if (!incident || !banner.current) return;
    const update = () => document.body.style.setProperty('--incoming-alarm-height', `${banner.current?.getBoundingClientRect().height ?? 156}px`);
    update(); const observer = new ResizeObserver(update); observer.observe(banner.current);
    return () => { observer.disconnect(); document.body.style.removeProperty('--incoming-alarm-height'); };
  }, [incident?.id]);
  useEffect(() => {
    if (!incident) return;
    setMuted(false); setError(''); setSoundReady(false);
    if (quiet) { document.body.classList.add('own-panic-silent'); return () => document.body.classList.remove('own-panic-silent'); }
    document.body.classList.add(panic ? 'panic-screen-active' : 'alert-screen-active');
    const previous = document.title;
    document.title = panic ? '¡PÁNICO EN EL BARRIO! · MiBarrio' : 'Alerta recibida · MiBarrio';
    return () => { document.body.classList.remove('panic-screen-active', 'alert-screen-active'); document.title = previous; stopAlarmSound(); navigator.vibrate?.(0); };
  }, [incident?.id, panic, quiet]);
  useEffect(() => {
    if (!incident || muted || quiet) { stopAlarmSound(); navigator.vibrate?.(0); return; }
    const signal = () => {
      setSoundReady(playAlarmTone(panic));
      if (document.visibilityState === 'visible') navigator.vibrate?.(panic ? [350, 150, 350] : [200]);
    };
    window.addEventListener('mibarrio-audio-state', signal);
    signal(); const timer = setInterval(signal, 3000);
    return () => { window.removeEventListener('mibarrio-audio-state', signal); clearInterval(timer); stopAlarmSound(); navigator.vibrate?.(0); };
  }, [incident?.id, muted, userId, panic, quiet]);
  if (!incident) return null;
  if (quiet) return <aside ref={banner} className="incoming-alarm discreet" role="status" aria-label="Aviso enviado">
    <div className="incoming-alarm-heading"><Check size={22} /><div><strong>Aviso enviado</strong><span>Llegó a {incident.recipients.length} {incident.recipients.length === 1 ? 'vecino' : 'vecinos'}</span></div></div>
    <div className="incoming-alarm-actions"><button onClick={() => onOpen(incident.id)}>Ver aviso</button></div>
  </aside>;
  async function sound() {
    try { await unlockAlarmSound(); setMuted(false); setSoundReady(playAlarmTone(panic)); setError(''); }
    catch (e) { setError((e as Error).message); }
  }
  return <aside ref={banner} className={`incoming-alarm ${panic ? 'panic' : 'alert'}`} role="alert" aria-label={panic ? 'Pánico activo' : 'Alerta recibida'}>
    <div className="incoming-alarm-heading">{panic ? <Siren size={28} /> : <Bell size={28} />}<div><strong>{incident.id === previewIncident.id ? 'PRUEBA DE ALARMA' : own ? 'PÁNICO ACTIVADO' : panic ? 'PÁNICO EN EL BARRIO' : incident.audience === 'house' ? 'AVISO DE TU CASA' : 'ALERTA RECIBIDA'}</strong><span>{own ? `Tu aviso · ${incident.recipients.length} destinatarios` : incident.creator.name}{!own && incident.id !== previewIncident.id && <> · {incident.creator.role === 'porter' ? 'Portería' : incident.creator.role === 'manager' ? 'Administración del barrio' : `Casa ${incident.creator.house}`}</>}{pending.length > 1 ? ` · ${pending.length} avisos pendientes` : ''}</span></div></div>
    <div className="incoming-alarm-actions">{incident.id === previewIncident.id ? <button onClick={() => setPreview(false)}>Terminar prueba</button> : <><button onClick={() => onOpen(incident.id)}>Ver aviso</button>{!own && <button disabled={busy} onClick={() => onAck(incident.id)}>Confirmar lectura</button>}</>}<button data-alarm-audio-control onClick={() => { if (!muted && soundReady) { setMuted(true); stopAlarmSound(); navigator.vibrate?.(0); } else void sound(); }}>{!muted && soundReady ? <><VolumeX size={16} />Silenciar</> : <><Volume2 size={16} />Activar sonido</>}</button></div>
    {error ? <small>{error}</small> : !muted && !soundReady && <small>Tocá Activar sonido: el navegador está bloqueando la sirena.</small>}
  </aside>;
}

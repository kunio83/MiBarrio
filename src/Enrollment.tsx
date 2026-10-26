import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Share2, Smartphone } from 'lucide-react';
import { androidDownloadUrl } from './android-release';
import { siteUrl } from './site-links';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import type { House, Member } from '../shared/types';
import { api } from './api';

export function Enrollment({ token, onDone }: { token: string; onDone: () => void }) {
  const [info, setInfo] = useState<{ name: string; autoApprove?: boolean; houses: Pick<House, 'code' | 'label'>[] } | null>(null);
  const [name, setName] = useState(''), [house, setHouse] = useState(''), [email, setEmail] = useState(''), [confirmation, setConfirmation] = useState(''), [pin, setPin] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [submitted, setSubmitted] = useState(false), [requestKey] = useState(() => crypto.randomUUID());
  const [showPin, setShowPin] = useState(false), [approved, setApproved] = useState(false);
  useEffect(() => { void api<typeof info>('/enrollment/' + encodeURIComponent(token)).then(setInfo).catch(e => setError(e.message)); }, [token]);
  async function submit(e: FormEvent) {
    e.preventDefault(); if (email.trim().toLowerCase() !== confirmation.trim().toLowerCase()) { setError('Los correos no coinciden.'); return; }
    setBusy(true); setError('');
    try { const result = await api<{ status?: string }>('/enrollment', 'POST', { token, name, house, email, emailConfirmation: confirmation, pin, requestKey }); setSubmitted(true); if (result.status === 'approved') { setApproved(true); if (Capacitor.isNativePlatform()) await check(); } }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function check() {
    setBusy(true); setError('');
    try { const result = await api<{ pending?: boolean; status?: string }>('/login', 'POST', { email, pin }); if (result.pending) setError(result.status === 'rejected' ? 'La solicitud no fue aprobada. Consultá a administración.' : 'Todavía falta la aprobación de administración.'); else onDone(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="login-page enrollment-page"><div className="login-panel"><div className="login-box"><span className="eyebrow">MIBARRIO</span><h1>{submitted ? (approved ? 'Tu cuenta está lista' : 'Tu cuenta está creada') : info && info.name !== 'MiBarrio' ? `Sumate a ${info.name}` : 'Sumate al barrio'}</h1>
    {submitted ? <><p className="notice"><Check size={22} />{approved ? 'Ya podés entrar a MiBarrio con tu correo y tu PIN.' : 'Administración debe aprobar tu casa antes de habilitar el acceso.'}</p>{/* From the browser, the install card comes first; inside the APK the neighbor goes straight in. */}{!Capacitor.isNativePlatform() && <div className="info-card tone-blue"><span className="tile-icon"><Smartphone size={24} /></span><div><strong>{approved ? 'Primero, instalá la app' : 'Mientras tanto, instalá la app'}</strong><span>En iPhone: abrí esta web en Safari, tocá Compartir y elegí Agregar a inicio.</span><a className="button primary" href={androidDownloadUrl}>Descargar para Android</a><a className="text-button" href={siteUrl('/tutoriales/instalar')}>Ver cómo instalarla</a></div></div>}<button className="button primary full" disabled={busy} onClick={() => void check()}>{busy ? 'Entrando…' : approved ? 'Entrar a MiBarrio' : 'Comprobar aprobación'}</button></> : !info ? <p role="status">{error || 'Comprobando enlace…'}</p> : <><p className="muted">Creá tu cuenta en 2 minutos para recibir las alertas y novedades del barrio.</p><form onSubmit={submit}>
      <label>Tu casa<select required value={house} onChange={e => setHouse(e.target.value)}><option value="">Elegí tu casa</option>{info.houses.map(h => <option key={h.code} value={h.code}>{h.label === 'Casa '+h.code ? h.label : 'Casa '+h.code+' · '+h.label}</option>)}</select></label>
      <label>Nombre y apellido<input required autoComplete="name" minLength={2} maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Correo electrónico<input required type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Reingresá tu correo<input required type="email" autoComplete="off" name="emailConfirmation" autoCapitalize="none" spellCheck={false} maxLength={254} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
      <label>Elegí un PIN de 4 números<input required type={showPin ? 'text' : 'password'} autoComplete="new-password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0,4))} /></label>
      <button type="button" className="text-button pin-visibility" aria-pressed={showPin} onClick={() => setShowPin(!showPin)}>{showPin ? 'Ocultar PIN' : 'Mostrar PIN'}</button>
      <p className="muted">Cada persona de la casa puede tener su propia cuenta.{info.autoApprove ? ' Entrás apenas la creás.' : ' Administración aprueba cada alta.'}</p><button className="button primary full" disabled={busy}>{busy ? 'Creando…' : 'Crear mi cuenta'}<ArrowRight size={18} /></button>
    </form></>}
    {error && info && <p className="error-text" role="alert">{error}</p>}<button className="text-button" onClick={onDone}>Ya tengo cuenta · Ingresar</button>
  </div></div></div>;
}

type Link = { enabled: boolean; autoApprove: boolean; url: string | null; expiresAt: string | null };
type Request = { id: string; name: string; house: string; email: string; created_at: string };
export function EnrollmentAdmin({ houses, onUpdated }: { houses: House[]; onUpdated: () => Promise<unknown> }) {
  const [link, setLink] = useState<Link | null>(null), [requests, setRequests] = useState<Request[]>([]), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  async function load() { const [l,r] = await Promise.all([api<Link>('/admin/enrollment'), api<Request[]>('/admin/registrations')]); setLink(l); setRequests(r); }
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, []);
  async function work(fn: () => Promise<unknown>) { setBusy(true); setMessage(''); try { await fn(); await load(); await onUpdated(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } }
  async function share() {
    if (!link?.url) return;
    const text = 'Registrate en MiBarrio: elegí tu casa y creá tu cuenta. Administración aprobará el acceso.';
    try { if (Capacitor.isNativePlatform()) await Share.share({ title: 'MiBarrio', text, url: link.url }); else if (navigator.share) await navigator.share({ title: 'MiBarrio', text, url: link.url }); else { await navigator.clipboard.writeText(link.url); setMessage('Enlace copiado. Pegalo en el WhatsApp del barrio.'); } } catch (e) { if ((e as Error).name !== 'AbortError') setMessage('Podés copiar el enlace del campo de abajo.'); }
  }
  return <section className="surface enrollment-admin"><h2>Inscripción del barrio</h2><p className="muted">Varias cuentas por casa. Si alguien no corresponde, borralo o dalo de baja en Cuentas, más abajo.</p>
    <div className="detail-actions"><button className="button primary" disabled={busy || !link} onClick={() => void work(() => api('/admin/enrollment','PUT',{ enabled: !link?.enabled }))}>{link?.enabled ? 'Cerrar inscripción' : 'Abrir inscripción'}</button>{link?.url && <button className="button subtle" disabled={busy} onClick={() => { if (confirm('¿Renovar el enlace? El anterior dejará de servir. Las solicitudes pendientes se conservan.')) void work(() => api('/admin/enrollment','PUT',{ enabled: true, renew: true })); }}>Renovar enlace</button>}</div>
    {link?.enabled && <><label className="check-option toggle-tile tone-green"><span><strong>Aprobar automáticamente</strong><small>{link.autoApprove ? 'Cada vecino entra apenas se inscribe.' : 'Cada alta espera tu aprobación.'}</small></span><input type="checkbox" checked={link.autoApprove} disabled={busy} onChange={e => void work(() => api('/admin/enrollment', 'PUT', { enabled: true, autoApprove: e.target.checked }))} /></label><label>Enlace para WhatsApp<input readOnly value={link.url ?? ''} onFocus={e => e.target.select()} /></label><button className="button subtle" onClick={() => void share()}><Share2 size={20} />Compartir enlace</button><p className="muted">Vence el {new Date(link.expiresAt!).toLocaleDateString('es-AR')}.</p></>}
    <h3>Solicitudes pendientes · {requests.length}</h3><button className="text-button" disabled={busy} onClick={() => void work(async () => {})}>Actualizar solicitudes</button>
    {requests.map(r => <RegistrationRow key={r.id} request={r} houses={houses} busy={busy} decide={(decision, house) => void work(() => api('/admin/registrations/'+r.id,'PATCH',{ decision, house }))} />)}
    {!requests.length && <p className="muted">No hay altas pendientes.</p>}{message && <p role="status">{message}</p>}
  </section>;
}
function RegistrationRow({ request: r, houses, busy, decide }: { request: Request; houses: House[]; busy: boolean; decide: (decision: 'approve' | 'reject', house: string) => void }) {
  const [house, setHouse] = useState(r.house);
  return <div className="registration-row"><strong>{r.name}</strong><span>{r.email}</span><label>Casa de {r.name}<select value={house} onChange={e => setHouse(e.target.value)}>{houses.map(h => <option key={h.code} value={h.code}>Casa {h.code}</option>)}</select></label><div className="detail-actions"><button className="button primary" disabled={busy} onClick={() => decide('approve',house)}>Aprobar</button><button className="button subtle danger-text" disabled={busy} onClick={() => { if (confirm('¿Rechazar la solicitud de '+r.name+'?')) decide('reject',house); }}>Rechazar</button></div></div>;
}
// Administration sets a new 4-digit PIN for someone who forgot it and tells them in person or by phone.
export function MemberPin({ member, disabled }: { member: Member; disabled: boolean }) {
  const [open, setOpen] = useState(false), [pin, setPin] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await api('/admin/members/' + member.id + '/pin', 'POST', { pin }); setMessage(`PIN nuevo guardado. Avisale a ${member.name}: ${pin}.`); setPin(''); setOpen(false); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="member-pin">{open ? <form onSubmit={save}><label>PIN nuevo para {member.name}<input type="text" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} required autoComplete="off" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label><div className="detail-actions"><button className="button primary" disabled={busy || disabled || pin.length !== 4}>{busy ? 'Guardando…' : 'Guardar PIN'}</button><button type="button" className="button subtle" disabled={busy} onClick={() => { setOpen(false); setPin(''); }}>Cancelar</button></div></form> : <button className="text-button" disabled={disabled} onClick={() => { setOpen(true); setMessage(''); }}>Restablecer PIN</button>}{message && <p className="notice compact" role="status">{message}</p>}{error && <p className="error-text" role="alert">{error}</p>}</div>;
}
export function MemberHouse({ member, houses, disabled, onSaved }: { member: Member; houses: House[]; disabled: boolean; onSaved: () => Promise<unknown> }) {
  const [house, setHouse] = useState(member.house), [busy, setBusy] = useState(false), [error,setError] = useState('');
  return <div className="member-house"><label>Casa de {member.name}<select value={house} disabled={disabled || busy} onChange={e => setHouse(e.target.value)}>{!houses.some(h => h.code === house) && <option value={house}>{house}</option>}{houses.map(h => <option key={h.code} value={h.code}>Casa {h.code}</option>)}</select></label>{house !== member.house && <button className="button subtle" disabled={busy || disabled} onClick={() => { if (!confirm('¿Cambiar la casa de '+member.name+'? Cambiará los destinatarios de sus próximos avisos Mi casa.')) return; setBusy(true); setError(''); void api('/admin/members/'+member.id,'PATCH',{house}).then(onSaved).catch(e=>setError(e.message)).finally(()=>setBusy(false)); }}>Guardar casa</button>}{error && <p role="alert">{error}</p>}</div>;
}

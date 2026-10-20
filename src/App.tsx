import { Enrollment, EnrollmentAdmin, MemberHouse } from './Enrollment';
import './enrollment.css';
import { NeighborhoodNews } from './NeighborhoodNews';
import { EmergencyCall } from './EmergencyCall';
import { AndroidUpdates } from './AndroidUpdates';
import { otaAppReady } from './ota';
import { IncidentAudio } from './IncidentAudio';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowRight, Bell, Check, CheckCheck, ChevronRight, Clock3, DoorOpen, House, LogOut, MapPin, Plus, Radio, ShieldCheck, Siren as SirenIcon, Users, UserRound, Wifi, WifiOff, X } from 'lucide-react';
import type { Bootstrap, Incident, IncidentKind, Member, Siren, House as HouseRecord } from '../shared/types';
import { api, ApiError, applicationOrigin } from './api';
import { getPosition, watchPosition } from './location';
import { NeighborhoodSetup, HouseMap } from './NeighborhoodSetup';
import { IncidentLocationMap } from './IncidentLocationMap';
import { houseMapUrl } from '../shared/houses';
import { VisitsPanel, GuestVisitPass } from './Visits';
import { Capacitor } from '@capacitor/core';
import { PublicSite } from './PublicSite';
import { NotificationSettings } from './NotificationSettings';
import { enablePush, optedIn, type PushConfig } from './notifications';
import { IncomingAlarm } from './IncomingAlarm';
import { unlockAlarmSound } from './alarm-sound';
import { visitToken } from '../shared/visits';

const initials = (name: string) => name.split(' ').slice(0, 2).map(s => s[0]).join('');
const roleLabel = (u: Member) => u.role === 'porter' ? 'Portería' : u.role === 'admin' ? 'Administración' : `Casa ${u.house}`;
const dateLabel = (s: string) => new Date(s).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const statusLabel = { open: 'Esperando respuesta', claimed: 'Un vecino está ayudando', resolved: 'Resuelto', cancelled: 'Cancelado' };
const incidentLabel = (i: Incident) => i.kind === 'panic' ? 'Pánico comunitario' : i.audience === 'community' ? 'Aviso al barrio' : i.audience === 'house' ? 'Aviso a mi casa' : 'Alerta privada';
const isActive = (i: Incident) => i.status === 'open' || i.status === 'claimed';
const trackingLive = (i: Incident) => i.tracking && !i.tracking.stoppedAt && Date.parse(i.tracking.expiresAt) > Date.now() && isActive(i);
const FeedbackContext = createContext('');
function Avatar({ user, small = false }: { user: Member; small?: boolean }) {
  return <span className={`avatar ${small ? 'small' : ''} ${user.role === 'porter' ? 'porter' : ''}`}>{user.role === 'porter' ? <DoorOpen size={small ? 15 : 19} /> : initials(user.name)}</span>;
}
function Brand() { return <div className="brand"><span className="brand-mark"><House size={23} strokeWidth={1.8} /></span><span>MiBarrio<span className="brand-dot">.</span></span></div>; }

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const feedback = useContext(FeedbackContext);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    const el = dialog.current;
    return () => { el?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="modal" aria-labelledby={titleId} onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="modal-inner"><div className="modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={22} /></button></div>{feedback && <p className="notice compact" role="status">{feedback}</p>}{children}</div>
  </dialog>;
}

type Config = { demo: boolean; name: string };
function Login({ onLogin }: { onLogin: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [accounts, setAccounts] = useState<Member[]>([]);
  const [email, setEmail] = useState(''); const [emailConfirmation, setEmailConfirmation] = useState(''); const [pin, setPin] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const token = new URLSearchParams(location.search).get('invitation');
  const [pending, setPending] = useState('');
  const [invite, setInvite] = useState<{ name: string; house: string; role: string } | null>(null);
  useEffect(() => {
    void api<Config>('/status').then(async c => { setConfig(c); if (c.demo) setAccounts(await api<Member[]>('/demo-accounts')); }).catch(e => setError(e.message));
    if (token) void api<{ name: string; house: string; role: string }>(`/invitations/${encodeURIComponent(token)}`).then(setInvite).catch(e => setError(e.message));
  }, [token]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (token && email.trim().toLowerCase() !== emailConfirmation.trim().toLowerCase()) { setError('Los correos no coinciden. Revisalos antes de continuar.'); return; }
    setBusy(true); setError('');
    void unlockAlarmSound().catch(() => {});
    try {
      const result = await api<{ pending?: boolean; status?: string }>(token ? '/register' : '/login', 'POST', token ? { token, email, emailConfirmation, pin } : { email, pin });
      if (result.pending) { setPending(result.status === 'rejected' ? 'Tu solicitud no fue aprobada. Consultá a administración.' : 'Tu cuenta está pendiente de aprobación. Volvé a ingresar cuando administración la apruebe.'); return; }
      if (token) history.replaceState({}, '', '/app');
      onLogin();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function demoLogin(id: string) {
    setBusy(true); setError('');
    void unlockAlarmSound().catch(() => {});
    try { await api('/demo-login', 'POST', { id }); onLogin(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="login-page"><div className="login-story"><Brand /><span className="eyebrow">CARLOS SPEGAZZINI · EZEIZA</span><h1>Tu barrio,<br /> más cerca.</h1><p>Una comunidad conectada.<br />Vecinos que se acompañan.</p><Neighborhood /><div className="story-foot"><ShieldCheck size={18} /> Nos cuidamos entre todos</div></div>
    <div className="login-panel"><div className="login-box"><span className="eyebrow">BIENVENIDO A MIBARRIO</span><h2>{token ? 'Sumate a tu comunidad' : 'Entrá a tu barrio'}</h2><p className="muted">{invite ? `${invite.name} · ${invite.role === 'porter' ? 'Portería' : `Casa ${invite.house}`}` : 'Usá tu correo y tu PIN de 4 números.'}</p>
      {pending && <p className="notice" role="status">{pending}</p>}
      {token && !invite ? <p className="notice">{error || 'Comprobando invitación…'}</p> : <form onSubmit={submit}>
        <label>Correo electrónico<input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@email.com" required maxLength={254} /></label>
        {token && <label>Reingresá tu correo<input type="email" name="emailConfirmation" autoComplete="off" autoCapitalize="none" spellCheck={false} value={emailConfirmation} onChange={e => setEmailConfirmation(e.target.value)} placeholder="Escribí nuevamente tu correo" required maxLength={254} /></label>}
        <label>{token ? 'Elegí tu PIN' : 'PIN de acceso'}<input type={showPin ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete={token ? 'new-password' : 'current-password'} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="• • • •" required /></label>
        <button type="button" className="text-button pin-visibility" aria-pressed={showPin} onClick={() => setShowPin(!showPin)}>{showPin ? 'Ocultar PIN' : 'Mostrar PIN'}</button>
        {error && <p role="alert" className="error-text">{error}</p>}<button className="button primary full" disabled={busy || (token !== null && !invite)}>{busy ? 'Un momento…' : token ? 'Crear mi cuenta' : 'Ingresar'}<ArrowRight size={18} /></button>
      </form>}
      {token && <p className="muted">Los avisos por correo quedan activados al crear tu cuenta. Podés desactivarlos en Cuenta.</p>}
      <p className="login-help"><ShieldCheck size={16} /> Solo vecinos aprobados.</p>
      {config?.demo && <div className="demo-accounts"><span className="eyebrow">EXPLORÁ EL PILOTO LOCAL</span><p>Demo · Sin avisos reales.</p><div className="demo-grid">{accounts.map(a => <button key={a.id} onClick={() => void demoLogin(a.id)} disabled={busy}><Avatar user={a} small /><span>{a.name.split(' · ')[0]}<small>{roleLabel(a)}</small></span><ChevronRight size={15} /></button>)}</div></div>}
    </div></div></div>;
}
function Neighborhood() {
  return <svg className="neighborhood" viewBox="0 0 440 200" role="img" aria-label="Ilustración de las casas de una comunidad"><path d="M5 177h430M36 158V94l51-36 51 36v64M52 158v-54h70v54M182 158V75l56-41 57 41v83M199 158V86h78v72M332 158V99l40-29 40 29v59" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M72 177v-51h29v51M222 177v-55h32v55M357 177v-46h26v46" fill="#d5e8ac" /><path d="M15 178v-34m0-22c-29 31 29 31 0 0M154 178v-28m0-26c-33 34 33 34 0 0M315 178v-37m0-27c-35 36 35 36 0 0M429 178v-23" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="345" cy="32" r="14" fill="#d5e8ac" /></svg>;
}

type Tab = 'home' | 'activity' | 'visits' | 'neighbors' | 'account' | 'sirens' | 'admin' | 'setup' | 'notifications' | 'news';
type Dialog = { kind: 'panic' | 'alert' | 'house' | 'contacts' | 'siren' | 'invite' | 'incident'; id?: string } | null;
export function App() {
  useEffect(() => { void otaAppReady().catch(() => {}); }, []);
  const readEnrollment = () => new URLSearchParams(location.hash.slice(1)).get('alta');
  const [enrollment, setEnrollment] = useState(readEnrollment);
  const readPass = () => new URLSearchParams(location.hash.slice(1)).get('visita');
  const [token, setToken] = useState(readPass);
  const readScan = () => visitToken(new URLSearchParams(location.hash.slice(1)).get('pase') ?? '');
  const [scanToken, setScanToken] = useState(readScan);
  useEffect(() => { const update = () => { setToken(readPass()); setScanToken(readScan()); setEnrollment(readEnrollment()); }; window.addEventListener('hashchange', update); window.addEventListener('popstate', update); return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update); }; }, []);
  if (enrollment !== null) return <Enrollment key={enrollment} token={enrollment} onDone={() => { history.replaceState({}, '', '/app'); window.dispatchEvent(new PopStateEvent('popstate')); }} />;
  if (token !== null) return <GuestVisitPass key={token} token={token} />;
  const privateRoute = Capacitor.isNativePlatform() || /^\/app\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('invitation');
  return privateRoute ? <MemberApp scanToken={scanToken} /> : <PublicSite />;
}

function MemberApp({ scanToken }: { scanToken: string | null }) {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true); const [online, setOnline] = useState(true);
  const [tab, setTab] = useState<Tab>('home'); const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [newsKind,setNewsKind] = useState<'porter'|'community'|'report'>('porter');
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const [clock, setClock] = useState(Date.now());
  const lastRequest = useRef<{ key: string; body: unknown; fingerprint: string } | null>(null);
  const refreshing = useRef(false);
  const previousUser = useRef<string | null>(null);
  const scanHandled = useCallback(() => { history.replaceState({}, '', '/app'); window.dispatchEvent(new PopStateEvent('popstate')); }, []);
  useEffect(() => {
    const id = data?.user.id ?? null;
    if (previousUser.current !== id) {
      setTab('home'); setDialog(null); setMessage(''); setTrackingId(null);
      previousUser.current = id;
    }
    if (scanToken && data && data.user.role !== 'resident') setTab('visits');
  }, [scanToken, data?.user.id, data?.user.role]);
  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try { setData(await api<Bootstrap>('/bootstrap')); setOnline(true); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { setData(null); setTrackingId(null); } else setOnline(false); }
    finally { setLoading(false); refreshing.current = false; }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const id = data?.user.id; if (!id) return;
    const unlock = (event?: Event) => {
      if (event?.target instanceof Element && event.target.closest('[data-alarm-audio-control]')) return;
      void unlockAlarmSound().catch(() => {});
    };
    unlock();
    document.addEventListener('pointerdown', unlock, { passive: true }); document.addEventListener('pointerup', unlock, { passive: true }); document.addEventListener('keydown', unlock);
    return () => { document.removeEventListener('pointerdown', unlock); document.removeEventListener('pointerup', unlock); document.removeEventListener('keydown', unlock); };
  }, [data?.user.id]);
  useEffect(() => { const userId = data?.user.id; if (userId && optedIn(userId)) void api<PushConfig>('/notifications/config').then(config => enablePush(config, userId, false)).catch(e => setMessage(`Notificaciones: ${e.message}`)); }, [data?.user.id]);
  useEffect(() => { const update = () => void refresh(); window.addEventListener('mibarrio-push', update); window.addEventListener('mibarrio-open-notification', update); return () => { window.removeEventListener('mibarrio-push', update); window.removeEventListener('mibarrio-open-notification', update); }; }, [refresh]);
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(location.search), incidentId = params.get('incident'), section = params.get('section');
    if (incidentId && data.incidents.some(i => i.id === incidentId)) { setTab('activity'); setDialog({ kind: 'incident', id: incidentId }); history.replaceState({}, '', '/app'); }
    else if (section && ['news-porter','news-community','news-report'].includes(section)) { setNewsKind(section.slice(5) as 'porter'|'community'|'report'); setTab('news'); history.replaceState({}, '', '/app'); }
    else if (section === 'visits' || section === 'notifications' || section === 'news') { setTab(section); history.replaceState({}, '', '/app'); }
  }, [data]);
  useEffect(() => {
    if (!data) return;
    const timer = setInterval(() => { setClock(Date.now()); if (document.visibilityState === 'visible') void refresh(); }, 5000);
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [Boolean(data), refresh]);
  useEffect(() => {
    if (!trackingId || !data) return;
    const incident = data.incidents.find(i => i.id === trackingId);
    if (!incident || !trackingLive(incident) || incident.creator.id !== data.user.id) { setTrackingId(null); return; }
    let lastSend = 0; let sending = false; let alive = true;
    const stopWatch = watchPosition(p => {
      if (!alive || document.visibilityState !== 'visible' || Date.now() >= Date.parse(incident.tracking!.expiresAt) || Date.now() - lastSend < 12000 || sending) return;
      lastSend = Date.now(); sending = true;
      void api(`/incidents/${incident.id}/tracking/points`, 'POST', p).then(() => refresh()).catch(e => { if (alive) setMessage(e.message); if (e instanceof ApiError && e.status === 410) setTrackingId(null); }).finally(() => { sending = false; });
    }, () => { if (alive) { setMessage('No se pudo actualizar la ubicación. Revisá el permiso; el incidente sigue registrado.'); setTrackingId(null); } });
    const expiry = setTimeout(() => setTrackingId(null), Math.max(0, Date.parse(incident.tracking!.expiresAt) - Date.now()));
    return () => { alive = false; stopWatch(); clearTimeout(expiry); };
  }, [trackingId, data?.user.id, data?.incidents.find(i => i.id === trackingId)?.tracking?.stoppedAt, data?.incidents.find(i => i.id === trackingId)?.status, refresh]);
  async function perform(fn: () => Promise<unknown>, success?: string) {
    setBusy(true); setMessage('');
    try { await fn(); await refresh(); if (success) setMessage(success); return true; }
    catch (e) { setMessage((e as Error).message); return false; } finally { setBusy(false); }
  }
  async function sharePosition(id: string) {
    try { const p = await getPosition(); await api(`/incidents/${id}/position`, 'POST', p); await refresh(); }
    catch (e) { setMessage((e as Error).message); }
  }
  async function emit(kind: IncidentKind, recipients: string[], note: string, gps: boolean, track: boolean, audience: 'private' | 'house' = 'private') {
    setBusy(true); setMessage('');
    const fingerprint = JSON.stringify({ kind, audience, recipients: [...recipients].sort(), note });
    if (!lastRequest.current || lastRequest.current.fingerprint !== fingerprint) lastRequest.current = { key: crypto.randomUUID(), body: null, fingerprint };
    const body = { kind, audience, recipients, note, requestKey: lastRequest.current.key };
    lastRequest.current.body = body;
    try {
      const created = await api<Incident>('/incidents', 'POST', body);
      lastRequest.current = null;
      setDialog({ kind: 'incident', id: created.id }); await refresh();
      setMessage(data?.config.pushReady ? 'Aviso registrado. Notificaciones encoladas para los dispositivos habilitados; la lectura se confirma por separado.' : 'Registrado. Sin notificaciones a celulares.');
      if (gps) void sharePosition(created.id);
      if (track) {
        try { await api(`/incidents/${created.id}/tracking`, 'POST', { consent: true }); await refresh(); setTrackingId(created.id); }
        catch (e) { setMessage(`El incidente se registró, pero no se inició el seguimiento: ${(e as Error).message}`); }
      }
    } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }
  if (loading) return <div className="loading"><Brand /><p>Conectando con tu barrio…</p></div>;
  if (!data) return <Login onLogin={() => { setLoading(true); void refresh(); }} />;
  if (scanToken && data.user.role === 'resident') return <><GuestVisitPass token={scanToken} /><p className="notice">Solo portería puede registrar el ingreso.</p><a className="button primary" href="/app">Volver a MiBarrio</a></>;
  const user = data.user;
  const current = data.incidents.find(i => i.id === dialog?.id);
  const active = data.incidents.filter(isActive);
  const nav: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'home', label: 'Inicio', icon: <House size={23} /> },
    { id: 'activity', label: 'Avisos', icon: <Bell size={23} /> },
    { id: 'visits', label: 'Visitas', icon: <DoorOpen size={23} /> },
    { id: 'account', label: 'Cuenta', icon: <UserRound size={23} /> },
  ];
  const changeTab = (next: Tab) => { setTab(next); window.scrollTo({ top: 0 }); };
  return <FeedbackContext.Provider value={message}><div className="app-shell app-mobile">
    <IncomingAlarm incidents={data.incidents} userId={user.id} busy={busy || !online} onOpen={id => setDialog({ kind: 'incident', id })} onAck={id => void perform(() => api(`/incidents/${id}/ack`, 'POST'))} />
    <div className="workspace"><header className="topbar"><Brand /><div className="connection" role="status" aria-label={online ? 'Conectado al servidor' : 'Sin conexión'}>{online ? <Wifi size={17} /> : <WifiOff size={17} />}<span>{online ? 'Conectado' : 'Sin conexión'}</span><span className={`status-dot ${online ? '' : 'offline'}`} /></div></header>
      <main className={`main-content ${tab === 'home' ? 'home-content' : ''}`}>
        <div className="trial-label">{!data.config.demo && data.config.pushReady ? 'Notificaciones disponibles. Activarlas desde Cuenta. Sirenas sin conectar.' : <>Modo prueba · Sin avisos a celulares ni sirenas</>}</div>
        {!online && <p className="notice offline-notice" role="status">Sin conexión al barrio. Revisá internet para enviar avisos. Ante una emergencia, llamá al 911.</p>}
        {['notifications', 'neighbors', 'sirens', 'admin', 'setup'].includes(tab) && <button className="text-button back-to-account" onClick={() => changeTab('account')}>← Volver a mi cuenta</button>}
        <AndroidUpdates account={tab === 'account'} />
        {message && <div className="feedback" role="status"><span>{message}</span><button className="icon-button" aria-label="Cerrar mensaje" onClick={() => setMessage('')}><X size={18} /></button></div>}
        {!online && <div className="notice error-text">Sin conexión. No se pueden enviar avisos. <button className="text-button" onClick={() => void refresh()}>Reintentar</button></div>}
        {tab === 'home' && <section className="panic-home" aria-label="Pedir ayuda">
          <div className="home-identity"><span>{roleLabel(user)}</span><h1>{user.role === 'porter' ? 'Portería' : `Hola, ${user.name.split(' ')[0]}`}</h1></div>
          {data.config.pushReady && !optedIn(user.id) && <button className="push-enable-home" onClick={() => changeTab('notifications')}><Bell size={17} />Activar avisos con la app cerrada<ChevronRight size={17} /></button>}
          <button className="panic-trigger" disabled={busy || !online} onClick={() => setDialog({ kind: 'panic' })} aria-label="Pánico: pedir ayuda a todo el barrio">
            <SirenIcon size={52} strokeWidth={1.6} /><strong>PÁNICO</strong><span>Todo el barrio</span>
          </button>
          <button className="private-trigger" disabled={busy || !online} onClick={() => setDialog({ kind: 'alert' })}>
            <Bell size={25} /><span><strong>{user.role === 'porter' ? 'Aviso al barrio' : 'Alerta privada'}</strong><small>{user.role === 'porter' ? 'Todos los vecinos' : 'Elegí quién recibe'}</small></span><ChevronRight size={21} />
          </button>
          {user.role !== 'porter' && <button className="private-trigger" disabled={busy || !online} onClick={() => setDialog({ kind: 'house' })}><House size={25} /><span><strong>Mi casa</strong><small>Solo quienes viven conmigo</small></span><ChevronRight size={21} /></button>}
          {active.length > 0 && <button className="home-active" onClick={() => changeTab('activity')}><span className="status-dot" />{active.length} {active.length === 1 ? 'aviso activo' : 'avisos activos'}<ChevronRight size={17} /></button>}
        </section>}
        {tab === 'account' && <><PageHeading eyebrow="MIBARRIO" title="Mi cuenta" description={roleLabel(user)} /><section className="surface account-card"><div className="account-identity"><Avatar user={user} /><strong>{user.name}</strong></div><button className="account-link" onClick={() => changeTab('notifications')}><Bell size={22} /><span>Notificaciones</span><ChevronRight size={19} /></button><button className="account-link" onClick={() => changeTab('news')}><Bell size={22} /><span>Novedades del barrio</span><ChevronRight size={19} /></button><button className="account-link" onClick={() => changeTab('neighbors')}><Users size={22} /><span>Vecinos y contactos</span><ChevronRight size={19} /></button><button className="account-link" onClick={() => changeTab('sirens')}><Radio size={22} /><span>Mi sirena</span><ChevronRight size={19} /></button>{user.role === 'admin' && <><button className="account-link" onClick={() => changeTab('setup')}><House size={22} /><span>Barrio y casas</span><ChevronRight size={19} /></button><button className="account-link" onClick={() => changeTab('admin')}><ShieldCheck size={22} /><span>Administración</span><ChevronRight size={19} /></button></>}<button className="account-link danger-text" disabled={busy} onClick={() => void perform(async () => { await api('/logout', 'POST'); setData(null); setDialog(null); setTrackingId(null); setTab('home'); })}><LogOut size={22} /><span>Cerrar sesión</span></button></section></>}
        {tab === 'visits' && <VisitsPanel key={user.id} user={user} onUpdated={refresh} scanToken={scanToken} onScanHandled={scanHandled} />}
        {tab === 'news' && <NeighborhoodNews key={user.id} data={data} initialKind={newsKind} />}
        {tab === 'notifications' && <NotificationSettings userId={user.id} />}
        {tab === 'setup' && user.role === 'admin' && <NeighborhoodSetup data={data} onSaved={refresh} />}
        {tab === 'activity' && <><button className="button primary full" onClick={() => changeTab('news')}>Novedades de portería, barrio y problemas</button><PageHeading eyebrow="TU COMUNIDAD, AL DÍA" title={user.role === 'porter' ? 'Avisos para portería' : 'Actividad del barrio'} description="Solo aparecen los incidentes que emitiste o para los que sos destinatario." /><div className="activity-summary"><span><strong>{active.length}</strong> incidentes activos</span><span><strong>{data.incidents.filter(i => !isActive(i)).length}</strong> finalizados</span></div><div className="surface incident-list">{data.incidents.length ? data.incidents.map(i => <IncidentRow key={i.id} incident={i} onClick={() => setDialog({ kind: 'incident', id: i.id })} />) : <div className="empty-state"><Bell size={34} /><h3>Todavía no hay incidentes</h3><p>Los pedidos de ayuda y sus respuestas van a aparecer acá.</p></div>}</div></>}
        {tab === 'neighbors' && <><PageHeading eyebrow="PERSONAS QUE ESTÁN CERCA" title="Mis vecinos" description={user.role === 'porter' ? 'Tus avisos llegan a todo el barrio.' : 'Elegí tus contactos de confianza.'} /><div className="section-heading neighbors-heading"><span>{data.members.filter(m => m.id !== user.id).length} miembros activos</span>{user.role !== 'porter' && <button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'contacts' })}>Editar contactos<Plus size={17} /></button>}</div>{data.houses.length > 0 && <details className="neighborhood-map"><summary>Casas del barrio · {data.houses.length}</summary><HouseMap houses={data.houses} onSelect={h => { const url = houseMapUrl(h); if (url) window.open(url, '_blank', 'noopener,noreferrer'); }} /></details>}<div className="neighbor-grid">{data.members.filter(m => m.id !== user.id).map(m => <div className="surface neighbor-card" key={m.id}><Avatar user={m} /><div><h3>{m.name}</h3><p>{roleLabel(m)}</p>{data.contacts.includes(m.id) && <span className="trust-label"><Check size={13} />En tu círculo</span>}{m.role === 'porter' && <small>Personal de acceso. Sin servicio de seguridad.</small>}</div></div>)}</div></>}
        {tab === 'sirens' && <><PageHeading eyebrow="EQUIPOS DE TU VIVIENDA" title="Mi sirena" description="Cada casa decide si participa. Solo el dueño puede administrar su equipo." /><div className="notice"><Radio size={22} /><div><strong>Sirenas sin conectar</strong><p>Guardá tu equipo. La conexión física está pendiente.</p></div></div><button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'siren' })}><Plus size={18} />Registrar equipo</button><div className="siren-list">{data.sirens.map(s => <SirenCard key={s.id} siren={s} busy={busy || !online} onToggle={() => void perform(() => api(`/sirens/${s.id}`, 'PATCH', { communityOptIn: !s.communityOptIn }))} onRemove={() => void perform(() => api(`/sirens/${s.id}`, 'DELETE'))} />)}{!data.sirens.length && <div className="surface empty-state"><Radio size={34} /><h3>Sin equipos</h3><p>La sirena es opcional.</p></div>}</div></>}
        {tab === 'admin' && user.role === 'admin' && <><PageHeading eyebrow="GESTIÓN DE LA COMUNIDAD" title="Administración" description="Vecinos y portería." /><EnrollmentAdmin houses={data.houses} onUpdated={refresh} /><button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'invite' })}><Plus size={18} />Crear invitación</button><div className="notice"><ShieldCheck size={21} /><p>Las alertas privadas respetan sus destinatarios.</p></div><div className="surface member-list">{data.members.map(m => <div key={m.id} className="person-row"><Avatar user={m} /><span><strong>{m.name}</strong><small>{roleLabel(m)}</small></span>{m.id !== user.id && <button className="text-button danger-text" disabled={busy || !online} onClick={() => { if (confirm(`¿Dar de baja a ${m.name}? Se cerrarán sus sesiones y se revocarán sus accesos.`)) void perform(() => api(`/admin/members/${m.id}`, 'PATCH', { active: false }), 'Cuenta dada de baja.'); }}>Dar de baja</button>}{m.role !== 'porter' && <MemberHouse member={m} houses={data.houses} disabled={busy || !online} onSaved={refresh} />}</div>)}</div></>}

      </main>
    </div>
    <nav className="bottom-tabs" aria-label="Navegación principal">{nav.map(n => <button key={n.id} className={(tab === n.id || (n.id === 'activity' && tab === 'news') || (n.id === 'account' && ['notifications', 'neighbors', 'sirens', 'admin', 'setup'].includes(tab))) ? 'selected' : ''} aria-current={(tab === n.id || (n.id === 'activity' && tab === 'news') || (n.id === 'account' && ['notifications', 'neighbors', 'sirens', 'admin', 'setup'].includes(tab))) ? 'page' : undefined} onClick={() => changeTab(n.id)}><span className="tab-icon">{n.icon}{((n.id === 'activity' && active.length > 0) || (n.id === 'visits' && data.pendingVisits > 0)) && <span className="tab-badge">{n.id === 'visits' ? data.pendingVisits : active.length}</span>}</span><span>{n.label}</span></button>)}</nav>
    {dialog?.kind === 'panic' || dialog?.kind === 'alert' || dialog?.kind === 'house' ? <EmitDialog audience={dialog.kind === 'house' ? 'house' : 'private'} kind={dialog.kind === 'house' ? 'alert' : dialog.kind} data={data} busy={busy} onClose={() => { if (!busy) setDialog(null); }} onEmit={emit} /> : null}
    {dialog?.kind === 'contacts' && user.role !== 'porter' && <ContactsDialog data={data} busy={busy} onClose={() => setDialog(null)} onSave={async ids => { if (await perform(() => api('/contacts', 'PUT', { ids }), 'Tu círculo se actualizó.')) setDialog(null); }} />}
    {dialog?.kind === 'siren' && <SirenDialog busy={busy} onClose={() => setDialog(null)} onSave={async (label, model) => { if (await perform(() => api('/sirens', 'POST', { label, model }), 'Equipo registrado. Falta validar y conectar el hardware.')) setDialog(null); }} />}
    {dialog?.kind === 'invite' && <InviteDialog houses={data.houses} busy={busy} onClose={() => setDialog(null)} create={body => api<{ token: string; expiresAt: string }>('/admin/invitations', 'POST', body)} />}
    {dialog?.kind === 'incident' && current && <Modal title={incidentLabel(current)} onClose={() => setDialog(null)}><IncidentDetail key={user.id + current.id} onUpdated={refresh} houses={data.houses} center={data.config.mapCenter} house={data.houses.find(h => h.code === current.creator.house)} incident={current} user={user} busy={busy || !online} clock={clock} trackingId={trackingId} onAction={action => void perform(async () => { await api(`/incidents/${current.id}/${action}`, 'POST'); if (['tracking/stop', 'resolve', 'cancel'].includes(action)) setTrackingId(null); })} onPosition={() => void sharePosition(current.id)} onStartTracking={() => void perform(async () => { await api(`/incidents/${current.id}/tracking`, 'POST', { consent: true }); setTrackingId(current.id); })} onResume={() => setTrackingId(current.id)} /></Modal>}
  </div></FeedbackContext.Provider>;
}

function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) { return <section className="page-heading"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></section>; }
function IncidentRow({ incident: i, onClick }: { incident: Incident; onClick: () => void }) {
  return <button className="incident-row" onClick={onClick}><span className={`event-icon ${i.kind}`}>{i.kind === 'panic' ? <SirenIcon size={20} /> : <Bell size={19} />}</span><span><strong>{incidentLabel(i)}</strong><small>{i.creator.name} · {dateLabel(i.createdAt)}</small><span className={`incident-status ${isActive(i) ? 'active' : ''}`}>{statusLabel[i.status]}</span></span><ChevronRight size={18} /></button>;
}
function MemberChoices({ members, selected, onChange }: { members: Member[]; selected: string[]; onChange: (s: string[]) => void }) {
  return <div className="member-choices">{members.map(m => <label className={`member-choice ${selected.includes(m.id) ? 'chosen' : ''}`} key={m.id}><Avatar user={m} /><span><strong>{m.name}</strong><small>{roleLabel(m)}{m.role === 'porter' ? ' · Solo si la seleccionás' : ''}</small></span><input type="checkbox" checked={selected.includes(m.id)} onChange={e => onChange(e.target.checked ? [...selected, m.id] : selected.filter(id => id !== m.id))} /></label>)}</div>;
}
function ContactsDialog({ data, busy, onSave, onClose }: { data: Bootstrap; busy: boolean; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [selected, setSelected] = useState(data.contacts.filter(id => data.members.some(m => m.id === id)));
  return <Modal title="Mis contactos" onClose={onClose}><p className="muted">Contactos sugeridos para próximas alertas.</p><MemberChoices members={data.members.filter(m => m.id !== data.user.id)} selected={selected} onChange={setSelected} /><button className="button primary full" disabled={busy} onClick={() => onSave(selected)}>{busy ? 'Guardando…' : `Guardar ${selected.length} contactos`}<Check size={18} /></button></Modal>;
}
function EmitDialog({ audience = 'private', kind, data, busy, onClose, onEmit }: { audience?: 'private' | 'house'; kind: IncidentKind; data: Bootstrap; busy: boolean; onClose: () => void; onEmit: (kind: IncidentKind, recipients: string[], note: string, gps: boolean, track: boolean, audience?: 'private' | 'house') => void }) {
  const [selected, setSelected] = useState(data.contacts.filter(id => data.members.some(m => m.id === id)));
  const community = kind === 'panic' || data.user.role === 'porter';
  const household = !community && audience === 'house';
  const houseMembers = data.members.filter(m => m.id !== data.user.id && m.role !== 'porter' && m.house === data.user.house);
  const [note, setNote] = useState(''); const [gps, setGps] = useState(data.user.role !== 'porter'); const [track, setTrack] = useState(false);
  return <Modal title={kind === 'panic' ? 'Confirmar pánico' : community ? 'Aviso al barrio' : household ? 'Avisar a mi casa' : 'Enviar alerta'} onClose={onClose}>
    {kind === 'panic' && <EmergencyCall />}
    <div className={`emit-explanation ${kind}`}><span className={`event-icon ${kind}`}>{kind === 'panic' ? <SirenIcon size={24} /> : <Bell size={24} />}</span><p>{community ? `Para ${data.members.filter(m => m.id !== data.user.id).length} miembros activos.` : household ? ('Solo para tu casa: ' + (houseMembers.map(m => m.name).join(', ') || 'todavía no hay otros miembros aprobados.')) : 'Solo la reciben quienes selecciones.'}</p></div>
    {!community && !household && <><h3>Quiénes reciben</h3><MemberChoices members={data.members.filter(m => m.id !== data.user.id)} selected={selected} onChange={setSelected} /></>}
    <label>Mensaje opcional<textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Contales brevemente qué pasa…" /></label>
    <label className="check-option"><input type="checkbox" checked={gps} onChange={e => { setGps(e.target.checked); if (!e.target.checked) setTrack(false); }} /><span><strong>Compartir ubicación</strong><small>Solo con los destinatarios.</small></span></label>
    <label className="check-option"><input type="checkbox" checked={track} disabled={!gps} onChange={e => setTrack(e.target.checked)} /><span><strong>Seguir ubicación · 1 hora</strong><small>Requiere app visible. Podés detenerlo.</small></span></label>
    <p className="notice compact">{data.config.pushReady ? 'Avisos a dispositivos habilitados. La lectura se confirma por separado.' : <>Prueba: sin notificaciones a teléfonos.</>}</p>
    <button className={`button full ${kind === 'panic' ? 'panic' : 'primary'}`} disabled={busy || (!community && !(household ? houseMembers.length : selected.length))} onClick={() => onEmit(kind, community || household ? [] : selected, note, gps, track, audience)}>{busy ? 'Registrando…' : kind === 'panic' ? (data.config.demo ? 'Confirmar pánico · prueba' : 'Confirmar pánico') : community ? 'Enviar a todo el barrio' : household ? 'Enviar a mi casa' : `Enviar a ${selected.length} contactos`}<ArrowRight size={18} /></button>
  </Modal>;
}
const actionLabels: Record<string, string> = { audio_added: 'Envió un audio', created: 'Registró el incidente', acknowledged: 'Confirmó lectura', claimed: 'Se ofreció a ayudar', released: 'Liberó el caso', resolved: 'Resolvió el incidente', cancelled: 'Canceló el incidente', position_shared: 'Compartió su ubicación', tracking_started: 'Inició el seguimiento', tracking_stopped: 'Detuvo el seguimiento' };
function IncidentDetail({ onUpdated, houses, center, house, incident: i, user, busy, clock, trackingId, onAction, onPosition, onStartTracking, onResume }: { onUpdated: () => Promise<unknown>; houses: HouseRecord[]; center: { lat: number; lng: number }; house?: HouseRecord; incident: Incident; user: Member; busy: boolean; clock: number; trackingId: string | null; onAction: (s: string) => void; onPosition: () => void; onStartTracking: () => void; onResume: () => void }) {
  const own = i.creator.id === user.id;
  const live = trackingLive(i);
  const age = i.position ? Math.max(0, Math.floor((clock - Date.parse(i.position.measuredAt)) / 1000)) : 0;
  return <><div className={`detail-status ${isActive(i) ? 'active' : ''}`}><span className="status-dot" />{statusLabel[i.status]}</div><div className="detail-author"><Avatar user={i.creator} /><div><strong>{i.creator.name}</strong><small>{roleLabel(i.creator)} · {dateLabel(i.createdAt)}</small></div></div>
    {i.kind === 'panic' && <EmergencyCall />}
    <IncidentAudio incident={i} own={own} disabled={busy} onUpdated={onUpdated} />
    {i.note && <p className="incident-note">{i.note}</p>}<div className="delivery-info"><CheckCheck size={20} /><div><strong>{i.acknowledgedBy.length} confirmaciones de lectura</strong><p>{i.recipients.length} destinatarios registrados. Esto no confirma entrega a celulares.</p></div></div>
    {i.claimedBy && <div className="notice compact"><ShieldCheck size={18} /><p><strong>{i.claimedBy.name}</strong> se ofreció a ayudar. No es una confirmación de asistencia profesional.</p></div>}
    <section className="location-box"><div className="section-heading"><h3><MapPin size={18} />Ubicación del aviso</h3>{live && <span className="live-pill">SESIÓN ACTIVA</span>}</div>
      {(i.position || (house?.lat != null && house.lng != null)) && <IncidentLocationMap houses={houses} house={house} position={i.position} stale={age >= 60} live={Boolean(live)} center={center} />}
      {i.position ? <><p className="location-summary"><strong>{live && age < 60 ? 'GPS compartido · seguimiento activo' : 'Último punto GPS compartido'}</strong><span>Precisión aproximada: {Math.round(i.position.accuracy)} m · Hace {age < 60 ? `${age} s` : `${Math.floor(age / 60)} min`}</span></p>{age >= 60 && <p className="warning-text">{live ? 'Sin actualizaciones recientes. ' : ''}Este punto no confirma la ubicación actual.</p>}<a className="text-button" href={`https://www.google.com/maps/search/?api=1&query=${i.position.lat},${i.position.lng}`} target="_blank" rel="noreferrer">Abrir ubicación en Maps<ArrowRight size={15} /></a></> : <p>{house?.lat != null ? `Se muestra la casa ${house.code} registrada, no la ubicación actual de la persona.` : 'Sin GPS compartido ni vivienda ubicada en el mapa.'}</p>}
      {i.tracking && <p className="tracking-label"><Clock3 size={15} />{live ? `Vence en ${Math.max(0, Math.ceil((Date.parse(i.tracking.expiresAt) - clock) / 60000))} min` : 'La sesión de ubicación terminó'}</p>}
      {own && isActive(i) && <div className="detail-actions"><button className="button subtle" disabled={busy} onClick={onPosition}><MapPin size={16} />Compartir punto actual</button>{!i.tracking && <button className="button subtle" disabled={busy} onClick={() => { if (confirm('¿Compartir actualizaciones durante hasta 1 hora con los destinatarios? Solo funciona con la app visible.')) onStartTracking(); }}>Compartir hasta 1 h</button>}{live && <><button className="button subtle" disabled={busy} onClick={() => onAction('tracking/stop')}>Dejar de compartir</button>{trackingId !== i.id && <button className="button primary" disabled={busy} onClick={onResume}>Retomar en este dispositivo</button>}</>}</div>}
    </section>
    {isActive(i) && <div className="detail-actions">{!own && !i.acknowledgedBy.includes(user.id) && <button className="button primary" disabled={busy} onClick={() => onAction('ack')}><Check size={17} />Confirmar lectura</button>}{!own && user.role !== 'porter' && i.status === 'open' && <button className="button primary" disabled={busy} onClick={() => onAction('claim')}>Me ofrezco a ayudar</button>}{i.claimedBy?.id === user.id && <button className="button subtle" disabled={busy} onClick={() => onAction('release')}>Liberar el caso</button>}{(own || i.claimedBy?.id === user.id) && <button className="button subtle" disabled={busy} onClick={() => { if (confirm('¿Marcar como resuelto? Se detendrá el seguimiento.')) onAction('resolve'); }}>Marcar resuelto</button>}{own && <button className="button subtle danger-text" disabled={busy} onClick={() => { if (confirm('¿Cancelar el incidente? El registro se conserva.')) onAction('cancel'); }}>Lo activé por error</button>}</div>}
    {house && <div className="notice compact"><MapPin size={18} /><div><strong>Vivienda registrada: {house.label}</strong><p>Referencia de la casa, no ubicación actual de la persona.</p>{houseMapUrl(house) && <a className="text-button" href={houseMapUrl(house)!} target="_blank" rel="noreferrer">Ver casa en Google Maps</a>}</div></div>}
    {user.role === 'porter' && <p className="muted">Tu confirmación indica lectura. Portería no presta un servicio de seguridad.</p>}
    <details className="detail-history"><summary>Destinatarios e historial</summary><p className="muted">{i.recipients.map(r => r.name).join(' · ') || 'Sin otros miembros activos'}</p>{i.events.map(e => <div className="history-row" key={e.id}><ArrowDownLeft size={14} /><span><strong>{actionLabels[e.action] ?? e.action}</strong><small>{e.actor} · {dateLabel(e.createdAt)}</small></span></div>)}</details>
  </>;
}
function SirenCard({ siren: s, busy, onToggle, onRemove }: { siren: Siren; busy: boolean; onToggle: () => void; onRemove: () => void }) {
  return <div className="surface siren-card"><div className="section-heading"><span className="icon-tile"><Radio size={25} /></span><span className="pill">SIN CONECTAR</span></div><h3>{s.label}</h3><p className="muted">{s.model}</p><label className="check-option"><input type="checkbox" disabled={busy} checked={s.communityOptIn} onChange={onToggle} /><span><strong>Participar en pánicos comunitarios</strong><small>Preferencia guardada. No habilita activación hasta validar el equipo.</small></span></label><button className="text-button danger-text" disabled={busy} onClick={() => { if (confirm('¿Eliminar este registro de equipo?')) onRemove(); }}>Quitar equipo</button></div>;
}
function SirenDialog({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (label: string, model: string) => void }) {
  const [label, setLabel] = useState(''); const [model, setModel] = useState('');
  return <Modal title="Registrar mi equipo" onClose={onClose}><p className="muted">Guardamos el equipo; todavía no se conecta.</p><form onSubmit={e => { e.preventDefault(); onSave(label, model); }}><label>Nombre del equipo<input required maxLength={80} value={label} onChange={e => setLabel(e.target.value)} placeholder="Sirena de mi casa" /></label><label>Marca y modelo<input required maxLength={120} value={model} onChange={e => setModel(e.target.value)} placeholder="Ej. modelo a evaluar" /></label><button className="button primary full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar registro'}<Plus size={18} /></button></form></Modal>;
}
function InviteDialog({ houses, busy, create, onClose }: { houses: HouseRecord[]; busy: boolean; create: (body: { name: string; house: string; role: string }) => Promise<{ token: string; expiresAt: string }>; onClose: () => void }) {
  const [name, setName] = useState(''); const [house, setHouse] = useState(''); const [role, setRole] = useState('resident');
  const [result, setResult] = useState<{ token: string; expiresAt: string } | null>(null); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setSaving(true); setError(''); try { setResult(await create({ name, house, role })); } catch (e) { setError((e as Error).message); } finally { setSaving(false); } }
  return <Modal title="Invitar a la comunidad" onClose={onClose}>{result ? <><div className="notice"><Check size={22} /><p>Invitación creada. Vence el {dateLabel(result.expiresAt)} y se usa una sola vez.</p></div><label>Enlace de invitación<input readOnly value={`${applicationOrigin()}/?invitation=${result.token}`} onFocus={e => e.target.select()} /></label><p className="muted">Copiá el enlace y compartilo en privado. En localhost solo funciona en esta computadora; para otros dispositivos hará falta un entorno HTTPS accesible.</p></> : <form onSubmit={submit}><label>Nombre<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label><label>Casa o referencia{role === 'resident' && houses.length ? <select value={house} required onChange={e => setHouse(e.target.value)}><option value="">Elegí una casa</option>{houses.map(h => <option key={h.code} value={h.code}>{h.code} · {h.label}</option>)}</select> : <input required maxLength={40} value={house} onChange={e => setHouse(e.target.value)} />}</label><label>Perfil<select value={role} onChange={e => setRole(e.target.value)}><option value="resident">Vecino</option><option value="porter">Personal de portería</option></select></label>{error && <p role="alert" className="error-text">{error}</p>}<button className="button primary full" disabled={busy || saving}>{saving ? 'Creando…' : 'Crear enlace de invitación'}<ArrowRight size={18} /></button></form>}</Modal>;
}

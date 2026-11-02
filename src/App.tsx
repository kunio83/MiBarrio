import { Enrollment, EnrollmentAdmin } from './Enrollment';
import './enrollment.css';
import { NeighborhoodNews } from './NeighborhoodNews';
import { EmergencyCall } from './EmergencyCall';
import { AndroidUpdates } from './AndroidUpdates';
import { BackupStatus } from './BackupStatus';
import { otaAppReady, setOtaBlocker } from './ota';
import { IncidentAudio } from './IncidentAudio';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowRight, Mail, Bell, Check, ChevronRight, CircleHelp, Clock3, DoorOpen, HandHeart, House, KeyRound, LogOut, MapPin, Navigation, Newspaper, Plus, Radio, ShieldCheck, Siren as SirenIcon, Users, VolumeX, UserRound, WifiOff, X } from 'lucide-react';
import { WAITING } from '../shared/notices';
import type { Bootstrap, Incident, IncidentKind, Member, Siren, House as HouseRecord } from '../shared/types';
import { api, ApiError, applicationOrigin } from './api';
import { getPosition, watchPosition } from './location';
import { NeighborhoodSetup, HouseMap } from './NeighborhoodSetup';
import { IncidentLocationMap } from './IncidentLocationMap';
import { houseMapUrl } from '../shared/houses';
import { VisitsPanel, GuestVisitPass } from './Visits';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { PublicSite } from './PublicSite';
import { NotificationSettings } from './NotificationSettings';
import { enablePush, optedIn, type PushConfig } from './notifications';
import { IncomingAlarm } from './IncomingAlarm';
import { setSilentPanic, silentPanic } from './silent-panic';
import { unlockAlarmSound } from './alarm-sound';
import { visitToken } from '../shared/visits';
import { when } from './time';
import { PanicButton } from './PanicButton';
import { ChangePinForm, ForgotPin } from './PinForms';
import { MemberAdmin } from './MemberAdmin';
import { FeedbackContext, Modal } from './Modal';

const initials = (name: string) => name.split(' ').slice(0, 2).map(s => s[0]).join('');
const roleLabel = (u: Member) => u.role === 'porter' ? 'Portería' : u.role === 'manager' ? 'Administración del barrio' : u.role === 'admin' ? 'Administración' : `Casa ${u.house}`;
// Portería and the management company have no house and no private circle.
const staffWithoutHouse = (u: Member) => u.role === 'porter' || u.role === 'manager';
const dateLabel = (s: string) => when(s);
const statusLabel = { open: 'Esperando respuesta', claimed: 'Un vecino va para allá', resolved: 'Resuelto', cancelled: 'Cancelado' };
const incidentLabel = (i: Incident) => i.kind === 'panic' ? 'Pánico comunitario' : i.audience === 'community' ? 'Alarma al barrio' : i.audience === 'house' ? 'Aviso a mi casa' : 'Alerta privada';
const tutorialsUrl = 'https://kunio83.github.io/MiBarrio/tutoriales';
const isActive = (i: Incident) => i.status === 'open' || i.status === 'claimed';
const trackingLive = (i: Incident) => i.tracking && !i.tracking.stoppedAt && Date.parse(i.tracking.expiresAt) > Date.now() && isActive(i);
function Avatar({ user, small = false }: { user: Member; small?: boolean }) {
  return <span className={`avatar ${small ? 'small' : ''} ${user.role === 'porter' ? 'porter' : ''}`}>{user.role === 'porter' ? <DoorOpen size={small ? 15 : 19} /> : initials(user.name)}</span>;
}
function Brand() { return <div className="brand"><span className="brand-mark"><House size={23} strokeWidth={1.8} /></span><span>MiBarrio<span className="brand-dot">.</span></span></div>; }

type Config = { demo: boolean; name: string; pinResetReady?: boolean };
function Login({ onLogin }: { onLogin: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [accounts, setAccounts] = useState<Member[]>([]);
  const [email, setEmail] = useState(''); const [emailConfirmation, setEmailConfirmation] = useState(''); const [pin, setPin] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [showPin, setShowPin] = useState(false), [forgot, setForgot] = useState(false);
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
      if (token) history.replaceState(history.state, '', '/app');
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
      {forgot ? <ForgotPin email={email} onDone={onLogin} onCancel={() => setForgot(false)} /> : token && !invite ? <p className="notice">{error || 'Comprobando invitación…'}</p> : <form onSubmit={submit}>
        <label>Correo electrónico<input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@email.com" required maxLength={254} /></label>
        {token && <label>Reingresá tu correo<input type="email" name="emailConfirmation" autoComplete="off" autoCapitalize="none" spellCheck={false} value={emailConfirmation} onChange={e => setEmailConfirmation(e.target.value)} placeholder="Escribí nuevamente tu correo" required maxLength={254} /></label>}
        <label>{token ? 'Elegí tu PIN' : 'PIN de acceso'}<input type={showPin ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete={token ? 'new-password' : 'current-password'} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="• • • •" required /></label>
        <button type="button" className="text-button pin-visibility" aria-pressed={showPin} onClick={() => setShowPin(!showPin)}>{showPin ? 'Ocultar PIN' : 'Mostrar PIN'}</button>
        {error && <p role="alert" className="error-text">{error}</p>}<button className="button primary full" disabled={busy || (token !== null && !invite)}>{busy ? 'Un momento…' : token ? 'Crear mi cuenta' : 'Ingresar'}<ArrowRight size={18} /></button>
      </form>}
      {token && <p className="muted">Los avisos por correo quedan activados al crear tu cuenta. Podés desactivarlos en Cuenta.</p>}
      <p className="login-help"><ShieldCheck size={16} /> Solo vecinos aprobados.</p>{!token && !forgot && (config?.pinResetReady ? <button type="button" className="text-button forgot-pin" onClick={() => { setForgot(true); setError(''); }}>Olvidé mi PIN</button> : <p className="login-help">¿Olvidaste tu PIN? Pedile uno nuevo a la administración de MiBarrio.</p>)}
      {config?.demo && <div className="demo-accounts"><span className="eyebrow">EXPLORÁ EL PILOTO LOCAL</span><p>Demo · Sin avisos reales.</p><div className="demo-grid">{accounts.map(a => <button key={a.id} onClick={() => void demoLogin(a.id)} disabled={busy}><Avatar user={a} small /><span>{a.name.split(' · ')[0]}<small>{roleLabel(a)}</small></span><ChevronRight size={15} /></button>)}</div></div>}
    </div></div></div>;
}
function Neighborhood() {
  return <svg className="neighborhood" viewBox="0 0 440 200" role="img" aria-label="Ilustración de las casas de una comunidad"><path d="M5 177h430M36 158V94l51-36 51 36v64M52 158v-54h70v54M182 158V75l56-41 57 41v83M199 158V86h78v72M332 158V99l40-29 40 29v59" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M72 177v-51h29v51M222 177v-55h32v55M357 177v-46h26v46" fill="#d5e8ac" /><path d="M15 178v-34m0-22c-29 31 29 31 0 0M154 178v-28m0-26c-33 34 33 34 0 0M315 178v-37m0-27c-35 36 35 36 0 0M429 178v-23" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="345" cy="32" r="14" fill="#d5e8ac" /></svg>;
}

type Tab = 'home' | 'activity' | 'visits' | 'neighbors' | 'account' | 'sirens' | 'admin' | 'setup' | 'notifications' | 'news';
// The four bottom tabs. Every other screen is opened on top of the screen it came from.
const bottomTabs: Tab[] = ['home', 'activity', 'news', 'visits', 'account'];
const screenNames: Record<Tab, string> = { home: 'Inicio', activity: 'Alertas', visits: 'Visitas', account: 'Cuenta', neighbors: 'Mis vecinos', sirens: 'Mi sirena', admin: 'Administración', setup: 'Barrio y casas', notifications: 'Notificaciones', news: 'Novedades' };
type Dialog = { kind: 'alert' | 'house' | 'contacts' | 'siren' | 'invite' | 'incident' | 'pin'; id?: string } | null;
export function App() {
  useEffect(() => { void otaAppReady().catch(() => {}); }, []);
  const readEnrollment = () => new URLSearchParams(location.hash.slice(1)).get('alta');
  const [enrollment, setEnrollment] = useState(readEnrollment);
  // Guest links are /pase/<token> (so WhatsApp can preview the QR); older ones used /#visita=<token>.
  const readPass = () => /^\/pase\/([A-Za-z0-9_-]{43})\/?$/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.hash.slice(1)).get('visita');
  const [token, setToken] = useState(readPass);
  const readScan = () => visitToken(new URLSearchParams(location.hash.slice(1)).get('pase') ?? '');
  const [scanToken, setScanToken] = useState(readScan);
  useEffect(() => { const update = () => { setToken(readPass()); setScanToken(readScan()); setEnrollment(readEnrollment()); }; window.addEventListener('hashchange', update); window.addEventListener('popstate', update); return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update); }; }, []);
  if (enrollment !== null) return <Enrollment key={enrollment} token={enrollment} onDone={() => { history.replaceState(history.state, '', '/app'); window.dispatchEvent(new PopStateEvent('popstate')); }} />;
  if (token !== null) return <GuestVisitPass key={token} token={token} />;
  const privateRoute = Capacitor.isNativePlatform() || /^\/app\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('invitation');
  return privateRoute ? <MemberApp scanToken={scanToken} /> : <PublicSite />;
}

function MemberApp({ scanToken }: { scanToken: string | null }) {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true); const [online, setOnline] = useState(true);
  // Screens form a stack with Inicio at the bottom, so back always returns to where the neighbor came from.
  const [stack, setStack] = useState<Tab[]>(['home']); const [dialog, setDialog] = useState<Dialog>(null);
  const tab = stack[stack.length - 1];
  // Direct jumps (deep links, account switch) keep Inicio underneath.
  const setTab = useCallback((next: Tab) => setStack(next === 'home' ? ['home'] : ['home', next]), []);
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [newsKind,setNewsKind] = useState<'porter'|'community'|'report'>('porter');
  const [newsForm, setNewsForm] = useState(0), [newsCategory, setNewsCategory] = useState<string | undefined>();
  // Shortcuts that open Novedades with the form ready (portería: avisar a una casa, llegó alguien sin pase).
  const openNewsForm = (kind: 'porter' | 'community' | 'report', category?: string) => { setNewsKind(kind); setNewsCategory(category); setNewsForm(n => n + 1); changeTab('news'); };
  const [trackingId, setTrackingId] = useState<string | null>(null);
  // Never auto-apply an update while this phone is sharing its location live.
  useEffect(() => { setOtaBlocker(() => trackingId !== null); }, [trackingId]);
  const [clock, setClock] = useState(Date.now());
  const lastRequest = useRef<{ key: string; body: unknown; fingerprint: string } | null>(null);
  const refreshing = useRef(false);
  const previousUser = useRef<string | null>(null);
  const scanHandled = useCallback(() => { history.replaceState(history.state, '', '/app'); window.dispatchEvent(new PopStateEvent('popstate')); }, []);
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
  useEffect(() => {
    const show = (event: Event) => { const { title, body } = (event as CustomEvent<{ title: string; body: string }>).detail; setMessage(`🔔 ${title}${body ? ` · ${body}` : ''}`); };
    window.addEventListener('mibarrio-push-visible', show); return () => window.removeEventListener('mibarrio-push-visible', show);
  }, []);
  useEffect(() => { const update = () => void refresh(); window.addEventListener('mibarrio-push', update); window.addEventListener('mibarrio-open-notification', update); return () => { window.removeEventListener('mibarrio-push', update); window.removeEventListener('mibarrio-open-notification', update); }; }, [refresh]);
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(location.search), incidentId = params.get('incident'), section = params.get('section');
    if (incidentId && data.incidents.some(i => i.id === incidentId)) { setTab('activity'); setDialog({ kind: 'incident', id: incidentId }); history.replaceState(history.state, '', '/app'); }
    else if (section && ['news-porter','news-community','news-report'].includes(section)) { setNewsKind(section.slice(5) as 'porter'|'community'|'report'); setTab('news'); history.replaceState(history.state, '', '/app'); }
    else if (section === 'visits' || section === 'notifications' || section === 'news') { setTab(section); history.replaceState(history.state, '', '/app'); }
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
  // One back rule for the Android back button, the browser/iPhone back gesture and the on-screen back bar:
  // close the open sheet, else return to the previous screen, else (on Inicio) leave the app running.
  // An incoming alarm is not a sheet, so back never dismisses it.
  const navState = useRef({ stack, dialog }); navState.current = { stack, dialog };
  const goBack = useCallback((): 'sheet' | 'screen' | 'root' => {
    const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
    if (open) { open.dispatchEvent(new Event('cancel', { cancelable: true })); return 'sheet'; }
    if (navState.current.stack.length > 1) { setStack(s => s.length > 1 ? s.slice(0, -1) : s); window.scrollTo({ top: 0 }); return 'screen'; }
    return 'root';
  }, []);
  // Browsers only offer "back" through history: keep one guard entry while not on Inicio.
  useEffect(() => {
    if (stack.length === 1 && !dialog) return;
    if (!history.state?.mbGuard) history.pushState({ ...(history.state ?? {}), mbGuard: true }, '');
  }, [stack.length, dialog]);
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      // Synthetic popstate events come from link and notification handlers, not from a back gesture.
      if (!event.isTrusted || event.state?.mbGuard) return;
      const before = navState.current.stack.length, result = goBack();
      if (result !== 'root' && (result === 'screen' ? before - 1 : before) > 1) history.pushState({ ...(history.state ?? {}), mbGuard: true }, '');
    };
    const onRequest = () => { goBack(); };
    window.addEventListener('popstate', onPop); window.addEventListener('mibarrio-back', onRequest);
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('mibarrio-back', onRequest); };
  }, [goBack]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    // On Inicio, back sends MiBarrio to the background instead of closing it, so alarms keep arriving.
    const handle = NativeApp.addListener('backButton', () => { if (goBack() === 'root') void NativeApp.minimizeApp().catch(() => {}); });
    return () => { void handle.then(h => h.remove()); };
  }, [goBack]);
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
      // A silent panic stays on the screen it came from: no red detail sheet for an onlooker to see.
      setDialog(kind === 'panic' && silentPanic() ? null : { kind: 'incident', id: created.id }); await refresh();
      // The silent bar already says it was sent; any extra text on screen would only draw attention.
      if (!(kind === 'panic' && silentPanic())) setMessage(data?.config.pushReady ? 'Aviso enviado. Abajo vas a ver quién se enteró.' : 'Aviso registrado. Modo prueba: no llega a los celulares.');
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
    { id: 'activity', label: 'Alertas', icon: <Bell size={23} /> },
    { id: 'news', label: 'Novedades', icon: <Mail size={23} /> },
    { id: 'visits', label: 'Visitas', icon: <DoorOpen size={23} /> },
    { id: 'account', label: 'Cuenta', icon: <UserRound size={23} /> },
  ];
  if (user.role === 'manager') nav.splice(nav.findIndex(n => n.id === 'visits'), 1);
  const changeTab = (next: Tab) => { if (bottomTabs.includes(next)) setTab(next); else setStack(s => s[s.length - 1] === next ? s : [...s, next]); window.scrollTo({ top: 0 }); };
  const section = [...stack].reverse().find(t => bottomTabs.includes(t)) ?? 'home';
  const previous = stack.length > 1 ? stack[stack.length - 2] : null;
  return <FeedbackContext.Provider value={message}><div className="app-shell app-mobile">
    <IncomingAlarm incidents={data.incidents} userId={user.id} busy={busy || !online} onOpen={id => setDialog({ kind: 'incident', id })} onAck={id => void perform(() => api(`/incidents/${id}/ack`, 'POST'))} />
    <div className="workspace"><header className="topbar"><Brand />{/* Only the problem is worth the space: the pill appears when the connection drops. */}<div role="status" aria-live="polite">{!online && <div className="connection offline" aria-label="Sin conexión"><WifiOff size={18} /><span>Sin conexión</span></div>}</div></header>
      <main className={`main-content ${tab === 'home' ? 'home-content' : ''}`}>
        {(data.config.demo || !data.config.pushReady) && <div className="trial-label">Modo prueba · no llega a los celulares</div>}
        {!online && <div className="info-card tone-red offline-notice" role="status"><span className="tile-icon"><WifiOff size={24} /></span><div><strong>Sin conexión</strong><span>No se pueden enviar avisos. Ante una emergencia, llamá al 911.</span><button className="button subtle" onClick={() => void refresh()}>Reintentar</button></div></div>}
        {previous && !bottomTabs.includes(tab) && <button className="back-bar" onClick={() => { goBack(); }} aria-label={`Volver a ${screenNames[previous]}`}><ArrowLeft size={24} />{screenNames[previous]}</button>}
        {tab !== 'account' && <AndroidUpdates account={false} />}
        {message && <div className="feedback" role="status"><span>{message}</span><button className="icon-button" aria-label="Cerrar mensaje" onClick={() => setMessage('')}><X size={20} /></button></div>}
        {tab === 'home' && <section className="panic-home" aria-label="Pedir ayuda">
          <div className="home-identity"><h1>{user.role === 'porter' ? 'Portería' : user.role === 'manager' ? 'Administración' : `Hola, ${user.name.split(' ')[0]}`}</h1><span className="chip">{roleLabel(user)}</span></div>
          {data.config.pushReady && !optedIn(user.id) && <button className="action-tile tone-blue push-enable-home" onClick={() => changeTab('notifications')}><span className="tile-icon"><Bell size={26} /></span><span><strong>Activar avisos</strong><small>Para recibirlos con la app cerrada</small></span><ChevronRight size={24} /></button>}
          <PanicButton disabled={busy || !online} onFire={() => void emit('panic', [], '', user.role !== 'porter', false)} />
          <SilentToggle />
          {/* With no confirmation sheet any more, 911 lives on Inicio next to the button it is often confused with. */}
          <div className="home-911"><EmergencyCall /></div>
          {active.length > 0 && <button className="action-tile tone-amber home-active" onClick={() => changeTab('activity')}><span className="tile-icon"><Bell size={26} /></span><span><strong>{active.length} {active.length === 1 ? 'alerta activa' : 'alertas activas'}</strong><small>Tocá para verlas</small></span><ChevronRight size={24} /></button>}
          {user.role === 'manager' && <div className="home-actions"><button className="action-tile tone-amber" onClick={() => { setNewsKind('report'); changeTab('news'); }}><span className="tile-icon"><Newspaper size={26} /></span><span><strong>Problemas del barrio</strong><small>Tickets de los vecinos</small></span><ChevronRight size={24} /></button><button className="action-tile tone-blue" onClick={() => { setNewsKind('community'); changeTab('news'); }}><span className="tile-icon"><Bell size={26} /></span><span><strong>Publicar un aviso</strong><small>Llega a todo el barrio, sin alarma</small></span><ChevronRight size={24} /></button></div>}
          {user.role !== 'manager' && <div className="home-actions">
            <button className={`action-tile ${user.role === 'porter' ? 'tone-red' : 'tone-amber'}`} disabled={busy || !online} onClick={() => setDialog({ kind: 'alert' })}>
              <span className="tile-icon">{user.role === 'porter' ? <SirenIcon size={26} /> : <Bell size={26} />}</span><span><strong>{user.role === 'porter' ? 'Alarma al barrio' : 'Alerta privada'}</strong><small>{user.role === 'porter' ? 'Suena en todos los celulares' : 'Vos elegís quién la recibe'}</small></span><ChevronRight size={24} />
            </button>
            {user.role === 'porter' && <button className="action-tile tone-blue" disabled={busy || !online} onClick={() => openNewsForm('porter')}><span className="tile-icon"><Mail size={26} /></span><span><strong>Avisar a una casa</strong><small>Paquetes y mensajes, sin alarma</small></span><ChevronRight size={24} /></button>}
            {user.role === 'porter' && <button className="action-tile tone-violet" disabled={busy || !online} onClick={() => openNewsForm('porter', WAITING)}><span className="tile-icon"><DoorOpen size={26} /></span><span><strong>Llegó alguien sin pase</strong><small>La casa responde si lo deja pasar</small></span><ChevronRight size={24} /></button>}
            {!staffWithoutHouse(user) && <button className="action-tile tone-violet" disabled={busy || !online} onClick={() => setDialog({ kind: 'house' })}><span className="tile-icon"><House size={26} /></span><span><strong>Mi casa</strong><small>Solo quienes viven con vos</small></span><ChevronRight size={24} /></button>}
          </div>}
        </section>}
        {tab === 'account' && <><h1 className="screen-title">Mi cuenta</h1>
          <section className="profile-card"><Avatar user={user} /><div><strong>{user.name}</strong><span className="chip">{roleLabel(user)}</span></div></section>
          <nav className="menu-list" aria-label="Opciones de mi cuenta">
            <MenuLink tone="blue" icon={<Bell size={24} />} label="Notificaciones" onClick={() => changeTab('notifications')} />
            <MenuLink tone="amber" icon={<Users size={24} />} label={staffWithoutHouse(user) ? 'Vecinos' : 'Vecinos y contactos'} onClick={() => changeTab('neighbors')} />
            <MenuLink tone="green" icon={<KeyRound size={24} />} label="Cambiar mi PIN" onClick={() => setDialog({ kind: 'pin' })} />
            {/* Home sirens are not connected yet: the screen stays hidden until the hardware exists. */}
            {data.config.hardwareReady && !staffWithoutHouse(user) && <MenuLink tone="red" icon={<Radio size={24} />} label="Mi sirena" onClick={() => changeTab('sirens')} />}
            <MenuLink tone="blue" icon={<CircleHelp size={24} />} label="Ayuda y tutoriales" onClick={() => window.open(tutorialsUrl, '_blank', 'noopener,noreferrer')} />
          </nav>
          {user.role === 'admin' && <><h2 className="group-title">Gestión de MiBarrio</h2><nav className="menu-list" aria-label="Gestión de MiBarrio">
            <MenuLink tone="violet" icon={<House size={24} />} label="Barrio y casas" onClick={() => changeTab('setup')} />
            <MenuLink tone="violet" icon={<ShieldCheck size={24} />} label="Administración" onClick={() => changeTab('admin')} />
          </nav></>}
          <AndroidUpdates account />
          <nav className="menu-list" aria-label="Sesión"><MenuLink tone="grey" icon={<LogOut size={24} />} label="Cerrar sesión" disabled={busy} chevron={false} onClick={() => confirm('¿Cerrar sesión? Mientras no vuelvas a entrar, este celular no recibe las alarmas del barrio.') && void perform(async () => { await api('/logout', 'POST'); setData(null); setDialog(null); setTrackingId(null); setTab('home'); })} /></nav></>}
        {tab === 'visits' && <VisitsPanel key={user.id} user={user} onUpdated={refresh} scanToken={scanToken} onScanHandled={scanHandled} onWalkIn={user.role === 'porter' ? () => openNewsForm('porter', WAITING) : undefined} />}
        {tab === 'news' && <NeighborhoodNews key={`${user.id}-${newsForm}`} data={data} initialKind={newsKind} openForm={newsForm > 0} initialCategory={newsCategory} onRead={refresh} />}
        {tab === 'notifications' && <NotificationSettings userId={user.id} />}
        {tab === 'setup' && user.role === 'admin' && <NeighborhoodSetup data={data} onSaved={refresh} />}
        {tab === 'activity' && <><h1 className="screen-title">Alertas</h1>
          {!data.incidents.length ? <div className="empty-state surface"><Bell size={36} /><h3>Todo tranquilo</h3><p>Acá vas a ver los pánicos y las alertas de los vecinos.</p></div> : <>
            {active.length > 0 && <><h2 className="group-title">Activas · {active.length}</h2><div className="incident-list">{active.map(i => <IncidentRow key={i.id} incident={i} onClick={() => setDialog({ kind: 'incident', id: i.id })} />)}</div></>}
            {data.incidents.some(i => !isActive(i)) && <><h2 className="group-title">Terminadas</h2><div className="incident-list">{data.incidents.filter(i => !isActive(i)).map(i => <IncidentRow key={i.id} incident={i} onClick={() => setDialog({ kind: 'incident', id: i.id })} />)}</div></>}
          </>}</>}
        {tab === 'neighbors' && <><PageHeading title="Mis vecinos" description={user.role === 'porter' ? 'Tus avisos llegan a todo el barrio.' : 'Marcá a tus vecinos de confianza.'} /><div className="section-heading neighbors-heading"><span className="chip">{data.members.filter(m => m.id !== user.id).length} vecinos activos</span>{!staffWithoutHouse(user) && <button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'contacts' })}>Editar contactos<Plus size={17} /></button>}</div>{data.houses.length > 0 && <details className="neighborhood-map"><summary>Casas del barrio · {data.houses.length}</summary><HouseMap houses={data.houses} onSelect={h => { const url = houseMapUrl(h); if (url) window.open(url, '_blank', 'noopener,noreferrer'); }} /></details>}<div className="neighbor-grid">{data.members.filter(m => m.id !== user.id).map(m => <div className="surface neighbor-card" key={m.id}><Avatar user={m} /><div><h3>{m.name}</h3><p>{roleLabel(m)}</p>{data.contacts.includes(m.id) && <span className="trust-label"><Check size={13} />En tu círculo</span>}{m.role === 'porter' && <small>No es servicio de seguridad.</small>}</div></div>)}</div></>}
        {tab === 'sirens' && <><PageHeading title="Mi sirena" description="Opcional. Cada casa decide si participa." /><div className="info-card tone-amber"><span className="tile-icon"><Radio size={24} /></span><div><strong>Todavía no se conectan</strong><span>Podés guardar tu equipo. La conexión llega más adelante.</span></div></div><button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'siren' })}><Plus size={18} />Registrar equipo</button><div className="siren-list">{data.sirens.map(s => <SirenCard key={s.id} siren={s} busy={busy || !online} onToggle={() => void perform(() => api(`/sirens/${s.id}`, 'PATCH', { communityOptIn: !s.communityOptIn }))} onRemove={() => void perform(() => api(`/sirens/${s.id}`, 'DELETE'))} />)}{!data.sirens.length && <div className="surface empty-state"><Radio size={34} /><h3>Sin equipos</h3><p>La sirena es opcional.</p></div>}</div></>}
        {tab === 'admin' && user.role === 'admin' && <><PageHeading title="Administración" description="Altas, cuentas y copias de seguridad." /><BackupStatus /><EnrollmentAdmin houses={data.houses} onUpdated={refresh} /><button className="button primary" disabled={!online} onClick={() => setDialog({ kind: 'invite' })}><Plus size={18} />Crear invitación</button><MemberAdmin members={data.members} houses={data.houses} userId={user.id} disabled={busy || !online} perform={perform} onSaved={refresh} /></>}

      </main>
    </div>
    <nav className="bottom-tabs" aria-label="Navegación principal">{nav.map(n => <button key={n.id} className={(section === n.id) ? 'selected' : ''} aria-current={(section === n.id) ? 'page' : undefined} onClick={() => changeTab(n.id)}><span className="tab-icon">{n.icon}{((n.id === 'activity' && active.length > 0) || (n.id === 'visits' && data.pendingVisits > 0) || (n.id === 'news' && data.unreadNotices > 0)) && <span className="tab-badge">{n.id === 'visits' ? data.pendingVisits : n.id === 'news' ? data.unreadNotices : active.length}</span>}</span><span>{n.label}</span></button>)}</nav>
    {dialog?.kind === 'alert' || dialog?.kind === 'house' ? <EmitDialog audience={dialog.kind === 'house' ? 'house' : 'private'} data={data} busy={busy} onClose={() => { if (!busy) setDialog(null); }} onEmit={emit} onInvite={() => { setDialog(null); window.open(`${tutorialsUrl}/empezar`, '_blank', 'noopener,noreferrer'); }} /> : null}
    {dialog?.kind === 'pin' && <Modal title="Cambiar mi PIN" onClose={() => setDialog(null)}><ChangePinForm onDone={() => { setDialog(null); setMessage('Listo: tu PIN nuevo ya funciona.'); }} /></Modal>}
    {dialog?.kind === 'contacts' && !staffWithoutHouse(user) && <ContactsDialog data={data} busy={busy} onClose={() => setDialog(null)} onSave={async ids => { if (await perform(() => api('/contacts', 'PUT', { ids }), 'Tu círculo se actualizó.')) setDialog(null); }} />}
    {dialog?.kind === 'siren' && <SirenDialog busy={busy} onClose={() => setDialog(null)} onSave={async (label, model) => { if (await perform(() => api('/sirens', 'POST', { label, model }), 'Equipo registrado. Falta validar y conectar el hardware.')) setDialog(null); }} />}
    {dialog?.kind === 'invite' && <InviteDialog houses={data.houses} busy={busy} onClose={() => setDialog(null)} create={body => api<{ token: string; expiresAt: string }>('/admin/invitations', 'POST', body)} />}
    {dialog?.kind === 'incident' && current && <Modal title={incidentLabel(current)} onClose={() => setDialog(null)}><IncidentDetail key={user.id + current.id} onUpdated={refresh} houses={data.houses} center={data.config.mapCenter} house={data.houses.find(h => h.code === current.creator.house)} incident={current} user={user} busy={busy || !online} clock={clock} trackingId={trackingId} onAction={action => void perform(async () => { await api(`/incidents/${current.id}/${action}`, 'POST'); if (['tracking/stop', 'resolve', 'cancel'].includes(action)) setTrackingId(null); })} onPosition={() => void sharePosition(current.id)} onStartTracking={() => void perform(async () => { await api(`/incidents/${current.id}/tracking`, 'POST', { consent: true }); setTrackingId(current.id); })} onResume={() => setTrackingId(current.id)} /></Modal>}
  </div></FeedbackContext.Provider>;
}

function PageHeading({ title, description }: { title: string; description?: string }) { return <section className="page-heading"><h1>{title}</h1>{description && <p>{description}</p>}</section>; }
type Tone = 'red' | 'amber' | 'blue' | 'green' | 'violet' | 'grey';
// Each color always means the same thing: red panic, amber alert, violet house, green finished, blue information.
const incidentTone = (i: Incident): Tone => !isActive(i) ? 'green' : i.kind === 'panic' ? 'red' : i.audience === 'house' ? 'violet' : 'amber';
function MenuLink({ tone, icon, label, onClick, disabled = false, chevron = true }: { tone: Tone; icon: ReactNode; label: string; onClick: () => void; disabled?: boolean; chevron?: boolean }) {
  return <button className={`menu-link tone-${tone}`} disabled={disabled} onClick={onClick}><span className="tile-icon">{icon}</span><span>{label}</span>{chevron && <ChevronRight size={24} />}</button>;
}
function IncidentRow({ incident: i, onClick }: { incident: Incident; onClick: () => void }) {
  return <button className={`incident-row tone-${incidentTone(i)}`} onClick={onClick}><span className="tile-icon">{i.kind === 'panic' ? <SirenIcon size={24} /> : i.audience === 'house' ? <House size={24} /> : <Bell size={24} />}</span><span><strong>{incidentLabel(i)}</strong><small>{i.creator.name} · {dateLabel(i.createdAt)}</small><span className="status-chip">{statusLabel[i.status]}</span></span><ChevronRight size={22} /></button>;
}
function MemberChoices({ members, selected, onChange }: { members: Member[]; selected: string[]; onChange: (s: string[]) => void }) {
  return <div className="member-choices">{members.map(m => <label className={`member-choice ${selected.includes(m.id) ? 'chosen' : ''}`} key={m.id}><Avatar user={m} /><span><strong>{m.name}</strong><small>{roleLabel(m)}</small></span><input type="checkbox" checked={selected.includes(m.id)} onChange={e => onChange(e.target.checked ? [...selected, m.id] : selected.filter(id => id !== m.id))} /></label>)}</div>;
}
function ContactsDialog({ data, busy, onSave, onClose }: { data: Bootstrap; busy: boolean; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [selected, setSelected] = useState(data.contacts.filter(id => data.members.some(m => m.id === id)));
  return <Modal title="Mis contactos" onClose={onClose}><p className="sheet-lead">Se marcan solos en tus próximas alertas.</p><MemberChoices members={data.members.filter(m => m.id !== data.user.id)} selected={selected} onChange={setSelected} /><button className="button primary full" disabled={busy} onClick={() => onSave(selected)}>{busy ? 'Guardando…' : `Guardar ${selected.length} contactos`}<Check size={18} /></button></Modal>;
}
// Private alert, house alert, or portería's alarm to the whole neighborhood. Panic does not use it: it fires from the hold button.
function EmitDialog({ audience = 'private', data, busy, onClose, onEmit, onInvite }: { audience?: 'private' | 'house'; data: Bootstrap; busy: boolean; onClose: () => void; onEmit: (kind: IncidentKind, recipients: string[], note: string, gps: boolean, track: boolean, audience?: 'private' | 'house') => void; onInvite: () => void }) {
  const [selected, setSelected] = useState(data.contacts.filter(id => data.members.some(m => m.id === id)));
  const community = data.user.role === 'porter';
  const household = !community && audience === 'house';
  const houseMembers = data.members.filter(m => m.id !== data.user.id && !staffWithoutHouse(m) && m.house === data.user.house);
  const [note, setNote] = useState(''); const [gps, setGps] = useState(data.user.role !== 'porter'); const [track, setTrack] = useState(false);
  const others = data.members.filter(m => m.id !== data.user.id).length;
  const tone: Tone = community ? 'red' : household ? 'violet' : 'amber';
  const ready = community || (household ? houseMembers.length > 0 : selected.length > 0);
  const title = community ? 'Alarma al barrio' : household ? 'Avisar a mi casa' : 'Enviar alerta';
  // Nobody else in the house yet: explain how to add them instead of a form that cannot be sent.
  if (household && !houseMembers.length) return <Modal title={title} onClose={onClose}>
    <div className="empty-state surface"><House size={36} /><h3>Todavía estás solo en tu casa</h3><p>Cuando alguien de tu familia se sume con el enlace del barrio, vas a poder avisarle desde acá.</p></div>
    <button className="button primary full" onClick={onInvite}>Cómo se suma mi familia<ArrowRight size={18} /></button>
  </Modal>;
  return <Modal title={title} onClose={onClose}>
    <div className={`info-card reach-card tone-${tone}`}><span className="tile-icon">{community ? <SirenIcon size={28} /> : household ? <House size={28} /> : <Bell size={28} />}</span><div>
      <strong>{community ? `Suena en ${others} ${others === 1 ? 'celular' : 'celulares'}` : household ? 'Llega a tu casa' : 'Vos elegís quién recibe'}</strong>
      <span>{community ? 'Es una alarma: usala solo por algo urgente. Para paquetes o avisos sin alarma, usá Novedades.' : household ? houseMembers.map(m => m.name).join(', ') : 'Marcá abajo a quién avisar.'}</span>
    </div></div>
    {!community && !household && <><h3 className="field-title">¿A quién avisás?</h3><MemberChoices members={data.members.filter(m => m.id !== data.user.id)} selected={selected} onChange={setSelected} /></>}
    <label className="field">Mensaje opcional<textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Ejemplo: entraron al patio" /></label>
    <h3 className="field-title">Ubicación</h3>
    <label className="check-option toggle-tile tone-blue"><span className="tile-icon"><MapPin size={24} /></span><span><strong>Compartir ubicación</strong><small>Solo la ven quienes reciben</small></span><input type="checkbox" checked={gps} onChange={e => { setGps(e.target.checked); if (!e.target.checked) setTrack(false); }} /></label>
    <label className="check-option toggle-tile tone-blue"><span className="tile-icon"><Navigation size={24} /></span><span><strong>Seguir ubicación · 1 hora</strong><small>Con la app abierta. Podés pararlo.</small></span><input type="checkbox" checked={track} disabled={!gps} onChange={e => setTrack(e.target.checked)} /></label>
    {!data.config.pushReady && <p className="trial-label">Modo prueba · no llega a los celulares</p>}
    <div className="sheet-actions"><button className={`button full big ${community ? 'panic' : 'primary'}`} disabled={busy || !ready} onClick={() => onEmit('alert', community || household ? [] : selected, note, gps, track, audience)}>{busy ? 'Enviando…' : community ? 'Hacer sonar en todo el barrio' : household ? 'Enviar a mi casa' : `Enviar a ${selected.length} contactos`}<ArrowRight size={22} /></button></div>
  </Modal>;
}
// Under threat the sender's phone stays quiet by default. The choice lives on Inicio, under the button it affects.
function SilentToggle() {
  const [quiet, setQuiet] = useState(silentPanic);
  return <label className="silent-toggle"><input type="checkbox" checked={quiet} onChange={e => { setQuiet(e.target.checked); setSilentPanic(e.target.checked); }} /><VolumeX size={18} /><span>Pánico silencioso en este celular</span></label>;
}
const actionLabels: Record<string, string> = { audio_added: 'Envió un audio', created: 'Registró el incidente', acknowledged: 'Se enteró', claimed: 'Va para allá', released: 'Liberó el caso', resolved: 'Resolvió el incidente', cancelled: 'Canceló el incidente', position_shared: 'Compartió su ubicación', tracking_started: 'Inició el seguimiento', tracking_stopped: 'Detuvo el seguimiento' };
function IncidentDetail({ onUpdated, houses, center, house, incident: i, user, busy, clock, trackingId, onAction, onPosition, onStartTracking, onResume }: { onUpdated: () => Promise<unknown>; houses: HouseRecord[]; center: { lat: number; lng: number }; house?: HouseRecord; incident: Incident; user: Member; busy: boolean; clock: number; trackingId: string | null; onAction: (s: string) => void; onPosition: () => void; onStartTracking: () => void; onResume: () => void }) {
  const own = i.creator.id === user.id;
  const live = trackingLive(i);
  const age = i.position ? Math.max(0, Math.floor((clock - Date.parse(i.position.measuredAt)) / 1000)) : 0;
  const tone = incidentTone(i);
  return <><div className={`info-card status-banner tone-${tone}`}><span className="tile-icon">{i.kind === 'panic' ? <SirenIcon size={28} /> : i.audience === 'house' ? <House size={28} /> : <Bell size={28} />}</span><div><strong>{statusLabel[i.status]}</strong><span>{own ? 'Tu aviso' : i.creator.name} · {roleLabel(i.creator)}</span><span>{dateLabel(i.createdAt)}</span></div></div>
    {/* Whoever goes to help needs where first: the house and a route, before any other detail. */}
    {isActive(i) && !own && <WhereCard incident={i} house={house} />}
    {i.note && <blockquote className="incident-note">{i.note}</blockquote>}
    {isActive(i) && !own && <div className="sheet-buttons">{!i.acknowledgedBy.includes(user.id) && <button className="button primary full big" disabled={busy} onClick={() => onAction('ack')}><Check size={22} />Me enteré</button>}{!staffWithoutHouse(user) && i.status === 'open' && <button className="button help full big" disabled={busy} onClick={() => onAction('claim')}><HandHeart size={22} />Voy para allá</button>}</div>}
    {i.kind === 'panic' && <EmergencyCall />}
    {i.claimedBy && <div className="info-card tone-green"><span className="tile-icon"><HandHeart size={24} /></span><div><strong>{i.claimedBy.id === user.id ? 'Avisaste que vas para allá' : `${i.claimedBy.name} va para allá`}</strong><span>Es un vecino, no un servicio profesional.</span></div></div>}
    <div className="stat-row"><div className="stat-tile tone-green"><strong>{i.acknowledgedBy.length}<small> de {i.recipients.length}</small></strong><span>se enteraron</span></div></div>
    <IncidentAudio incident={i} own={own} disabled={busy} onUpdated={onUpdated} />
    <section className="location-box tone-blue"><div className="section-heading"><h3><MapPin size={22} />Ubicación</h3>{live && <span className="live-pill">EN VIVO</span>}</div>
      {(i.position || (house?.lat != null && house.lng != null)) && <IncidentLocationMap houses={houses} house={house} position={i.position} stale={age >= 60} live={Boolean(live)} center={center} />}
      {i.position ? <><p className="location-summary"><strong>{live && age < 60 ? 'Siguiendo su ubicación' : 'Última ubicación enviada'}</strong><span>Hace {age < 60 ? `${age} s` : `${Math.floor(age / 60)} min`} · precisión {Math.round(i.position.accuracy)} m</span></p>{age >= 60 && <p className="warning-text">{live ? 'Sin datos nuevos. ' : ''}Puede no ser la ubicación actual.</p>}<a className="button subtle full" href={`https://www.google.com/maps/search/?api=1&query=${i.position.lat},${i.position.lng}`} target="_blank" rel="noreferrer">Abrir en Maps<ArrowRight size={18} /></a></> : <p>{house?.lat != null ? `Se ve la casa ${house.code}, no dónde está la persona.` : 'No compartió ubicación.'}</p>}
      {i.tracking && <p className="tracking-label"><Clock3 size={18} />{live ? `Termina en ${Math.max(0, Math.ceil((Date.parse(i.tracking.expiresAt) - clock) / 60000))} min` : 'La sesión de ubicación terminó'}</p>}
      {own && isActive(i) && <div className="detail-actions"><button className="button subtle" disabled={busy} onClick={onPosition}><MapPin size={18} />Enviar mi ubicación</button>{!i.tracking && <button className="button subtle" disabled={busy} onClick={() => { if (confirm('¿Compartir tu ubicación durante 1 hora? Solo funciona con la app abierta.')) onStartTracking(); }}>Seguir 1 hora</button>}{live && <><button className="button subtle" disabled={busy} onClick={() => onAction('tracking/stop')}>Dejar de compartir</button>{trackingId !== i.id && <button className="button primary" disabled={busy} onClick={onResume}>Retomar en este dispositivo</button>}</>}</div>}
      {house && houseMapUrl(house) && <a className="text-button" href={houseMapUrl(house)!} target="_blank" rel="noreferrer">Ver {house.label} en Google Maps</a>}
    </section>
    {isActive(i) && (own || i.claimedBy?.id === user.id) && <div className="detail-actions">{i.claimedBy?.id === user.id && <button className="button subtle" disabled={busy} onClick={() => onAction('release')}>Ya no puedo ayudar</button>}<button className="button primary" disabled={busy} onClick={() => { if (confirm('¿Marcar como resuelto? Se detendrá el seguimiento.')) onAction('resolve'); }}><Check size={20} />Marcar resuelto</button>{own && <button className="button subtle danger-text" disabled={busy} onClick={() => { if (confirm('¿Cancelar el aviso? El registro se conserva.')) onAction('cancel'); }}>Lo activé por error</button>}</div>}
    {staffWithoutHouse(user) && <p className="muted small-note">{user.role === 'porter' ? 'Portería' : 'La administración del barrio'} avisa que se enteró. No es servicio de seguridad.</p>}
    <details className="detail-history"><summary>Quiénes recibieron e historial</summary><p className="muted">{i.recipients.map(r => r.name).join(' · ') || 'Sin otros miembros activos'}</p>{i.events.map(e => <div className="history-row" key={e.id}><ArrowDownLeft size={16} /><span><strong>{actionLabels[e.action] ?? e.action}</strong><small>{e.actor} · {dateLabel(e.createdAt)}</small></span></div>)}</details>
  </>;
}
function WhereCard({ incident: i, house }: { incident: Incident; house?: HouseRecord }) {
  const point = i.position ?? (house?.lat != null && house.lng != null ? { lat: house.lat, lng: house.lng } : null);
  const place = i.creator.role === 'porter' ? 'Portería' : i.creator.role === 'manager' ? 'Administración' : `Casa ${i.creator.house}`;
  return <div className="info-card where-card tone-blue"><span className="tile-icon"><MapPin size={28} /></span><div>
    <strong>{place}</strong><span>{i.position ? 'Compartió dónde está' : 'No compartió su ubicación: es su casa'}</span>
    {point && <a className="button primary full" href={`https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`} target="_blank" rel="noreferrer"><Navigation size={20} />Cómo llegar</a>}
  </div></div>;
}
function SirenCard({ siren: s, busy, onToggle, onRemove }: { siren: Siren; busy: boolean; onToggle: () => void; onRemove: () => void }) {
  return <div className="surface siren-card"><div className="section-heading"><span className="icon-tile"><Radio size={25} /></span><span className="pill">SIN CONECTAR</span></div><h3>{s.label}</h3><p className="muted">{s.model}</p><label className="check-option"><input type="checkbox" disabled={busy} checked={s.communityOptIn} onChange={onToggle} /><span><strong>Participar en pánicos comunitarios</strong><small>Se activará cuando el equipo esté conectado.</small></span></label><button className="text-button danger-text" disabled={busy} onClick={() => { if (confirm('¿Eliminar este registro de equipo?')) onRemove(); }}>Quitar equipo</button></div>;
}
function SirenDialog({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (label: string, model: string) => void }) {
  const [label, setLabel] = useState(''); const [model, setModel] = useState('');
  return <Modal title="Registrar mi equipo" onClose={onClose}><p className="sheet-lead">Lo guardamos. Todavía no se conecta.</p><form onSubmit={e => { e.preventDefault(); onSave(label, model); }}><label>Nombre del equipo<input required maxLength={80} value={label} onChange={e => setLabel(e.target.value)} placeholder="Sirena de mi casa" /></label><label>Marca y modelo<input required maxLength={120} value={model} onChange={e => setModel(e.target.value)} placeholder="Ej. modelo a evaluar" /></label><button className="button primary full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar registro'}<Plus size={18} /></button></form></Modal>;
}
function InviteDialog({ houses, busy, create, onClose }: { houses: HouseRecord[]; busy: boolean; create: (body: { name: string; house: string; role: string }) => Promise<{ token: string; expiresAt: string }>; onClose: () => void }) {
  const [name, setName] = useState(''); const [house, setHouse] = useState(''); const [role, setRole] = useState('resident');
  const [result, setResult] = useState<{ token: string; expiresAt: string } | null>(null); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setSaving(true); setError(''); try { setResult(await create({ name, house, role })); } catch (e) { setError((e as Error).message); } finally { setSaving(false); } }
  return <Modal title="Invitar a la comunidad" onClose={onClose}>{result ? <><div className="notice"><Check size={22} /><p>Invitación creada. Vence el {dateLabel(result.expiresAt)} y se usa una sola vez.</p></div><label>Enlace de invitación<input readOnly value={`${applicationOrigin()}/?invitation=${result.token}`} onFocus={e => e.target.select()} /></label><p className="muted">Copiá el enlace y compartilo en privado. En localhost solo funciona en esta computadora; para otros dispositivos hará falta un entorno HTTPS accesible.</p></> : <form onSubmit={submit}><label>Nombre<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label><label>Casa o referencia{role === 'resident' && houses.length ? <select value={house} required onChange={e => setHouse(e.target.value)}><option value="">Elegí una casa</option>{houses.map(h => <option key={h.code} value={h.code}>{h.code} · {h.label}</option>)}</select> : <input required maxLength={40} value={house} onChange={e => setHouse(e.target.value)} />}</label><label>Perfil<select value={role} onChange={e => setRole(e.target.value)}><option value="resident">Vecino</option><option value="porter">Personal de portería</option><option value="manager">Administración del barrio</option></select></label>{error && <p role="alert" className="error-text">{error}</p>}<button className="button primary full" disabled={busy || saving}>{saving ? 'Creando…' : 'Crear enlace de invitación'}<ArrowRight size={18} /></button></form>}</Modal>;
}

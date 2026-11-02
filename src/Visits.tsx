import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import QRCode from 'qrcode';
import QrScanner from 'qr-scanner';
import { Camera, Check, Copy, DoorOpen, Plus, Search, Share2, X } from 'lucide-react';
import type { GuestPass, Member, Visit, VisitPage } from '../shared/types';
import { visitStateLabels, visitLink } from '../shared/visits';
import { api, applicationOrigin } from './api';
import { at } from './time';

const when = at;
const localDate = (value: number) => { const date = new Date(value); return new Date(value - date.getTimezoneOffset() * 60000).toISOString().slice(0,16); };

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; dialog.current?.showModal(); const el = dialog.current; return () => { el?.close(); previous?.focus(); }; }, []);
  return <dialog className="modal visit-sheet" ref={dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); onClose(); }}><div className="modal-inner"><div className="modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={22} /></button></div>{children}</div></dialog>;
}

function QrImage({ token }: { token: string }) {
  const [image, setImage] = useState(''), [error, setError] = useState('');
  useEffect(() => { let alive = true; void QRCode.toDataURL(visitLink(token, applicationOrigin()), { width: 280, margin: 3, errorCorrectionLevel: 'M' }).then(value => { if (alive) setImage(value); }).catch(() => { if (alive) setError('No se pudo dibujar el QR.'); }); return () => { alive = false; }; }, [token]);
  return error ? <p role="alert">{error}</p> : image ? <img className="visit-qr" src={image} width={280} height={280} alt="QR de autorización de visita para mostrar en portería" /> : <p>Preparando QR…</p>;
}

export function GuestVisitPass({ token }: { token: string }) {
  const [pass, setPass] = useState<GuestPass | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { try { setPass(await api<GuestPass>('/visit-passes/view', 'POST', { code: token })); setError(''); } catch (e) { setError((e as Error).message); } }, [token]);
  useEffect(() => { setPass(null); void load(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10000); return () => clearInterval(timer); }, [load]);
  const usable = pass && ['authorized','scheduled'].includes(pass.state);
  return <main className="guest-pass"><span className="guest-brand">MiBarrio.</span><section className="surface guest-pass-card"><h1>Tu pase de visita</h1>{error ? <><p className="error-text" role="alert">{error}</p><button className="button subtle" onClick={() => void load()}>Reintentar</button></> : pass ? <><span className={`visit-state ${pass.state}`}>{visitStateLabels[pass.state]}</span>{usable && <QrImage token={token} />}<p>{when(pass.startsAt)} → {when(pass.endsAt)}</p><p className="muted">{usable ? 'Mostrá este QR en portería. Allí verifican tu identidad y confirman el ingreso.' : 'Este pase ya no permite un nuevo ingreso. Consultá al vecino que te invitó.'}</p></> : <p>Comprobando pase…</p>}</section></main>;
}

function CameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [error, setError] = useState('');
  useEffect(() => {
    let alive = true, received = false;
    const scanner = new QrScanner(video.current!, result => { if (!alive || received) return; received = true; scanner.stop(); onCode(result.data); }, { preferredCamera: 'environment', returnDetailedScanResult: true, highlightScanRegion: true, highlightCodeOutline: true });
    void scanner.start().catch(() => { if (alive) setError('No se pudo abrir la cámara. Revisá el permiso o buscá la visita manualmente.'); });
    return () => { alive = false; scanner.destroy(); };
  }, [onCode]);
  return <Sheet title="Escanear pase" onClose={onClose}><video className="qr-camera" ref={video} muted playsInline autoPlay />{error && <p className="error-text" role="alert">{error}</p>}<p className="muted">Escanear consulta el pase. El ingreso se confirma después.</p></Sheet>;
}

// Quick windows instead of date pickers, which are hard to use for many neighbors. "Otro horario" keeps full control.
// "Hoy de 14:54 a 18:55" when the window is one day, "de Hoy 14:54 a Mañana 10:00" otherwise.
const span = (a: string, b: string) => { const [da, ta] = at(a).split(' '), [db, tb] = at(b).split(' '); return da === db ? `${da.toLowerCase()} de ${ta} a ${tb}` : `de ${at(a).toLowerCase()} a ${at(b).toLowerCase()}`; };
type Preset = 'soon' | 'today' | 'tomorrow' | 'weekend' | 'custom';
const presetLabels: Record<Preset, string> = { soon: 'Próximas 4 horas', today: 'Hoy', tomorrow: 'Mañana', weekend: 'Fin de semana', custom: 'Otro horario' };
const dayAt = (offset: number, h: number, m: number) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0); return d.getTime(); };
const presets: Record<Exclude<Preset, 'custom'>, () => [number, number]> = {
  soon: () => [Date.now() - 60000, Date.now() + 4 * 3600000],
  today: () => [Date.now() - 60000, dayAt(0, 23, 59)],
  tomorrow: () => [dayAt(1, 0, 0), dayAt(1, 23, 59)],
  weekend: () => { const day = new Date().getDay(), toSaturday = (6 - day + 7) % 7; return day === 0 ? [Date.now() - 60000, dayAt(0, 23, 59)] : [toSaturday === 0 ? Date.now() - 60000 : dayAt(toSaturday, 0, 0), dayAt(toSaturday + 1, 23, 59)]; },
};
function CreateVisit({ onCreate, onClose }: { onCreate: (v: Visit) => void; onClose: () => void }) {
  const [guestName, setGuestName] = useState(''), [plate, setPlate] = useState('');
  const [preset, setPreset] = useState<Preset>('soon'), [start, setStart] = useState(() => localDate(presets.soon()[0])), [end, setEnd] = useState(() => localDate(presets.soon()[1]));
  const choose = (p: Preset) => { setPreset(p); if (p !== 'custom') { const [a, b] = presets[p](); setStart(localDate(a)); setEnd(localDate(b)); } };
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = { guestName, plate, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() };
      const fingerprint = JSON.stringify(body);
      if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
      onCreate(await api<Visit>('/visits', 'POST', { ...body, requestKey: request.current!.key }));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <Sheet title="Invitar visita" onClose={() => { if (!busy) onClose(); }}><form onSubmit={e => void submit(e)}><label>Nombre y apellido<input required minLength={2} maxLength={100} value={guestName} onChange={e => setGuestName(e.target.value)} autoComplete="off" /></label><label>Patente · opcional<input maxLength={16} value={plate} onChange={e => setPlate(e.target.value.toUpperCase())} /></label><fieldset className="visit-presets"><legend>¿Cuándo viene?</legend>{(Object.keys(presetLabels) as Preset[]).map(p => <label key={p} className={`preset-chip ${preset === p ? 'chosen' : ''}`}><input type="radio" name="visit-window" checked={preset === p} onChange={() => choose(p)} />{presetLabels[p]}</label>)}</fieldset>{preset === 'custom' ? <><label>Puede ingresar desde<input type="datetime-local" required value={start} onChange={e => setStart(e.target.value)} /></label><label>Hasta<input type="datetime-local" required value={end} onChange={e => setEnd(e.target.value)} /></label></> : <p className="visit-window" role="status">Puede entrar {span(new Date(start).toISOString(), new Date(end).toISOString())}</p>}<p className="muted">Un ingreso. Compartís el pase después de crearlo.</p>{error && <p className="error-text" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy ? 'Creando…' : 'Crear pase'}<Plus size={18} /></button></form></Sheet>;
}

function VisitDetail({ visit: v, user, onClose, onChanged }: { visit: Visit; user: Member; onClose: () => void; onChanged: (v: Visit) => void }) {
  const [token, setToken] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [confirmed, setConfirmed] = useState(false);
  const keys = useRef(new Map<string,string>());
  const owner = user.id === v.host.id, operator = user.role !== 'resident', usable = ['authorized','scheduled'].includes(v.state);
  useEffect(() => {
    let alive = true;
    if (owner && usable) void api<{ token: string }>(`/visits/${v.id}/pass`).then(r => { if (alive) setToken(r.token); }).catch(e => { if (alive) setError(e.message); });
    else setToken('');
    return () => { alive = false; };
  }, [v.id, owner, usable]);
  const url = token ? `${applicationOrigin()}/pase/${token}` : '';
  async function share() {
    setError('');
    try {
      const options = { title: 'Pase de visita · MiBarrio', text: 'Tu pase para entrar al barrio. Mostrá el QR en portería:', url, dialogTitle: 'Compartir pase' };
      if (Capacitor.isNativePlatform()) await Share.share(options);
      else if (navigator.share) await navigator.share(options);
      else setError('Usá «Copiar enlace» para compartir el pase.');
    } catch (e) { if (!/abort|cancel/i.test(`${(e as Error).name} ${(e as Error).message}`)) setError('No se pudo abrir el menú de compartir. Podés copiar el enlace.'); }
  }
  async function copy() { try { await navigator.clipboard.writeText(url); setError('Enlace copiado.'); } catch { setError('Seleccioná el enlace y copialo manualmente.'); } }
  async function action(kind: 'enter' | 'exit' | 'cancel') {
    setBusy(true); setError('');
    if (!keys.current.has(kind)) keys.current.set(kind, crypto.randomUUID());
    try { onChanged(await api<Visit>(`/visits/${v.id}/${kind}`, 'POST', kind === 'cancel' ? {} : { requestKey: keys.current.get(kind), ...(kind === 'enter' ? { identityConfirmed: confirmed } : {}) })); setConfirmed(false); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <Sheet title={v.guestName} onClose={() => { if (!busy) onClose(); }}><span className={`visit-state ${v.state}`}>{visitStateLabels[v.state]}</span><div className="visit-info"><strong>Casa {v.house}</strong><p>Invita: {v.host.name}</p>{v.plate && <p>Patente: {v.plate}</p>}<p>{when(v.startsAt)} → {when(v.endsAt)}</p></div>
    {error && <p className="notice compact" role="status">{error}</p>}
    {owner && usable && token && <><QrImage token={token} /><div className="detail-actions"><button className="button primary" onClick={() => void share()}><Share2 size={18} />Compartir</button><button className="button subtle" onClick={() => void copy()}><Copy size={17} />Copiar enlace</button></div><input aria-label="Enlace del pase" readOnly value={url} onFocus={e => e.target.select()} />{['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname) && <p className="warning-text">Prueba local: este enlace solo abre en esta computadora. Para compartirlo con invitados hace falta el servidor HTTPS accesible.</p>}</>}
    {operator && v.state === 'authorized' && <><label className="check-option"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /><span><strong>Verifiqué la identidad de quien llegó</strong></span></label><button className="button primary full" disabled={busy || !confirmed} onClick={() => void action('enter')}><DoorOpen size={18} />Confirmar ingreso</button></>}
    {operator && v.state === 'inside' && <button className="button primary full" disabled={busy} onClick={() => void action('exit')}><Check size={18} />Registrar salida</button>}
    {(owner || user.role === 'admin') && usable && <button className="text-button danger-text" disabled={busy} onClick={() => { if (confirm('¿Cancelar este pase? Ya no permitirá ingresar.')) void action('cancel'); }}>Cancelar invitación</button>}
    {v.enteredAt && <p className="visit-log">Ingreso: {when(v.enteredAt)} · {v.enteredBy?.name}</p>}{v.exitedAt && <p className="visit-log">Salida: {when(v.exitedAt)} · {v.exitedBy?.name}</p>}
    <details className="detail-history"><summary>Historial</summary>{v.events.map((e,i) => <p className="visit-log" key={i}>{({ created: 'Invitación creada', entered: 'Ingreso confirmado', exited: 'Salida registrada', cancelled: 'Cancelada' } as Record<string,string>)[e.action]} · {e.actor} · {when(e.createdAt)}</p>)}</details>
  </Sheet>;
}

export function VisitsPanel({ user, onUpdated, scanToken, onScanHandled, onWalkIn }: { user: Member; onUpdated: () => Promise<void>; scanToken?: string | null; onScanHandled?: () => void; onWalkIn?: () => void }) {
  const [filter, setFilter] = useState('pending'), [query, setQuery] = useState(''), [page, setPage] = useState<VisitPage>({ items: [], nextCursor: null });
  const [selected, setSelected] = useState<Visit | null>(null), selectedId = useRef<string | null>(null);
  const [creating, setCreating] = useState(false), [scanning, setScanning] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const generation = useRef(0), pageDepth = useRef(1);
  const operator = user.role !== 'resident';
  const handledToken = useRef<string | null>(null);
  const scanGeneration = useRef(0);
  useEffect(() => () => { scanGeneration.current++; }, []);
  function select(v: Visit | null) { selectedId.current = v?.id ?? null; setSelected(v); }
  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const path = `/visits?filter=${filter}&q=${encodeURIComponent(query)}`;
      const result = await api<VisitPage>(path);
      for (let depth = 1; depth < pageDepth.current && result.nextCursor; depth++) {
        if (run !== generation.current) return;
        const next = await api<VisitPage>(`${path}&cursor=${encodeURIComponent(result.nextCursor)}`);
        result.items.push(...next.items); result.nextCursor = next.nextCursor;
      }
      if (run !== generation.current) return;
      setPage(result);
      if (selectedId.current) {
        const id = selectedId.current, visit = await api<Visit>(`/visits/${id}`);
        if (run === generation.current && selectedId.current === id) setSelected(visit);
      }
    } catch (e) { if (run === generation.current) setError((e as Error).message); }
  }, [filter, query]);
  useEffect(() => { pageDepth.current = 1; setPage({ items: [], nextCursor: null }); const initial = setTimeout(() => void load(), 200), timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000); return () => { clearTimeout(initial); clearInterval(timer); generation.current++; }; }, [load]);
  const scan = useCallback((code: string) => {
    const attempt = ++scanGeneration.current;
    select(null); setScanning(false); setBusy(true); setError('');
    void api<Visit>('/visits/scan', 'POST', { code }).then(v => { if (attempt === scanGeneration.current) select(v); }).catch(e => { if (attempt === scanGeneration.current) setError(e.message); }).finally(() => { if (attempt === scanGeneration.current) setBusy(false); });
  }, []);
  useEffect(() => {
    if (!operator || !scanToken || handledToken.current === scanToken) return;
    handledToken.current = scanToken;
    const attempt = ++scanGeneration.current;
    let alive = true; select(null); setBusy(true); setError('');
    void api<Visit>('/visits/scan', 'POST', { code: scanToken }).then(v => { if (alive && attempt === scanGeneration.current) select(v); }).catch(e => { if (alive && attempt === scanGeneration.current) setError(e.message); }).finally(() => { if (alive && attempt === scanGeneration.current) { setBusy(false); onScanHandled?.(); } });
    return () => { alive = false; handledToken.current = null; };
  }, [operator, scanToken, onScanHandled]);
  async function more() {
    const cursor = page.nextCursor; if (!cursor) return;
    const run = ++generation.current; setBusy(true);
    try { const next = await api<VisitPage>(`/visits?filter=${filter}&q=${encodeURIComponent(query)}&cursor=${encodeURIComponent(cursor)}`); if (run === generation.current) { pageDepth.current++; setPage(old => ({ items: [...old.items, ...next.items.filter(v => !old.items.some(o => o.id === v.id))], nextCursor: next.nextCursor })); } }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <section className="visits-panel"><div className="section-heading visits-heading"><h1>{operator ? 'Portería · Visitas' : 'Mis visitas'}</h1>{!operator && <button className="button primary" onClick={() => setCreating(true)}><Plus size={18} />Invitar</button>}</div>
    {operator && onWalkIn && <button className="button subtle full walk-in" onClick={onWalkIn}><DoorOpen size={20} />Llegó alguien sin pase</button>}
    {operator && <div className="visit-scan-actions"><button className="button primary" disabled={busy} onClick={() => setScanning(true)}><Camera size={20} />Escanear QR</button><label className="qr-upload button subtle">Leer imagen QR<input type="file" accept="image/*" disabled={busy} onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { if (file.size > 10 * 1024 * 1024) throw new Error('Imagen demasiado grande.'); const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true }); scan(result.data); } catch { setError('No se pudo leer el QR de esa imagen. Buscá la visita manualmente.'); } e.target.value = ''; }} /></label></div>}
    <label className="visit-search"><Search size={18} /><input placeholder="Nombre, patente o casa" aria-label="Buscar visitas" maxLength={80} value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="visit-filters" aria-label="Filtrar visitas">{[['pending','Pendientes'],['inside','Dentro'],['history','Historial']].map(([value,label]) => <button key={value} className={filter === value ? 'selected' : ''} aria-pressed={filter === value} onClick={() => setFilter(value!)}>{label}</button>)}</div>
    {error && <p className="notice compact" role="status">{error}<button className="icon-button" aria-label="Cerrar mensaje" onClick={() => setError('')}><X size={17} /></button></p>}
    {busy && <p className="muted">Consultando…</p>}
    <div className="surface visit-list">{page.items.map(v => <button key={v.id} className="visit-row" onClick={() => select(v)}><span><strong>{v.guestName}</strong><small>Casa {v.house}{v.plate ? ` · ${v.plate}` : ''}</small><small>{when(v.startsAt)}</small></span><span className={`visit-state ${v.state}`}>{visitStateLabels[v.state]}</span></button>)}{!page.items.length && <p className="empty-state">{operator ? 'Sin visitas en esta lista.' : filter === 'pending' ? 'No tenés visitas anunciadas. Tocá Invitar para crear un pase QR.' : 'Sin visitas en esta lista.'}</p>}</div>
    {page.nextCursor && <button className="button subtle full" disabled={busy} onClick={() => void more()}>Ver más</button>}
    {creating && <CreateVisit onClose={() => setCreating(false)} onCreate={v => { setCreating(false); select(v); void load(); void onUpdated(); }} />}
    {scanning && <CameraScanner onClose={() => setScanning(false)} onCode={scan} />}
    {selected && <VisitDetail key={selected.id} visit={selected} user={user} onClose={() => select(null)} onChanged={v => { select(v); void load(); void onUpdated(); }} />}
  </section>;
}

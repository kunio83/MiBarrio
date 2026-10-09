import { useEffect, useState, type FormEvent } from 'react';
import { MapPin, Plus, Upload, X } from 'lucide-react';
import type { Bootstrap, House } from '../shared/types';
import { coordinates, houseMapUrl, parseHousesCsv } from '../shared/houses';
import { api } from './api';
import { HousePickerMap } from './HousePickerMap';

export function HouseMap({ houses, onSelect }: { houses: House[]; onSelect: (h: House) => void }) {
  const located = houses.filter((h): h is House & { lat: number; lng: number } => h.lat !== null && h.lng !== null);
  if (!located.length) return <p className="muted">Cargá coordenadas para ver las casas en el croquis.</p>;
  const cos = Math.cos(located.reduce((n, h) => n + h.lat, 0) / located.length * Math.PI / 180);
  const west = Math.min(...located.map(h => h.lng * cos)), east = Math.max(...located.map(h => h.lng * cos));
  const south = Math.min(...located.map(h => h.lat)), north = Math.max(...located.map(h => h.lat));
  const scale = Math.min(540 / Math.max(east - west, .0001), 290 / Math.max(north - south, .0001));
  return <div className="house-map"><svg viewBox="0 0 600 350" role="group" aria-label="Croquis de casas con coordenadas"><path d="M30 175H570M300 30V320" stroke="#dce5d5" strokeDasharray="4 6" />{located.map(h => {
    const x = 300 + (h.lng * cos - (west + east) / 2) * scale, y = 175 - (h.lat - (south + north) / 2) * scale;
    return <g key={h.code} role="button" tabIndex={0} aria-label={`${h.label}, casa ${h.code}`} onClick={() => onSelect(h)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(h); } }}><circle cx={x} cy={y} r="13" fill="transparent" /><circle cx={x} cy={y} r="5" fill="#356444" />{located.length <= 30 && <text x={x} y={y - 10} textAnchor="middle" fontSize="11" fill="#345543">{h.code}</text>}</g>;
  })}<text x="580" y="22" fontSize="12" fill="#657c59">N ↑</text></svg><small>Croquis de casas · No representa calles ni recorridos</small></div>;
}

export function NeighborhoodSetup({ data, onSaved }: { data: Bootstrap; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(data.config.name), [location, setLocation] = useState(data.config.location);
  const [code, setCode] = useState(''), [label, setLabel] = useState(''), [point, setPoint] = useState('');
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [expected, setExpected] = useState(data.config.expectedHouses ?? 33);
  const [center, setCenter] = useState(`${data.config.mapCenter.lat}, ${data.config.mapCenter.lng}`);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<House[]>([]);
  const [sequence, setSequence] = useState<string[] | null>(null);
  const [placements, setPlacements] = useState<{ code: string; lat: number; lng: number }[]>([]);
  const nextCode = sequence?.[placements.length];
  const pendingCodes = placements.map(h => h.code);
  const mapHouses = data.houses.map(h => ({ ...h, ...placements.find(p => p.code === h.code) }));
  useEffect(() => {
    if (!placements.length) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [placements.length]);
  function startSequence() {
    const sorted = [...data.houses].sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true }));
    const start = editing ? sorted.findIndex(h => h.code === code) : sorted.findIndex(h => h.lat === null);
    setSequence(sorted.slice(Math.max(0, start)).map(h => h.code));
    setPlacements([]); setPicking(false); setMessage('');
  }
  async function finishSequence() {
    if (await save(() => api('/admin/house-locations', 'PUT', { locations: placements }), `${placements.length} casas ubicadas.`)) {
      setSequence(null); setPlacements([]); clear();
    }
  }
  async function save(work: () => Promise<unknown>, success: string) {
    setBusy(true); setMessage('');
    try { await work(); await onSaved(); setMessage(success); return true; }
    catch (error) { setMessage((error as Error).message); return false; }
    finally { setBusy(false); }
  }
  function select(h: House) { setCode(h.code); setLabel(h.label); setPoint(h.lat === null ? '' : `${h.lat}, ${h.lng}`); setEditing(true); setPicking(false); }
  function clear() { setCode(''); setLabel(''); setPoint(''); setEditing(false); setPicking(false); }
  async function saveHouse(e: FormEvent) {
    e.preventDefault(); let h: House;
    try { h = { code: code.trim(), label: label.trim(), ...coordinates(point) }; }
    catch (error) { setMessage((error as Error).message); return; }
    if (await save(() => api(editing ? `/admin/houses/${encodeURIComponent(h.code)}` : '/admin/houses/import', editing ? 'PUT' : 'POST', editing ? h : { houses: [h] }), 'Casa guardada.')) clear();
  }
  let draftPoint: { lat: number; lng: number } | null = null;
  try { const parsed = coordinates(point); if (parsed.lat !== null && parsed.lng !== null) draftPoint = { lat: parsed.lat, lng: parsed.lng }; } catch { /* The input remains editable until valid. */ }
  async function saveNeighborhood() {
    try { const parsed = coordinates(center); if (parsed.lat === null || parsed.lng === null) throw new Error('Indicá el centro del mapa.'); await save(() => api('/admin/neighborhood', 'PUT', { name, location, mapCenter: parsed, expectedHouses: expected }), 'Barrio guardado.'); }
    catch (error) { setMessage((error as Error).message); }
  }
  async function prepareHouses() {
    if (!Number.isInteger(expected) || expected < 1 || expected > 1000) { setMessage('Prepará entre 1 y 1000 casas por vez.'); return; }
    const houses: House[] = Array.from({ length: expected }, (_, index) => ({ code: String(index + 1), label: `Casa ${index + 1}`, lat: null, lng: null })).filter(h => !data.houses.some(old => old.code === h.code));
    if (!houses.length) { setMessage('Estas casas ya están cargadas.'); return; }
    await save(() => api('/admin/houses/import', 'POST', { houses }), 'Casas preparadas, todavía sin ubicación. Elegí cada una y marcala en el mapa.');
  }
  return <div className="setup"><h1>Barrio y casas</h1>{message && <p className="notice compact" role="status">{message}</p>}
    <section className="surface setup-section"><h2>1. Tu barrio</h2><form onSubmit={e => { e.preventDefault(); void saveNeighborhood(); }}><label>Nombre del barrio<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label><label>Localidad<input required maxLength={150} value={location} onChange={e => setLocation(e.target.value)} /></label><label>Casas actuales<input type="number" min={1} max={10000} required value={expected} onChange={e => setExpected(Number(e.target.value))} /></label><label>Centro del mapa<input required value={center} onChange={e => setCenter(e.target.value)} /></label><button className="button primary" disabled={busy}>Guardar barrio</button></form></section>
    <section className="surface setup-section"><h2>2. Casas y lotes</h2><p className="mapping-progress">{data.houses.filter(h => h.lat !== null).length} ubicadas · {data.houses.length} cargadas · {expected} actuales</p>
    <button className="button subtle" disabled={busy || sequence !== null || expected > 1000} onClick={() => void prepareHouses()}>Preparar casas 1 a {expected}</button>
    <label>Casa a ubicar<select value={editing ? code : ''} disabled={busy || sequence !== null} onChange={e => { const h = data.houses.find(item => item.code === e.target.value); if (h) select(h); else clear(); }}><option value="">Elegí una casa o agregá una nueva</option>{[...data.houses].sort((a,b) => a.code.localeCompare(b.code, 'es', { numeric: true })).map(h => <option key={h.code} value={h.code}>{h.code} · {h.lat === null ? 'Sin ubicar' : 'Ubicada'}</option>)}</select></label>
    {sequence === null ? <div className="mapping-actions"><button className="button primary" disabled={busy || !data.houses.length} onClick={startSequence}>Marcar casas en orden</button><button className={`button ${picking ? 'primary' : 'subtle'}`} disabled={busy || !code.trim()} onClick={() => setPicking(!picking)}>{picking ? 'Terminar de marcar' : 'Marcar ubicación'}</button></div> : <div className="mapping-session">
      <p className="mapping-next" role="status">{nextCode ? `Ahora: casa ${nextCode}` : 'Todas las casas de esta secuencia están marcadas'}<small>{placements.length} pendientes de guardar</small></p>
      <div className="mapping-actions"><button className="button primary" disabled={busy || !placements.length} onClick={() => void finishSequence()}>Terminar de marcar y guardar</button><button className="button subtle" disabled={busy || !placements.length} onClick={() => setPlacements(previous => previous.slice(0, -1))}>Deshacer</button><button className="button subtle" disabled={busy} onClick={() => { if (!placements.length || confirm('¿Descartar las ubicaciones sin guardar?')) { setSequence(null); setPlacements([]); } }}>Cancelar</button></div>
    </div>}
    <HousePickerMap houses={sequence === null ? data.houses : mapHouses} center={data.config.mapCenter} selected={sequence === null ? code : nextCode ?? ''} point={sequence === null ? draftPoint : null} sequence={sequence !== null} pendingCodes={pendingCodes} picking={!busy && (sequence !== null ? Boolean(nextCode) : picking)} onSelect={h => { if (!busy && sequence === null) select(h); }} onPick={p => { if (sequence !== null) { setPlacements(previous => { const next = sequence[previous.length]; return next ? [...previous, { code: next, ...p }] : previous; }); } else setPoint(`${p.lat.toFixed(7)}, ${p.lng.toFixed(7)}`); }} />{sequence === null && <form onSubmit={e => void saveHouse(e)}><div className="section-heading"><h3>{editing ? 'Editar casa' : 'Agregar casa'}</h3>{editing && <button type="button" className="icon-button" onClick={clear} aria-label="Cancelar edición"><X size={18} /></button>}</div><label>Código de casa/lote<input required maxLength={40} value={code} disabled={editing} onChange={e => setCode(e.target.value)} placeholder="12" /></label><label>Nombre o referencia<input required maxLength={100} value={label} onChange={e => setLabel(e.target.value)} placeholder="Casa 12 · Calle interna" /></label><label>Coordenadas o enlace completo de Maps<input value={point} onChange={e => setPoint(e.target.value)} placeholder="-34.9, -58.6" /></label><details><summary>Cómo marcar una casa</summary><p>Abrí Google Maps, elegí el punto de la casa y copiá su latitud y longitud. En computadora: clic derecho sobre el punto. En celular: mantené presionado y copiá las coordenadas del pin. No copies el centro de la vista del mapa.</p><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.config.location)}`} target="_blank" rel="noreferrer">Abrir Google Maps</a><p>Los enlaces cortos no se resuelven. Guardar en MiBarrio no publica un lugar en Google Maps.</p></details><button className="button primary" disabled={busy}><Plus size={17} />{editing ? 'Guardar cambios' : 'Agregar casa'}</button></form>}
    {sequence === null && <details className="csv-import"><summary><Upload size={17} /> Importar CSV desde Excel</summary><p>Guardá el archivo como CSV UTF-8. Columnas: casa, nombre, latitud, longitud. Se acepta coma o punto y coma; las coordenadas usan punto decimal. Podés dejar ambas vacías.</p><pre>casa,nombre,latitud,longitud{'\n'}12,Casa 12,,{'\n'}18,Casa 18,,</pre><label>Archivo CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async e => { const file = e.target.files?.[0]; if (!file) return; setPreview([]); try { if (file.size > 512000) throw new Error('Archivo demasiado grande.'); setPreview(parseHousesCsv(await file.text())); setMessage('Revisá la vista previa antes de importar.'); } catch (error) { setMessage((error as Error).message); } e.target.value = ''; }} /></label>{preview.length > 0 && <><p>{preview.length} casas · {preview.filter(h => h.lat !== null).length} con ubicación</p><div className="csv-preview">{preview.map(h => <div key={h.code}>{h.code} · {h.label} · {h.lat === null ? 'Sin ubicación' : `${h.lat}, ${h.lng}`}</div>)}</div><button className="button primary" disabled={busy} onClick={() => void save(() => api('/admin/houses/import', 'POST', { houses: preview }), 'Casas importadas.').then(ok => { if (ok) setPreview([]); })}>Confirmar importación</button></>}</details>}
    <div className="setup-house-list">{data.houses.map(h => <div className="setup-house" key={h.code}><button disabled={busy || sequence !== null} onClick={() => select(h)}><strong>{h.code} · {h.label}</strong><small>{data.members.filter(m => m.role === 'resident' && m.house === h.code).length} residentes · {h.lat === null ? 'Sin ubicación' : 'Ubicación cargada'}</small></button>{houseMapUrl(h) && <a href={houseMapUrl(h)!} target="_blank" rel="noreferrer" aria-label={`Ver ${h.label} en Google Maps`}><MapPin size={20} /></a>}</div>)}</div></section>
    <section className="surface setup-section"><h2>3. Invitá a los vecinos</h2><p>Desde Administración, creá una invitación para cada residente y elegí su casa. Puede haber varias cuentas por vivienda. Cargar una casa no crea una cuenta ni un destinatario de avisos.</p></section>
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { Mic, Send, Square, X } from 'lucide-react';
import type { Incident, IncidentAudio as AudioMetadata } from '../shared/types';
import { AUDIO_MAX_BYTES, AUDIO_MAX_MESSAGES, AUDIO_MAX_SECONDS, AUDIO_RECORDING_TYPES } from '../shared/audio';
import { api } from './api';
import './incident-audio.css';

type Draft = { requestKey: string; mime: string; data: string };
function AudioPlayer({ incidentId, audio, index }: { incidentId: string; audio: AudioMetadata; index: number }) {
  const [url, setUrl] = useState(''), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const player = useRef<HTMLAudioElement>(null), objectUrl = useRef(''), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }; }, []);
  async function load() {
    setLoading(true); setError('');
    try {
      const body = await api<{ mime: string; data: string }>(`/incidents/${incidentId}/audio/${audio.id}`);
      if (!alive.current) return;
      const bytes = Uint8Array.from(atob(body.data), c => c.charCodeAt(0));
      objectUrl.current = URL.createObjectURL(new Blob([bytes], { type: body.mime })); setUrl(objectUrl.current);
      // The user explicitly requested playback; fall back to the visible player if autoplay is blocked.
      setTimeout(() => { if (alive.current) void player.current?.play().catch(() => {}); }, 0);
    } catch (e) { if (alive.current) setError((e as Error).message); }
    finally { if (alive.current) setLoading(false); }
  }
  return <div className="incident-audio-message"><strong>Audio {index + 1} · {Math.ceil(audio.durationMs / 1000)} s</strong>
    {url ? <audio ref={player} controls src={url} preload="metadata" aria-label={`Audio ${index + 1} del aviso`} onError={() => setError('No se pudo reproducir. Probá con un navegador actualizado.')} /> : <button className="button subtle" disabled={loading} onClick={() => void load()}>{loading ? 'Cargando audio…' : 'Escuchar audio'}</button>}
    {error && <p className="error-text" role="alert">{error}</p>}
  </div>;
}

export function IncidentAudio({ incident, own, disabled, onUpdated }: { incident: Incident; own: boolean; disabled: boolean; onUpdated: () => Promise<unknown> }) {
  const messages = incident.audioMessages ?? [], active = ['open', 'claimed'].includes(incident.status);
  const [phase, setPhase] = useState<'idle' | 'permission' | 'recording' | 'sending'>('idle');
  const [seconds, setSeconds] = useState(0), [message, setMessage] = useState(''), [draft, setDraft] = useState<Draft | null>(null), [cancelling, setCancelling] = useState(false);
  const held = useRef(false), cancelled = useRef(false), alive = useRef(true), starting = useRef(false), sending = useRef(false), recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null), startAt = useRef(0), startX = useRef(0), timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const supported = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const generation = useRef(0);
  const preparing = useRef(false);
  function stop(cancel = false) {
    generation.current++;
    if (starting.current && alive.current) setPhase('idle');
    held.current = false; starting.current = false; cancelled.current ||= cancel;
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
  }
  useEffect(() => {
    alive.current = true;
    const hidden = () => { if (document.visibilityState !== 'visible') stop(true); };
    const blur = () => stop(true);
    document.addEventListener('visibilitychange', hidden); window.addEventListener('blur', blur);
    return () => { alive.current = false; stop(true); document.removeEventListener('visibilitychange', hidden); window.removeEventListener('blur', blur); };
  }, []);
  useEffect(() => { if (!active || disabled) stop(true); }, [active, disabled]);
  async function send(value: Draft) {
    if (sending.current) return; sending.current = true;
    setDraft(value); setPhase('sending'); setMessage('');
    try {
      await api(`/incidents/${incident.id}/audio`, 'POST', value);
      if (alive.current) { setDraft(null); setMessage('Audio enviado.'); await onUpdated(); }
    } catch (e) { if (alive.current) setMessage((e as Error).message + ' El audio quedó listo para reintentar.'); }
    finally { sending.current = false; if (alive.current) setPhase('idle'); }
  }
  async function start() {
    if (!supported || disabled || !active || starting.current || recorder.current || sending.current || preparing.current || draft || messages.length >= AUDIO_MAX_MESSAGES) return;
    held.current = true; cancelled.current = false; starting.current = true;
    const attempt = ++generation.current;
    setCancelling(false); setMessage(''); setPhase('permission');
    let acquired: MediaStream | null = null;
    try {
      acquired = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 }, video: false });
      if (!alive.current || !held.current || cancelled.current || attempt !== generation.current) { acquired.getTracks().forEach(t => t.stop()); if (alive.current && !held.current) { setPhase('idle'); setMessage('Micrófono listo. Mantené presionado para grabar.'); } return; }
      const mime = AUDIO_RECORDING_TYPES.find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error('Este navegador no permite grabar audio. Probá con Chrome o Safari actualizado.');
      const r = new MediaRecorder(acquired, { mimeType: mime, audioBitsPerSecond: 48000 }), chunks: Blob[] = [];
      recorder.current = r; stream.current = acquired; let size = 0;
      r.ondataavailable = event => { if (event.data.size) { chunks.push(event.data); size += event.data.size; if (size > AUDIO_MAX_BYTES) { stop(true); if (alive.current) setMessage('El audio es demasiado grande. Grabá uno más corto.'); } } };
      r.onerror = () => { stop(true); if (alive.current) setMessage('No pudimos grabar. Volvé a intentar.'); };
      r.onstop = async () => {
        recorder.current = null;
        if (!alive.current) return;
        setPhase('idle'); setCancelling(false);
        if (cancelled.current) { setMessage('Grabación cancelada.'); return; }
        if (Date.now() - startAt.current < 300 || !size) { setMessage('Mantené presionado un poco más para grabar.'); return; }
        const blob = new Blob(chunks, { type: r.mimeType });
        preparing.current = true; setPhase('sending');
        try {
          const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('No pudimos preparar el audio.')); reader.readAsDataURL(blob); });
          if (alive.current && !cancelled.current) await send({ requestKey: crypto.randomUUID(), mime: r.mimeType.split(';')[0], data });
        } catch { if (alive.current) setMessage('No pudimos preparar el audio. Volvé a grabarlo.'); }
        finally { preparing.current = false; if (alive.current && !sending.current) setPhase('idle'); }
      };
      r.start(250); startAt.current = Date.now(); starting.current = false; setSeconds(0); setPhase('recording');
      timer.current = setInterval(() => { const elapsed = Math.floor((Date.now() - startAt.current) / 1000); setSeconds(elapsed); if (elapsed >= AUDIO_MAX_SECONDS) stop(); }, 200);
    } catch (e) {
      acquired?.getTracks().forEach(t => t.stop());
      if (alive.current && (attempt === generation.current || !held.current)) { recorder.current = null; starting.current = false; setPhase('idle'); setMessage((e as Error).name === 'NotAllowedError' ? 'Permití el micrófono para enviar audio. La alarma ya está enviada.' : (e as Error).message); }
    }
  }
  if (!messages.length && !own) return null;
  return <section className="incident-audio" aria-label="Audios del aviso"><h3>Audio opcional</h3>
    {messages.map((audio, index) => <AudioPlayer key={audio.id} audio={audio} index={index} incidentId={incident.id} />)}
    {own && active && messages.length < AUDIO_MAX_MESSAGES && <>
      <p className="muted">Hasta 30 segundos. Solo lo escuchan los destinatarios del aviso.</p>
      {!supported ? <p className="notice">Este navegador no permite grabar. La alarma funciona igual.</p> : <>
        <button className={`button audio-hold ${phase === 'recording' ? 'recording' : ''}`} disabled={disabled || phase === 'sending' || Boolean(draft)}
          onContextMenu={e => e.preventDefault()}
          onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); startX.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); void start(); }}
          onPointerMove={e => { if (held.current && e.currentTarget.hasPointerCapture(e.pointerId)) { const cancel = startX.current - e.clientX > 75; cancelled.current = cancel; setCancelling(cancel); } }}
          onPointerUp={() => stop()} onPointerCancel={() => stop(true)} onLostPointerCapture={() => { if (held.current) stop(true); }}
          onKeyDown={e => { if ([' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); void start(); } else if (e.key === 'Escape') stop(true); }}
          onKeyUp={e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); stop(); } }}>
          <Mic size={25} />{phase === 'sending' ? 'Enviando audio…' : phase === 'permission' ? 'Permitir micrófono…' : phase === 'recording' ? `${cancelling ? 'Soltá para cancelar' : 'Soltá para enviar'} · ${seconds} s` : 'Mantené para grabar'}
        </button>
        {phase === 'recording' ? <div className="audio-record-actions"><span>Deslizá ← para cancelar</span><button className="button subtle" onClick={() => stop(true)}><X size={18} />Cancelar</button></div> : phase === 'idle' && !draft && <button className="text-button" disabled={disabled} onClick={() => void start()}>Grabar sin mantener presionado</button>}
        {phase === 'recording' && <button className="button subtle" onClick={() => stop()}><Square size={18} />Terminar y enviar</button>}
      </>}
    </>}
    {draft && phase !== 'sending' && <div className="detail-actions"><button className="button primary" disabled={disabled || !active} onClick={() => void send(draft)}><Send size={18} />Reintentar envío</button><button className="button subtle" onClick={() => { setDraft(null); setMessage('Audio descartado.'); }}>Descartar audio</button></div>}
    <p className="audio-status" role="status">{message}</p>
  </section>;
}

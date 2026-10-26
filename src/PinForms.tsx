import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, Mail } from 'lucide-react';
import { api } from './api';

const digits = (value: string, size: number) => value.replace(/\D/g, '').slice(0, size);

function PinInput({ label, value, onChange, autoComplete = 'new-password' }: { label: string; value: string; onChange: (v: string) => void; autoComplete?: string }) {
  return <label>{label}<input type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete={autoComplete} value={value} onChange={e => onChange(digits(e.target.value, 4))} placeholder="• • • •" required /></label>;
}

// Forgot PIN from the login screen: a 6-digit code by email, then a new PIN, and the neighbor is in.
export function ForgotPin({ email: initial, onDone, onCancel }: { email: string; onDone: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState(initial), [sent, setSent] = useState(false), [code, setCode] = useState(''), [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function request(e?: FormEvent) {
    e?.preventDefault(); setBusy(true); setError('');
    try { await api('/pin-reset/request', 'POST', { email }); setSent(true); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function confirm(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('/pin-reset/confirm', 'POST', { email, code, pin }); onDone(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <div className="forgot-pin-flow">
    <h3>{sent ? 'Revisá tu correo' : 'Elegí un PIN nuevo'}</h3>
    {!sent ? <form onSubmit={request}>
      <p className="muted">Te mandamos un código de 6 números a tu correo.</p>
      <label>Tu correo<input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@email.com" required maxLength={254} /></label>
      {error && <p role="alert" className="error-text">{error}</p>}
      <button className="button primary full" disabled={busy}>{busy ? 'Enviando…' : 'Enviarme el código'}<Mail size={18} /></button>
    </form> : <form onSubmit={confirm}>
      <p className="notice compact" role="status"><Check size={18} />Si {email} tiene cuenta, el código ya está en camino. Mirá también en spam.</p>
      <label>Código del correo<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={code} onChange={e => setCode(digits(e.target.value, 6))} placeholder="123456" required /></label>
      <PinInput label="Tu PIN nuevo" value={pin} onChange={setPin} />
      {error && <p role="alert" className="error-text">{error}</p>}
      <button className="button primary full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y entrar'}<ArrowRight size={18} /></button>
      <button type="button" className="text-button" disabled={busy} onClick={() => void request()}>Mandar otro código</button>
    </form>}
    <button type="button" className="text-button" onClick={onCancel}>Volver a ingresar</button>
  </div>;
}

export function ChangePinForm({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pin !== again) { setError('Los dos PIN nuevos no coinciden.'); return; }
    setBusy(true); setError('');
    try { await api('/account/pin', 'POST', { currentPin: current, pin }); onDone(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <PinInput label="PIN actual" value={current} onChange={setCurrent} autoComplete="current-password" />
    <PinInput label="PIN nuevo" value={pin} onChange={setPin} />
    <PinInput label="Repetí el PIN nuevo" value={again} onChange={setAgain} />
    {error && <p role="alert" className="error-text">{error}</p>}
    <button className="button primary full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar PIN'}<Check size={18} /></button>
  </form>;
}

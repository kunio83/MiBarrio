import { useEffect, useRef, useState } from 'react';
import { Siren } from 'lucide-react';

// Hold for 2 seconds to send: no confirmation sheet to read under stress, and a brush in the pocket
// does not fire it. A ring fills while holding; letting go early cancels. Keyboard: hold Enter or Space.
export const HOLD_MS = 2000;
export function PanicButton({ disabled, onFire }: { disabled: boolean; onFire: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), fired = useRef(false);
  const start = () => {
    if (disabled || timer.current) return;
    fired.current = false; setHolding(true);
    timer.current = setTimeout(() => { timer.current = undefined; fired.current = true; setHolding(false); onFire(); }, HOLD_MS);
  };
  const stop = () => { if (timer.current) { clearTimeout(timer.current); timer.current = undefined; } setHolding(false); };
  useEffect(() => stop, []);
  useEffect(() => { if (disabled) stop(); }, [disabled]);
  return <div className="panic-hold">
    <button type="button" className={`panic-trigger ${holding ? 'holding' : ''}`} disabled={disabled}
      aria-label="Pánico: mantené apretado 2 segundos para avisar a todo el barrio" aria-describedby="panic-hold-hint"
      onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); start(); }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={e => { if (e.key === 'Enter' || e.key === ' ') stop(); }}
      onContextMenu={e => e.preventDefault()}
      style={{ ['--hold-ms' as string]: `${HOLD_MS}ms` }}>
      <svg className="panic-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" pathLength={100} /></svg>
      <Siren size={56} strokeWidth={1.8} /><strong>PÁNICO</strong><span>{holding ? 'Seguí apretando…' : 'Avisa a todo el barrio'}</span>
    </button>
    <p id="panic-hold-hint" className="panic-hint" role="status">{holding ? 'Soltá para cancelar' : 'Mantené apretado 2 segundos'}</p>
  </div>;
}

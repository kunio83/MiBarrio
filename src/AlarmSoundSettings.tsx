import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { unlockAlarmSound } from './alarm-sound';

export function AlarmSoundSettings() {
  const [message, setMessage] = useState('');
  async function test() {
    try { await unlockAlarmSound(); setMessage('Sirena habilitada.'); window.dispatchEvent(new Event('mibarrio-alarm-demo')); }
    catch (e) { setMessage((e as Error).message); }
  }
  return <div className="surface notification-card tone-red"><div className="card-heading"><span className="tile-icon"><Volume2 size={26} /></span><h2>Sirena y pantalla roja</h2></div><p>Suenan cuando alguien activa un pánico.</p><button className="button primary full" onClick={() => void test()}>Probar alarma visual y sonido</button><small>Dura 10 segundos. No avisa a nadie.</small>{message && <p role="status" className="notice compact">{message}</p>}</div>;
}

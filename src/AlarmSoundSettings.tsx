import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { unlockAlarmSound } from './alarm-sound';

export function AlarmSoundSettings() {
  const [message, setMessage] = useState('');
  async function test() {
    try { await unlockAlarmSound(); setMessage('Sirena habilitada.'); window.dispatchEvent(new Event('mibarrio-alarm-demo')); }
    catch (e) { setMessage((e as Error).message); }
  }
  return <div className="surface notification-card"><Volume2 size={28} /><h2>Sirena automática</h2><p>El pánico activa una sirena continua y la pantalla roja hasta confirmar lectura o silenciar ese aviso. El sonido se habilita al tocar la app.</p><button className="button primary full" onClick={() => void test()}>Probar alarma visual y sonido</button><small>La prueba dura 10 segundos y no avisa a los vecinos. Con la app cerrada, el sonido depende de las notificaciones y los ajustes del teléfono.</small>{message && <p role="status" className="notice compact">{message}</p>}</div>;
}

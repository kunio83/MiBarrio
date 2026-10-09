import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { alarmSoundEnabled, disableAlarmSound, playAlarmTone, unlockAlarmSound } from './alarm-sound';

export function AlarmSoundSettings({ userId }: { userId: string }) {
  const [enabled, setEnabled] = useState(() => alarmSoundEnabled(userId)), [message, setMessage] = useState('');
  async function activate(test = false) {
    try { await unlockAlarmSound(userId); setEnabled(true); setMessage('Sonido activado para la app abierta.'); if (test) window.dispatchEvent(new Event('mibarrio-alarm-demo')); else playAlarmTone(); }
    catch (e) { setMessage((e as Error).message); }
  }
  return <div className="surface notification-card"><Volume2 size={28} /><h2>Alarma en pantalla</h2><p>El pánico recibido hace pulsar la pantalla en rojo hasta confirmar lectura. Las alertas privadas se destacan en ámbar.</p><button className="button primary full" onClick={() => { if (enabled) { disableAlarmSound(userId); setEnabled(false); setMessage('Sonido desactivado. La señal visual sigue activa.'); } else void activate(); }}>{enabled ? <VolumeX size={18} /> : <Volume2 size={18} />}{enabled ? 'Desactivar sonido en pantalla' : 'Activar sonido en pantalla'}</button><button className="button subtle full" onClick={() => void activate(true)}>Probar alarma visual y sonido</button><small>La prueba dura 10 segundos, queda en este dispositivo y no avisa a los vecinos. El sonido del aviso con la app cerrada lo controla el teléfono.</small>{message && <p role="status" className="notice compact">{message}</p>}</div>;
}

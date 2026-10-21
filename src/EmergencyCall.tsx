import { useState } from 'react';
import { Phone } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { AppLauncher } from '@capacitor/app-launcher';

export function EmergencyCall() {
  const [error, setError] = useState('');
  return <div className="emergency-call"><a className="call-911" href="tel:911" onClick={event => {
    setError('');
    if (!Capacitor.isNativePlatform()) return;
    event.preventDefault();
    void AppLauncher.openUrl({ url: 'tel:911' }).then(result => { if (!result.completed) setError('No se pudo abrir el teléfono. Marcá 911 desde tu celular.'); }).catch(() => setError('No se pudo abrir el teléfono. Marcá 911 desde tu celular.'));
  }}><span className="tile-icon"><Phone size={26} aria-hidden="true" /></span>Llamar al 911</a><p className="call-hint">Abre el teléfono. No activa el pánico.</p>{error && <p className="error-text" role="alert">{error}</p>}</div>;
}

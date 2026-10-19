import { useState } from 'react';
import { Phone } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { AppLauncher } from '@capacitor/app-launcher';

export function EmergencyCall() {
  const [error, setError] = useState('');
  return <div className="emergency-call"><a className="button subtle full" href="tel:911" onClick={event => {
    setError('');
    if (!Capacitor.isNativePlatform()) return;
    event.preventDefault();
    void AppLauncher.openUrl({ url: 'tel:911' }).then(result => { if (!result.completed) setError('No se pudo abrir el teléfono. Marcá 911 desde tu celular.'); }).catch(() => setError('No se pudo abrir el teléfono. Marcá 911 desde tu celular.'));
  }}><Phone size={24} aria-hidden="true" />Llamar al 911</a><p className="muted">Completá la llamada en el teléfono. El pánico se activa por separado.</p>{error && <p className="error-text" role="alert">{error}</p>}</div>;
}

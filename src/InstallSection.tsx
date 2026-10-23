import { fetchAndroidRelease } from './android-release';
import type { AndroidRelease } from '../shared/android-release';
import { useEffect, useState } from 'react';
import { appUrl, pagesMode, siteUrl } from './site-links';
import { ArrowRight, Download, Smartphone } from 'lucide-react';

export function InstallSection() {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [push, setPush] = useState(false);
  useEffect(() => {
    void fetchAndroidRelease().then(setRelease).catch(() => {});
    if (pagesMode) return;
    void fetch('/api/notifications/config').then(r => r.ok ? r.json() : null).then(r => setPush(Boolean(r?.web || r?.android))).catch(() => {});
  }, []);
  return <section className="site-section site-container" id="instalar"><span className="site-kicker">SIEMPRE A MANO</span><h2>MiBarrio en tu teléfono.</h2><div className="feature-grid"><article className="feature-card"><Smartphone /><h3>Android</h3><p>Instalá la APK del barrio o accedé desde Chrome. Ambas opciones usan las mismas cuentas y datos.</p>{release?.available ? <><a className="site-button dark small" href={release.url}><Download size={18} /> Descargar APK · {release.versionName}</a><p>Al instalar, Android puede pedirte permitir instalaciones desde este navegador. Después, las mejoras llegan solas: no hace falta volver a descargarla.</p><a className="site-link" href={siteUrl('/tutoriales/instalar')}>Ver la instalación paso a paso <ArrowRight size={16} /></a><details><summary>Verificar archivo</summary><p style={{ overflowWrap: 'anywhere' }}>SHA-256: {release.sha256}</p></details></> : <><p className="site-pill">APK pendiente de publicación</p></>}</article><article className="feature-card"><Smartphone /><h3>iPhone y iPad</h3><p>{'Abrí la app del barrio en Safari. Tocá Compartir → Agregar a pantalla de inicio y entrá desde el nuevo icono.'}</p><p>Para recibir notificaciones, necesitás iOS 16.4 o posterior y activar el permiso en Cuenta → Notificaciones.</p><a className="site-button light small" href={appUrl()}>Abrir versión web <ArrowRight size={18} /></a></article></div><p className="feature-status">{push ? 'Notificaciones configuradas: activalas y enviate una prueba en cada dispositivo. La recepción requiere conexión, sesión vigente y permisos.' : pagesMode ? 'Activá las notificaciones en Cuenta y enviate una prueba en cada dispositivo.' : 'Los canales de notificaciones todavía no están configurados en este entorno.'}</p></section>;
}

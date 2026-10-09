import { useEffect, useState } from 'react';
import { ArrowRight, Download, Smartphone } from 'lucide-react';

export function InstallSection() {
  const [release, setRelease] = useState<{ available: boolean; versionName?: string; sha256?: string }>({ available: false });
  const [push, setPush] = useState(false);
  useEffect(() => {
    void fetch('/api/releases/android').then(r => r.ok ? r.json() : null).then(r => { if (r) setRelease(r); }).catch(() => {});
    void fetch('/api/notifications/config').then(r => r.ok ? r.json() : null).then(r => setPush(Boolean(r?.web || r?.android))).catch(() => {});
  }, []);
  return <section className="site-section site-container" id="instalar"><span className="site-kicker">SIEMPRE A MANO</span><h2>MiBarrio en tu teléfono.</h2><div className="feature-grid"><article className="feature-card"><Smartphone /><h3>Android</h3><p>Instalá la APK del barrio o accedé desde Chrome. Ambas opciones usan las mismas cuentas y datos.</p>{release.available ? <><a className="site-button dark small" href="/downloads/mibarrio.apk"><Download size={18} /> Descargar APK · {release.versionName}</a><p>Al instalar, Android puede pedirte permitir instalaciones desde este navegador. Las actualizaciones se descargan desde aquí.</p><details><summary>Verificar archivo</summary><p style={{ overflowWrap: 'anywhere' }}>SHA-256: {release.sha256}</p></details></> : <p className="site-pill">APK pendiente de publicación</p>}</article><article className="feature-card"><Smartphone /><h3>iPhone y iPad</h3><p>Abrí esta web en Safari. Tocá Compartir → Agregar a pantalla de inicio. Entrá desde el nuevo icono y usá tu cuenta del barrio.</p><p>Para recibir notificaciones, necesitás iOS 16.4 o posterior y activar el permiso en Cuenta → Notificaciones.</p><a className="site-button light small" href="/app">Abrir versión web <ArrowRight size={18} /></a></article></div><p className="feature-status">{push ? 'Notificaciones configuradas: activalas y enviate una prueba en cada dispositivo. La recepción requiere conexión, sesión vigente y permisos.' : 'Los canales de notificaciones todavía no están configurados en este entorno.'}</p></section>;
}

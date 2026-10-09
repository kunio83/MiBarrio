import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { fetchAndroidRelease } from './android-release';
import { newerAndroidRelease, type AndroidRelease } from '../shared/android-release';

export function AndroidUpdates({ account }: { account: boolean }) {
  const [release, setRelease] = useState<AndroidRelease | null>(null), [version, setVersion] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const native = Capacitor.getPlatform() === 'android';
  async function check(manual = false) {
    setBusy(true);
    try {
      const [info, latest] = await Promise.all([App.getInfo(), fetchAndroidRelease()]);
      setVersion(info.version); setRelease(newerAndroidRelease(info.build, latest) ? latest : null);
      if (manual) setMessage(newerAndroidRelease(info.build, latest) ? 'Hay una nueva versión disponible.' : 'Tenés la última versión.');
    } catch { if (manual) setMessage('No se pudo comprobar. Revisá tu conexión y volvé a intentar.'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!native) return;
    void check();
    const listener = App.addListener('appStateChange', state => { if (state.isActive) void check(); });
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, 3600000);
    return () => { clearInterval(timer); void listener.then(handle => handle.remove()); };
  }, [native]);
  if (!native || (!release && !account)) return null;
  async function download() {
    try { const result = await AppLauncher.openUrl({ url: release!.url }); if (!result.completed) throw new Error(); }
    catch { setMessage('No se pudo abrir la descarga. Entrá a la web de MiBarrio para descargar la APK.'); }
  }
  return <aside className="notice compact" aria-label="Actualizaciones"><div>{release ? <><strong>Nueva versión {release.versionName}</strong><p>Descargala y confirmá la actualización en Android. Conservás tu cuenta.</p><button className="button primary" onClick={() => void download()}>Actualizar MiBarrio</button></> : <strong>MiBarrio {version}</strong>}{account && <button className="button subtle" disabled={busy} onClick={() => void check(true)}>{busy ? 'Buscando…' : 'Buscar actualización'}</button>}{message && <p role="status">{message}</p>}</div></aside>;
}

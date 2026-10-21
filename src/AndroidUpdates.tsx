import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { fetchAndroidRelease } from './android-release';
import { otaEnabled, currentNativeFingerprint, checkOta, otaStatus, applyOta } from './ota';
import { newerAndroidRelease, type AndroidRelease } from '../shared/android-release';
import { interfaceLabel } from '../shared/interface-revision';

export function AndroidUpdates({ account }: { account: boolean }) {
  const [release, setRelease] = useState<AndroidRelease | null>(null), [version, setVersion] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(() => otaStatus() === 'ready'), [applying, setApplying] = useState(false), checking = useRef(false), mounted = useRef(false);
  const native = Capacitor.getPlatform() === 'android';
  async function check(manual = false) {
    if (checking.current) return;
    checking.current = true;
    setBusy(true);
    try {
      const [info, latest] = await Promise.all([App.getInfo(), fetchAndroidRelease()]);
      const needsApk = newerAndroidRelease(info.build, latest) && (!otaEnabled() || latest.nativeFingerprint !== currentNativeFingerprint());
      if (!mounted.current) return;
      setVersion(info.version); setRelease(needsApk ? latest : null);
      const status = otaEnabled() ? await checkOta() : 'current';
      if (!mounted.current) return;
      setReady(status === 'ready');
      if (manual) setMessage(needsApk ? 'Hay una actualización de Android disponible.' : status === 'ready' ? 'Mejoras descargadas. Tocá Aplicar ahora.' : `Ya tenés la última versión (${interfaceLabel}).`);
    } catch { if (manual && mounted.current) setMessage('No se pudo comprobar. Revisá tu conexión y volvé a intentar.'); }
    finally { checking.current = false; if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    if (!native) return;
    mounted.current = true;
    void check();
    const listener = App.addListener('appStateChange', state => { if (state.isActive) void check(); });
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, 3600000);
    return () => { mounted.current = false; clearInterval(timer); void listener.then(handle => handle.remove()); };
  }, [native]);
  if (!native || (!release && !account)) return null;
  async function download() {
    try { const result = await AppLauncher.openUrl({ url: release!.url }); if (!result.completed) throw new Error(); }
    catch { setMessage('No se pudo abrir la descarga. Entrá a la web de MiBarrio para descargar la APK.'); }
  }
  async function apply() {
    setApplying(true); setMessage('Aplicando mejoras. MiBarrio se reinicia en unos segundos…');
    try { if (!await applyOta()) { setReady(false); setMessage('No había mejoras pendientes. Buscá actualización de nuevo.'); } }
    catch { setMessage('No se pudieron aplicar ahora. Cerrá MiBarrio desde las apps recientes y volvé a abrirla.'); }
    finally { if (mounted.current) setApplying(false); }
  }
  return <aside className="notice compact updates-card" aria-label="Actualizaciones"><div>
    <span className="interface-revision">MiBarrio · {interfaceLabel}</span>
    {version && <small className="apk-version">Instalación Android {version}</small>}
    {release ? <><strong>Nueva versión de Android {release.versionName}</strong><p>Descargala y confirmá la actualización en Android. Conservás tu cuenta.</p><button className="button primary" onClick={() => void download()}>Actualizar MiBarrio</button></>
      : ready ? <><strong>Mejoras descargadas</strong><p>Tocá Aplicar ahora. La app se reinicia sola en unos segundos y conservás tu cuenta.</p><button className="button primary" disabled={applying} onClick={() => void apply()}>{applying ? 'Aplicando…' : 'Aplicar ahora'}</button></>
      : otaEnabled() ? <p>Tenés la última versión. Las mejoras llegan solas; no hace falta reinstalar.</p> : null}
    {account && <button className="button subtle" disabled={busy || applying} onClick={() => void check(true)}>{busy ? 'Buscando mejoras…' : 'Buscar actualización'}</button>}
    {message && <p role="status">{message}</p>}
  </div></aside>;
}

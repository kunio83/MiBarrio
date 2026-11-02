import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { PublicSite } from './PublicSite';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-600.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/manrope/latin-800.css';
import './styles.css';
import './app-layout.css';
import './visits.css';
import './public-site.css';
import './notifications.css';
import './accessibility.css';
import './enrollment.css';
import './news.css';
import './incident-audio.css';
import 'leaflet/dist/leaflet.css';
import './ui.css';
import { nativePushListeners, setupWebWorker } from './notifications';
import { pagesMode } from './site-links';
import { listenAppLinks } from './app-links';
import { prepareOtaStart } from './ota';

const App = React.lazy(() => import('./App').then(module => ({ default: module.App })));
function Entry() {
  React.useEffect(() => { let disposed = false, cleanup: (() => void) | undefined; void listenAppLinks().then(fn => { if (disposed) fn(); else cleanup = fn; }); return () => { disposed = true; cleanup?.(); }; }, []);
  React.useEffect(() => {
    if (pagesMode || !('serviceWorker' in navigator)) return;
    const received = (e: MessageEvent) => { if (e.data?.type === 'mibarrio-push') window.dispatchEvent(new Event('mibarrio-push')); };
    navigator.serviceWorker.addEventListener('message', received);
    return () => navigator.serviceWorker.removeEventListener('message', received);
  }, []);
  React.useEffect(() => { if (pagesMode) return; let disposed = false, cleanup: (() => void) | undefined; void setupWebWorker().catch(() => {}); void nativePushListeners().then(fn => { if (disposed) fn(); else cleanup = fn; }).catch(() => {}); return () => { disposed = true; cleanup?.(); }; }, []);
  const [url, setUrl] = React.useState(() => new URL(location.href));
  React.useEffect(() => { const update = () => setUrl(new URL(location.href)); window.addEventListener('hashchange', update); window.addEventListener('popstate', update); return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update); }; }, []);
  const privateRoute = !pagesMode && (Capacitor.isNativePlatform() || /^\/app\/?$/.test(url.pathname) || url.searchParams.has('invitation') || new URLSearchParams(url.hash.slice(1)).has('visita') || /^\/pase\/[A-Za-z0-9_-]{43}\/?$/.test(url.pathname));
  return privateRoute ? <React.Suspense fallback={<div className="loading"><p>Abriendo MiBarrio…</p></div>}><App /></React.Suspense> : <PublicSite />;
}
async function start() {
  try { await prepareOtaStart(); } catch { /* Keep bundled / current app usable if update staging fails. */ }
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Entry /></React.StrictMode>);
}
void start();

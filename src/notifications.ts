import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { api } from './api';

export type PushConfig = { web: boolean; android: boolean; publicKey: string | null };
export function deviceId() {
  let id = localStorage.getItem('mibarrio-push-device');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('mibarrio-push-device', id); } return id;
}
export const nativePushConfigured = () => import.meta.env.VITE_NATIVE_PUSH_CONFIGURED === 'true';
export const nativePush = () => Capacitor.getPlatform() === 'android';
export function webPushSupported() { return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
export const optedIn = (user: string) => localStorage.getItem(`mibarrio-push-${user}`) === 'yes';
function applicationKey(value: string) { const raw = atob(value.replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(raw, c => c.charCodeAt(0)); }
export async function setupWebWorker() { if (!Capacitor.isNativePlatform() && window.isSecureContext && 'serviceWorker' in navigator) await navigator.serviceWorker.register('/sw.js', { scope: '/' }); }
async function saveWeb(config: PushConfig) {
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(config.publicKey!) });
  await api('/notifications/devices', 'POST', { id: deviceId(), kind: 'web', subscription: subscription.toJSON(), label: 'Navegador / web instalada' });
}
async function saveNative() {
  await PushNotifications.createChannel({ id: 'mibarrio-panico-v2', name: 'Pánico del barrio', description: 'Pánicos comunitarios urgentes', importance: 5, vibration: true, lights: true, lightColor: '#D51F32', visibility: 0, sound: 'mibarrio_panico.wav' });
  await PushNotifications.createChannel({ id: 'mibarrio-alertas', name: 'Avisos de MiBarrio', description: 'Pánicos, alertas y visitas del barrio', importance: 5, vibration: true, visibility: 0 });
  await new Promise<void>((resolve, reject) => {
    const handles: { remove: () => Promise<void> }[] = [];
    const cleanup = () => { clearTimeout(timer); for (const handle of handles) void handle.remove(); };
    const timer = setTimeout(() => { cleanup(); reject(new Error('No se pudo registrar este teléfono. Revisá Firebase y la conexión.')); }, 20000);
    void (async () => {
      handles.push(await PushNotifications.addListener('registration', token => { void api('/notifications/devices', 'POST', { id: deviceId(), kind: 'android', token: token.value, label: 'APK Android' }).then(() => { cleanup(); resolve(); }).catch(e => { cleanup(); reject(e); }); }));
      handles.push(await PushNotifications.addListener('registrationError', () => { cleanup(); reject(new Error('Firebase no pudo registrar el teléfono.')); }));
      await PushNotifications.register();
    })().catch(e => { cleanup(); reject(e); });
  });
}
export async function enablePush(config: PushConfig, user: string, prompt = true) {
  if (nativePush()) {
    if (!nativePushConfigured()) throw new Error('Actualizá MiBarrio para activar notificaciones en este teléfono.');
    if (!config.android) throw new Error('Firebase todavía no está configurado en el servidor.');
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive !== 'granted' && prompt) permission = await PushNotifications.requestPermissions();
    if (permission.receive !== 'granted') throw new Error('Activá el permiso de notificaciones en los ajustes del teléfono.');
    await saveNative();
  } else {
    if (!webPushSupported()) throw new Error('En iPhone agregá MiBarrio a la pantalla de inicio y abrilo desde su icono (iOS 16.4 o posterior).');
    if (!config.web || !config.publicKey) throw new Error('Web Push todavía no está configurado en el servidor.');
    const permission = prompt ? await Notification.requestPermission() : Notification.permission;
    if (permission !== 'granted') throw new Error('El navegador no tiene permiso de notificaciones. Revisá los permisos del sitio.');
    await setupWebWorker(); await saveWeb(config);
  }
  localStorage.setItem(`mibarrio-push-${user}`, 'yes');
}
export async function disablePush(user: string) {
  await api(`/notifications/devices/${deviceId()}`, 'DELETE');
  localStorage.removeItem(`mibarrio-push-${user}`);
  if (nativePush()) { await PushNotifications.unregister(); await PushNotifications.removeAllDeliveredNotifications(); }
  else if ('serviceWorker' in navigator) { const registration = await navigator.serviceWorker.getRegistration('/'); await (await registration?.pushManager.getSubscription())?.unsubscribe(); for (const notification of await registration?.getNotifications() ?? []) notification.close(); }
}
export async function nativePushListeners() {
  if (!nativePush() || !nativePushConfigured()) return () => {};
  // With the app on screen Android does not show the notification itself, so the app announces it.
  const received = await PushNotifications.addListener('pushNotificationReceived', notification => {
    window.dispatchEvent(new CustomEvent('mibarrio-push-visible', { detail: { title: notification.title ?? 'MiBarrio', body: notification.body ?? '' } }));
    window.dispatchEvent(new Event('mibarrio-push'));
  });
  const action = await PushNotifications.addListener('pushNotificationActionPerformed', result => {
    const url = String(result.notification.data?.url ?? '/app');
    if (!/^\/app(?:\?|$)/.test(url)) return;
    history.replaceState(history.state, '', url); window.dispatchEvent(new Event('mibarrio-open-notification')); window.dispatchEvent(new PopStateEvent('popstate'));
  });
  return () => { void received.remove(); void action.remove(); };
}

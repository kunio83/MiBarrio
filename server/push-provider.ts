import webpush from 'web-push';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import type { PushSender } from './notifications.js';

export function pushProvider(env = process.env): PushSender {
  const web = !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
  if (web) webpush.setVapidDetails(env.VAPID_SUBJECT!, env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!);
  const android = !!env.FCM_SERVICE_ACCOUNT_JSON;
  const firebase = android ? getApps().find(a => a.name === 'mibarrio') ?? initializeApp({ credential: cert(JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON!)) }, 'mibarrio') : undefined;
  return { web, android, publicKey: web ? env.VAPID_PUBLIC_KEY! : null, async send(kind, address, payload) {
    if (kind === 'web' && web) {
      await webpush.sendNotification(JSON.parse(address), JSON.stringify(payload), { TTL: 300, urgency: 'high', timeout: 15000 }); return;
    }
    if (kind === 'android' && firebase) {
      const panic = payload.severity === 'panic';
      await getMessaging(firebase).send({ token: JSON.parse(address).token, notification: { title: payload.title, body: payload.body }, data: { url: payload.url, recipientId: payload.recipientId, eventId: payload.eventId, severity: payload.severity }, android: { priority: 'high', ttl: 300000, notification: { channelId: panic ? 'mibarrio-panico-v2' : 'mibarrio-alertas', tag: payload.tag, icon: 'ic_notification', ...(panic ? { sound: 'mibarrio_panico', vibrateTimingsMillis: [0, 500, 150, 500, 150, 500] } : { defaultSound: true, defaultVibrateTimings: true }), visibility: 'private' } } }); return;
    }
    throw Object.assign(new Error('Canal no configurado'), { statusCode: 503 });
  } };
}

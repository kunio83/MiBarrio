import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { Position } from '../shared/types';

function point(p: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }): Position {
  return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, measuredAt: new Date(p.timestamp).toISOString(), source: 'device' };
}
export async function getPosition(): Promise<Position> {
  if (Capacitor.isNativePlatform()) {
    await Geolocation.requestPermissions();
    return point(await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }));
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Ubicación no disponible.'));
    navigator.geolocation.getCurrentPosition(p => resolve(point(p)), () => reject(new Error('Sin ubicación. Revisá los permisos.')), { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
  });
}
// Both platforms track only while the app is visible; no background service yet.
export function watchPosition(onPoint: (p: Position) => void, onError: () => void): () => void {
  if (!Capacitor.isNativePlatform()) {
    if (!navigator.geolocation) { onError(); return () => {}; }
    const id = navigator.geolocation.watchPosition(p => onPoint(point(p)), onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }
  let disposed = false;
  let id: string | undefined;
  void Geolocation.requestPermissions().then(() => {
    if (disposed) return;
    return Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 15000, minimumUpdateInterval: 12000 }, (p, error) => {
      if (disposed) return;
      if (error || !p) onError(); else onPoint(point(p));
    });
  }).then(value => {
    id = value;
    if (disposed && id) void Geolocation.clearWatch({ id });
  }).catch(() => { if (!disposed) onError(); });
  return () => { disposed = true; if (id) void Geolocation.clearWatch({ id }); };
}

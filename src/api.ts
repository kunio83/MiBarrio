import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { nativeServer } from './native-server';
export function applicationOrigin(): string {
  return Capacitor.isNativePlatform() ? nativeServer(import.meta.env.VITE_NATIVE_API_URL) : location.origin;
}
export class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (Capacitor.isNativePlatform()) {
    let origin: string;
    try { origin = nativeServer(import.meta.env.VITE_NATIVE_API_URL); }
    catch (e) { throw new ApiError((e as Error).message, 0); }
    let native;
    try {
      native = await CapacitorHttp.request({ url: `${origin}/api${path}`, method,
        headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, data: body,
        responseType: 'json', connectTimeout: 15000, readTimeout: 15000, disableRedirects: true });
    } catch { throw new ApiError('Sin conexión. La acción no está confirmada.', 0); }
    if (native.status < 200 || native.status >= 300) throw new ApiError(native.data?.error ?? 'No se pudo completar la acción.', native.status);
    return native.data as T;
  }
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
  } catch { throw new ApiError('No pudimos contactar al servidor. Tu acción no está confirmada; revisá la conexión y volvé a intentar.', 0); }
  const result = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new ApiError(result.error ?? 'No se pudo completar la acción.', response.status);
  return result as T;
}

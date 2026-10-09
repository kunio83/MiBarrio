import { parseAndroidRelease } from '../shared/android-release';
export const androidManifestUrl = import.meta.env.VITE_ANDROID_RELEASE_URL || 'https://kunio83.github.io/MiBarrio/downloads/android.json';
export const androidDownloadUrl = new URL('mibarrio.apk', androidManifestUrl).href;
export async function fetchAndroidRelease() {
  const response = await fetch(androidManifestUrl, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('No se pudo consultar la actualización.');
  return parseAndroidRelease(await response.json(), androidManifestUrl);
}

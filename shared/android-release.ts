export const androidAppId = 'app.mibarrio.mobile';
export type AndroidRelease = { available: true; appId: string; versionCode: number; versionName: string; sha256: string; size: number; publishedAt: string; url: string; pushConfigured: boolean; nativeFingerprint?: string };
export function parseAndroidRelease(value: unknown, manifestUrl: string): AndroidRelease {
  const r = value as AndroidRelease;
  const manifest = new URL(manifestUrl);
  if (!r || r.available !== true || r.appId !== androidAppId || !Number.isInteger(r.versionCode) || r.versionCode < 1 || r.versionCode > 2100000000 || !/^\d+\.\d+\.\d+(?:-r\d+)?$/.test(r.versionName) || !/^[a-f0-9]{64}$/.test(r.sha256) || !Number.isSafeInteger(r.size) || r.size < 100000 || !Number.isFinite(Date.parse(r.publishedAt)) || typeof r.url !== 'string') throw new Error('Versión Android inválida.');
  const url = new URL(r.url, manifest);
  if (manifest.protocol !== 'https:' || url.origin !== manifest.origin || url.username || url.password || !url.pathname.startsWith(new URL('.', manifest).pathname) || !url.pathname.endsWith('.apk')) throw new Error('Descarga Android inválida.');
  return { ...r, url: url.href };
}
export const newerAndroidRelease = (installedBuild: string, release: AndroidRelease) => /^\d+$/.test(installedBuild) && release.versionCode > Number(installedBuild);

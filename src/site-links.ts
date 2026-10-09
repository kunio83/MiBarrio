export const pagesMode = import.meta.env.VITE_PAGES_MODE === 'true';
export function siteUrl(path: string) { return `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`; }
export function sitePath() {
  const prefix = import.meta.env.BASE_URL.replace(/\/$/, '');
  const path = prefix && location.pathname.startsWith(`${prefix}/`) ? location.pathname.slice(prefix.length) : location.pathname;
  return path.replace(/\/$/, '') || '/';
}
export function serverOrigin(): string | null {
  if (!pagesMode) return location.origin;
  try {
    const url = new URL(import.meta.env.VITE_APP_URL);
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}
export function appUrl() { return serverOrigin() ? `${serverOrigin()}/app` : siteUrl('/acceder'); }

import { visitToken } from './visits';

// Accept only this installation's HTTPS links; never navigate the WebView to a remote URL.
export function memberAppPath(value: string, origin: string): string | null {
  try {
    const url = new URL(value), trusted = new URL(origin);
    if (url.origin !== trusted.origin || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/app') return null;
    if (url.hash) {
      const fragment = new URLSearchParams(url.hash.slice(1)), enrollment = fragment.get('alta');
      if (!url.search && [...fragment.keys()].length === 1 && enrollment && /^[A-Za-z0-9_-]{43}$/.test(enrollment)) return '/app#alta=' + enrollment;
      const token = visitToken(value, origin);
      return token ? `/app#pase=${token}` : null;
    }
    const keys = [...url.searchParams.keys()];
    if (!keys.length) return '/app';
    if (keys.length !== 1) return null;
    const incident = url.searchParams.get('incident');
    if (incident && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(incident)) return `/app?incident=${incident}`;
    const section = url.searchParams.get('section');
    return section && ['visits', 'notifications', 'news', 'news-porter', 'news-community', 'news-report'].includes(section) ? `/app?section=${section}` : null;
  } catch { return null; }
}

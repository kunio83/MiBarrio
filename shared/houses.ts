import type { House } from './types';

export function coordinates(value: string): { lat: number | null; lng: number | null } {
  if (!value.trim()) return { lat: null, lng: null };
  let pair = value.trim();
  if (pair.startsWith('http')) {
    const url = new URL(pair);
    if (!['www.google.com', 'google.com', 'maps.google.com', 'www.google.com.ar', 'google.com.ar'].includes(url.hostname) || url.protocol !== 'https:') throw new Error('Copiá las coordenadas o un enlace completo de Google Maps. Los enlaces cortos no se resuelven.');
    // Camera coordinates after @ are not necessarily the selected house pin.
    pair = url.searchParams.get('query') ?? url.searchParams.get('q') ?? '';
    if (!pair && url.pathname.startsWith('/maps/search/')) pair = decodeURIComponent(url.pathname.slice('/maps/search/'.length)).replaceAll('+', ' ');
    const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.pathname);
    if (pin) pair = `${pin[1]},${pin[2]}`;
  }
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(pair);
  if (!match) throw new Error('Usá latitud, longitud con punto decimal. Ejemplo: -34.9, -58.6. En Maps, copiá las coordenadas del punto.');
  const lat = Number(match[1]), lng = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Coordenadas fuera de rango.');
  return { lat, lng };
}
export const houseMapUrl = (h: House) => h.lat === null || h.lng === null ? null : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.lat},${h.lng}`)}`;

export function parseHousesCsv(input: string): House[] {
  if (input.length > 512000) throw new Error('El archivo es demasiado grande. Importá hasta 1000 casas por carga.');
  const source = input.replace(/^\uFEFF/, '');
  const delimiter = source.split(/\r?\n/, 1)[0]!.includes(';') ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else if (!quoted && cell.length) throw new Error('Comillas inválidas en el CSV.');
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(cell); if (row.some(c => c.trim())) rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('Hay comillas sin cerrar en el CSV.');
  row.push(cell); if (row.some(c => c.trim())) rows.push(row);
  const header = rows.shift()?.map(c => c.trim().toLowerCase());
  if (!header || header.join(',') !== 'casa,nombre,latitud,longitud') throw new Error('Encabezado requerido: casa,nombre,latitud,longitud.');
  if (!rows.length || rows.length > 1000) throw new Error('Importá entre 1 y 1000 casas por carga.');
  const codes = new Set<string>();
  return rows.map((r, i) => {
    if (r.length !== 4) throw new Error(`Fila ${i + 2}: deben ser 4 columnas.`);
    const [code, label, lat, lng] = r.map(c => c.trim()) as [string, string, string, string];
    if (!code || code.length > 40 || !label || label.length > 100) throw new Error(`Fila ${i + 2}: revisá casa y nombre.`);
    if (codes.has(code)) throw new Error(`Casa repetida: ${code}.`);
    codes.add(code);
    if (Boolean(lat) !== Boolean(lng)) throw new Error(`Fila ${i + 2}: faltan coordenadas.`);
    return { code, label, ...coordinates(lat ? `${lat},${lng}` : '') };
  });
}

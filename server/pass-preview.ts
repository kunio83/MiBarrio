import type { Express, Response } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import QRCode from 'qrcode';
import { visitLink } from '../shared/visits.js';
import { Store, tokenHash } from './store.js';

// A guest's pass link (/pase/<token>) gets a WhatsApp link preview whose image is the QR itself, so one message
// carries both: the link and the QR. WhatsApp reads the Open Graph tags from the first HTML response, which is why
// the token travels in the path here instead of after a "#" (a hash never reaches the server).
// The token is never logged by MiBarrio; responses are noindex and send no referrer.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const W = 1200, H = 630; // Landscape, so WhatsApp shows a large preview instead of a small thumbnail.
const zone = 'America/Argentina/Buenos_Aires';
const clock = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: zone, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
const escape = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// Minimal grayscale PNG: white canvas, black QR modules centered with a quiet zone of 4 modules.
export function qrPng(text: string) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' }), size = qr.modules.size, total = size + 8;
  const scale = Math.floor((H - 40) / total), side = total * scale, left = Math.floor((W - side) / 2), top = Math.floor((H - side) / 2);
  const raw = Buffer.alloc((W + 1) * H, 255);
  for (let y = 0; y < H; y++) {
    raw[y * (W + 1)] = 0;
    const my = Math.floor((y - top) / scale) - 4;
    if (my < 0 || my >= size) continue;
    for (let x = 0; x < W; x++) { const mx = Math.floor((x - left) / scale) - 4; if (mx >= 0 && mx < size && qr.modules.get(my, mx)) raw[y * (W + 1) + 1 + x] = 0; }
  }
  const chunk = (type: string, data: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4, 'ascii'); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data]))); return Buffer.concat([head, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export function registerPassPreview(app: Express, store: Store, publicOrigin?: string) {
  const shell = () => { const file = resolve('dist/index.html'); return existsSync(file) ? readFileSync(file, 'utf8') : '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>MiBarrio</title></head><body><div id="root"></div></body></html>'; };
  const origin = (req: { protocol: string; get(name: string): string | undefined }) => publicOrigin ?? `${req.protocol}://${req.get('host')}`;
  const usableVisit = (token: string) => {
    if (!TOKEN.test(token)) return null;
    const row = store.get('SELECT id FROM visits WHERE token_hash=?', tokenHash(token)); if (!row) return null;
    const v = store.visit(String(row.id)); return ['authorized', 'scheduled'].includes(v.state) ? v : null;
  };
  const privateHeaders = (res: Response) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  app.get('/pase/:token', (req, res) => {
    const token = String(req.params.token), v = usableVisit(token), name = String(store.get('SELECT name FROM neighborhood WHERE id=1')?.name ?? 'MiBarrio');
    const base = origin(req), url = `${base}/pase/${token}`;
    // Unknown, cancelled or expired passes get a generic preview: the link reveals nothing about a visit.
    const description = v ? `Mostrá este QR en portería. Válido del ${clock(v.startsAt)} al ${clock(v.endsAt)}.` : 'Abrí el enlace para ver tu pase.';
    const tags = [`<meta property="og:type" content="website" />`, `<meta property="og:title" content="${escape(`Pase de visita · ${name}`)}" />`, `<meta property="og:description" content="${escape(description)}" />`, `<meta property="og:url" content="${escape(url)}" />`, `<meta name="robots" content="noindex, nofollow" />`, `<meta name="referrer" content="no-referrer" />`,
      ...(v ? [`<meta property="og:image" content="${escape(`${url}/qr.png`)}" />`, `<meta property="og:image:type" content="image/png" />`, `<meta property="og:image:width" content="${W}" />`, `<meta property="og:image:height" content="${H}" />`, `<meta property="og:image:alt" content="Código QR del pase de visita" />`, `<meta name="twitter:card" content="summary_large_image" />`] : [])];
    privateHeaders(res).type('html').send(shell().replace('</head>', `${tags.join('\n')}\n</head>`));
  });
  app.get('/pase/:token/qr.png', (req, res) => {
    const token = String(req.params.token), v = usableVisit(token);
    if (!v) { privateHeaders(res).status(404).type('text').send('Pase no disponible.'); return; }
    privateHeaders(res).set('Cache-Control', 'private, max-age=300').type('png').send(qrPng(visitLink(token, origin(req))));
  });
}

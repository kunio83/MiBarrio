import { copyFileSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { guides } from '../src/tutorials.js';

// Pages has no server-side route fallback: publish an entry for every public route.
const output = process.env.PAGES_OUT_DIR || 'dist';
const html = readFileSync(join(output, 'index.html'), 'utf8').replace(/\s*<link rel="manifest"[^>]*>/, '');
writeFileSync(join(output, 'index.html'), html);
for (const route of ['tutoriales', 'acceder', 'app', ...guides.map(g => `tutoriales/${g.id}`)]) {
  const directory = join(output, route); mkdirSync(directory, { recursive: true });
  copyFileSync(join(output, 'index.html'), join(directory, 'index.html'));
}
// This host contains presentation/tutorials, not the authenticated PWA or its push worker.
rmSync(join(output, 'sw.js'), { force: true }); rmSync(join(output, 'manifest.webmanifest'), { force: true });
writeFileSync(join(output, '.nojekyll'), '');

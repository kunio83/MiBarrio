import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nativeFingerprint } from './scripts/native-fingerprint.mjs';

export default defineConfig({
  base: process.env.PAGES_BASE_PATH || '/',
  define: { __NATIVE_FINGERPRINT__: JSON.stringify(nativeFingerprint()), __WEB_VERSION__: JSON.stringify(process.env.GITHUB_SHA ? 'ota-'+process.env.GITHUB_SHA : 'local') },
  build: { outDir: process.env.PAGES_OUT_DIR || 'dist' },
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3001' } },
});

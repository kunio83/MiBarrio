import type { CapacitorConfig } from '@capacitor/cli';
import '@capgo/capacitor-updater';

const config: CapacitorConfig = {
  appId: 'app.mibarrio.mobile',
  appName: 'MiBarrio',
  appendUserAgent: ' MiBarrio/0.1',
  webDir: 'dist',
  android: { backgroundColor: '#f5f6f0' },
  plugins: { CapacitorUpdater: { autoUpdate: false, statsUrl: '', updateUrl: '', channelUrl: '', appReadyTimeout: 30000, resetWhenUpdate: true, keepUrlPathAfterReload: true } },
};
export default config;

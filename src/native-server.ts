export function nativeServer(value: string | undefined): string {
  if (!value) throw new Error('Falta configurar el servidor de esta APK.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('La APK necesita la dirección HTTPS del servidor, sin rutas ni credenciales.');
  }
  return url.origin;
}

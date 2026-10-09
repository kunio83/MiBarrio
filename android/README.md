# Android e iOS

MiBarrio usa Capacitor 8, paquete `app.mibarrio.mobile`. La APK empaqueta la interfaz y consume la misma API HTTPS que Chrome. Las cuentas y datos se comparten; los cambios de interfaz requieren actualizar la APK.

Usar el Action **Publicar APK Android**, con JDK 21/SDK 36, Firebase y firma estable. Conserva el artefacto y lo publica en `/downloads/mibarrio.apk`. La sección Instalar de la web muestra el enlace cuando existe un archivo publicado. Ver [DEPLOY.md](../DEPLOY.md) para configurar todo.

La firma privada se conserva en `data/android-signing/`. Guardar backup del JKS y las contraseñas; no cambiar la firma entre actualizaciones. No subir claves a Git.

## Compilación local

Requiere JDK 21, Android SDK 36 y `google-services.json` del paquete correcto. Definir `VITE_NATIVE_API_URL` con el dominio real HTTPS y las variables de firma `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. El path del keystore es relativo a `android/app` o absoluto.

```powershell
pnpm android:sync
Set-Location android
.\gradlew.bat assembleRelease
```

Salida: `android/app/build/outputs/apk/release/app-release.apk`. No compilar con localhost para los vecinos.

## Notificaciones

Cuenta → Notificaciones → Activar → Enviar prueba. FCM envía un payload de notificación para que Android lo muestre con la app cerrada. Android 13+ pide permiso; forzar detención desde Ajustes impide recepción hasta abrir la aplicación. Canal `mibarrio-alertas`. El mensaje no expone nombre, GPS ni nota privada en pantalla bloqueada.

Probar en teléfonos reales: sesión, cierre/reapertura, notificación con pantalla bloqueada, toque al aviso, cámara QR, compartir, GPS, desconexión y actualización. La sesión vence a siete días y se renueva al volver a ingresar.

## iOS

Safari → Compartir → Agregar a pantalla de inicio. Abrir desde el icono y activar notificaciones. Requiere iOS 16.4+ para Web Push; no necesita cuenta de desarrollador Apple. No se generó un paquete iOS ni se publicó en App Store.

Referencias: [Capacitor Push](https://capacitorjs.com/docs/apis/push-notifications), [Web Push en iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

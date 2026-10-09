# Android

Cada push a `main` ejecuta `pages.yml`: primero genera una APK release firmada y luego publica la web, la APK y `downloads/android.json` juntos en GitHub Pages. Puede repetirse manualmente desde Actions. No depende del deploy de Railway.

La firma usa los secrets existentes `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_PASSWORD`. No reemplazar la clave: es necesaria para actualizar instalaciones existentes. `APP_ORIGIN` apunta al servidor HTTPS. El build instala los plugins con `pnpm android:sync` y verifica firma, paquete y versionCode antes de publicar.

`versionCode = 100000 + run_number * 100 + run_attempt`; versionName `0.2.run_number` (sufijo `-rN` para reintentos). Mantener este contador o migrarlo aumentando el versionCode. La app consulta el manifiesto al abrirse, volver al primer plano y cada hora; Cuenta permite buscar manualmente. Solo ofrece versiones superiores. Abre la descarga en el navegador: Android exige confirmar la instalacion. Conserva cuenta y datos del mismo paquete firmado. No instala silenciosamente.

Firebase es opcional para compilar, obligatorio para notificaciones nativas: secret GitHub `ANDROID_GOOGLE_SERVICES_JSON` para `app.mibarrio.mobile` y variable Railway `FCM_SERVICE_ACCOUNT_JSON`. Cuando falta el primero, el APK deshabilita el registro push y debe actualizarse tras configurarlo. No publicar claves privadas ni google-services.json en el repositorio. iOS usa Safari y Agregar a pantalla de inicio.

Descarga: https://kunio83.github.io/MiBarrio/downloads/mibarrio.apk
Manifiesto: https://kunio83.github.io/MiBarrio/downloads/android.json

# Publicar MiBarrio en Railway

La web institucional, los tutoriales, la API, el worker push y la descarga de Android se sirven en **un único servicio**. No se necesita Redis ni una base adicional: esta versión usa SQLite con cola persistente. Configurar una sola réplica y mantener el servicio encendido; desactivar Serverless/App Sleeping para que el worker procese avisos sin tráfico web.

## 1. Railway

Crear un proyecto propio para MiBarrio, un servicio vacío y un volumen montado en `/app/data`. Generar el dominio HTTPS del servicio (o conectar el propio). No activar además el autodeploy del conector GitHub si se utiliza nuestro Action; evita despliegues duplicados.

Variables del servicio:

| Variable | Valor |
| --- | --- |
| `APP_ORIGIN` | URL HTTPS, sin ruta ni barra final |
| `HOST` | `0.0.0.0` |
| `DATA_DIR` | `/app/data` |
| `NODE_ENV` | `production` |
| `RAILWAY_RUN_UID` | `0`, para escribir en el volumen montado por Railway |
| `VAPID_PUBLIC_KEY` | Valor generado localmente |
| `VAPID_PRIVATE_KEY` | Valor generado localmente; privado |
| `VAPID_SUBJECT` | `mailto:` seguido del correo de contacto del administrador |
| `FCM_SERVICE_ACCOUNT_JSON` | JSON privado de Firebase, en una sola variable |
| `APK_UPLOAD_TOKEN` | Token generado localmente, compartido con GitHub |

Este servicio usa `PORT=3001`, igual que el puerto configurado en su dominio de Railway. No usar `--demo` en producción. Las claves VAPID y el token ya generados están en `data/deploy-secrets.env`, ignorado por Git. Guardar copia privada; no regenerar VAPID con dispositivos inscritos.

El volumen conserva base, clave de QR, cola y APK. Activar backups del volumen y guardar copias fuera de Railway. [Volúmenes y permisos oficiales](https://docs.railway.com/volumes).

## 2. Firebase (Android)

1. Crear un proyecto Firebase y registrar una aplicación Android con paquete **`app.mibarrio.mobile`**.
2. Descargar `google-services.json`. Guardarlo localmente en `android/app/google-services.json` (ignorado). Este archivo se usa al compilar, no es la cuenta de servicio.
3. En Configuración del proyecto → Cuentas de servicio, generar una clave privada de Firebase Admin. Cargar su JSON en `FCM_SERVICE_ACCOUNT_JSON` de Railway, no en GitHub ni en el código público.
4. Habilitar la API Firebase Cloud Messaging HTTP v1 del mismo proyecto.

Web Push usa VAPID y no necesita la configuración Android. La APK necesita Firebase y una URL real del servidor para poder iniciar sesión y recibir avisos.

## 3. GitHub Actions

En el repositorio → Settings → Secrets and variables → Actions, agregar **variables del repositorio**:

| Variable | Valor |
| --- | --- |
| `APP_ORIGIN` | Misma URL que Railway |
| `RAILWAY_SERVICE_ID` | ID del servicio |
| `RAILWAY_ENVIRONMENT_ID` | ID del entorno, normalmente production |
| `ANDROID_RELEASE_ENABLED` | `true` cuando estén completos Firebase y la firma |

Secrets del repositorio:

| Secret | Contenido |
| --- | --- |
| `RAILWAY_TOKEN` | Project Token del proyecto y entorno MiBarrio |
| `ANDROID_GOOGLE_SERVICES_JSON` | Contenido completo de `google-services.json` |
| `APK_UPLOAD_TOKEN` | Mismo token que Railway |
| `ANDROID_KEYSTORE_BASE64` | JKS de firma codificado en base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Contraseña del JKS |
| `ANDROID_KEY_PASSWORD` | Contraseña de la clave |

La firma estable se generó en `data/android-signing/`. Conservar backup privado del JKS y `credentials.json`: las actualizaciones deben usar esa misma firma. `scripts/github-release-secrets.mjs` carga firma y token desde esos archivos mediante entrada estándar, sin imprimir secretos. Si existe `android/app/google-services.json`, también lo carga.

`Deploy Railway` ejecuta build y tests, envía el Docker al servicio y comprueba que `/api/status` publique el SHA del commit enviado. Se ejecuta con pushes a `main` que cambien `server`, `shared`, interfaz/recursos de la app, dependencias, Docker o configuración de despliegue. Cambios solo de documentación no lo activan. También puede iniciarse manualmente. Se omite mientras no exista `RAILWAY_SERVICE_ID`.

`Publicar APK Android` compila con JDK 21/SDK 36, firma, conserva el artefacto en GitHub y lo publica por API autenticada. Se puede ejecutar manualmente o después del deploy exitoso con `ANDROID_RELEASE_ENABLED=true`. La web muestra la descarga solo cuando existe un archivo publicado. Los secretos de Firebase Admin permanecen exclusivamente en Railway.

No configurar reglas de aprobación del environment `production` si se quiere despliegue automático sin intervención.

## 4. Primer administrador

El primer arranque crea el administrador si están configurados `ADMIN_EMAIL`, `ADMIN_NAME` y `ADMIN_PIN`. Si ya existe un administrador activo, no modifica su cuenta ni su PIN. El PIN inicial se genera localmente y queda en `data/admin-access.json` (ignorado por Git). Después de confirmar el ingreso, retirar las tres variables de Railway. No publicarlo en el repositorio ni en capturas. También se puede crear manualmente desde SSH con el comando siguiente, que rechaza una segunda creación. No usar pre-deploy porque Railway no monta el volumen allí.

```sh
node --import tsx server/bootstrap.ts
```

Retirar las variables `ADMIN_*` al terminar. Ingresar en `/app`, preparar las 33 casas, ubicar los pines, invitar a portería y vecinos. No subir la base piloto con cuentas ficticias.

## 5. Prueba real antes de habilitar el barrio

Con dos vecinos de prueba y una cuenta de portería:

1. Abrir web desde Chrome y activar Cuenta → Notificaciones; enviar prueba con la app minimizada.
2. Instalar APK, ingresar, habilitar permiso y enviar prueba con la app cerrada y teléfono bloqueado. No forzar detención desde Ajustes.
3. En iPhone/iPad con iOS 16.4+, Safari → Compartir → Agregar a pantalla de inicio; ingresar desde el icono y activar notificaciones.
4. Verificar alerta privada solo al seleccionado; pánico a todos los demás activos; avisos de portería al barrio; visita nueva a portería e ingreso/salida al anfitrión.
5. Abrir cada notificación y comprobar el incidente o la sección correcta. Confirmar lectura desde la app.
6. Probar bajas, cierre de sesión, permisos denegados, pérdida de conexión y reinicio de Railway. Hacer backup y restaurar en un entorno aislado.

El proveedor puede aceptar un push que el sistema operativo no muestra. Los avisos vencen a los cinco minutos para evitar alarmas antiguas tras recuperar conexión. No molestar, ahorro de batería, detención forzada o pérdida de red afectan recepción. GPS sigue requiriendo app visible.

Las suscripciones se vinculan a la sesión de siete días: vencimiento, logout o baja detienen nuevos envíos. Volver a ingresar renueva el dispositivo si ya estaba habilitado; verificar y enviar prueba. Esta restricción debe explicarse a los vecinos y revisarse antes de depender del sistema durante periodos largos sin abrir la app.

En iOS se ofrece la web instalada en inicio. No se distribuye un equivalente de APK ni se requiere cuenta de desarrollador Apple para Web Push de una PWA. [Documentación WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

## Presentación y tutoriales en GitHub Pages

Pages puede publicar `/MiBarrio/` y sus tutoriales. El Action `Publicar presentación en Pages` compila Vite con ese prefijo y genera un HTML para cada ruta pública. En Settings → Pages, seleccionar **GitHub Actions** como origen; no publicar `main / (root)` porque contiene código TypeScript sin compilar.

Pages no ejecuta Node, SQLite ni el worker de notificaciones. La aplicación autenticada y su PWA siguen en Railway. Hasta configurar `APP_ORIGIN` en las variables del repositorio, Acceder muestra un aviso de acceso pendiente. Luego, volver a ejecutar el Action de Pages: Acceder apuntará a `APP_ORIGIN/app`. La descarga Android y la instalación iOS se ofrecen desde ese servidor.

El sitio de Pages es público aunque el repositorio sea privado. Solo se publica el build de presentación y capturas ficticias, sin base ni credenciales. Los permisos de vecinos y portería se verifican en el servidor de la app.

## Servicio configurado

- Proyecto: [MiBarrio en Railway](https://railway.com/project/5e76178d-f924-487f-9435-612dda6827d9).
- Servicio: `mibarrio-api`, entorno `production`, una réplica, sin suspensión.
- Dominio: `https://mibarrio-api-production.up.railway.app`.
- Volumen: `/app/data` (SQLite, clave QR, cola y APK).
- VAPID y token de publicación de APK configurados; Firebase Android requiere su cuenta de servicio.
- El Project Token de Railway debe crearse desde el panel y guardarse en GitHub como `RAILWAY_TOKEN`: la sesión OAuth del CLI rechazó su creación con `Not Authorized`.
- `APP_ORIGIN` de GitHub debe apuntar al dominio de arriba. Después de publicar la API, volver a ejecutar Pages para conectar Acceder.

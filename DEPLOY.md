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

`pages.yml` genera una APK firmada en cada push a `main` y publica la web, el APK y su manifiesto de versiones juntos en GitHub Pages. Usa JDK 21 y SDK 36. Firebase es opcional para compilar y obligatorio para las notificaciones nativas; al configurarlo se necesita una nueva APK. La app avisa si hay una version superior y Android solicita confirmar su instalacion. Ver `android/README.md`. Los secretos de Firebase Admin permanecen en Railway.

No configurar reglas de aprobación del environment `production` si se quiere despliegue automático sin intervención.

## 4. Primer administrador

El primer arranque crea el administrador si están configurados `ADMIN_EMAIL`, `ADMIN_NAME` y `ADMIN_PIN`. Si ya existe un administrador activo, no modifica su cuenta ni su PIN. El PIN inicial se genera localmente y queda en `data/admin-access.json` (ignorado por Git). Después de confirmar el ingreso, retirar las tres variables de Railway. No publicarlo en el repositorio ni en capturas. También se puede crear manualmente desde SSH con el comando siguiente, que rechaza una segunda creación. No usar pre-deploy porque Railway no monta el volumen allí.

```sh
node --import tsx server/bootstrap.ts
```

Retirar las variables `ADMIN_*` al terminar. Ingresar en `/app`, preparar las 33 casas, ubicar los pines, invitar a portería y vecinos. No subir la base piloto con cuentas ficticias.

## 5. Prueba real antes de habilitar el barrio

La app abierta muestra un borde y fondo rojo con pulsación lenta para pánicos activos (propios o recibidos sin confirmar), y ámbar para alertas recibidas. La sirena está activada por defecto y es continua, sin corte al minuto. Se intenta habilitar al entrar y con cada interacción; el login también habilita audio antes de esperar la respuesta de la API. Si el navegador exige un toque, el aviso muestra Activar sonido y explica el bloqueo. Cuenta → Notificaciones permite probar una alarma local durante 10 segundos sin crear un incidente. Silenciar corta solo ese aviso; el siguiente vuelve a sonar. Confirmar lectura corta la alarma recibida; resolver/cancelar termina la propia. Con movimiento reducido, la señal roja permanece fija.

Con la app cerrada se usa la notificación del sistema, no una página intermitente. Web Push solicita vibración y aviso persistente; cada navegador decide qué admite. La futura APK incorpora `mibarrio_panico.wav` y el canal Android `mibarrio-panico-v2`; necesita Firebase configurado y una APK reconstruida. No se fuerza pantalla completa ni se evita No molestar.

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

## Correo complementario opcional

La integración con [Brevo](https://developers.brevo.com/reference/send-transac-email) queda deshabilitada hasta configurar en Railway:

- `BREVO_API_KEY`: secreto de la cuenta Brevo, solo en el servidor.
- `EMAIL_FROM`: remitente de un dominio propio verificado, por ejemplo `avisos@notificaciones.tu-dominio.com`.
- `EMAIL_DAILY_LIMIT=300`: máximo de intentos en una ventana de 24 h, se puede bajar. No acepta valores superiores a 300.

En Brevo, crear la cuenta gratuita, verificar el remitente y [autenticar su dominio](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC) con los registros DNS que indique Brevo. Usar un subdominio dedicado para no modificar la configuración de correo de otras apps. No agregar estos secretos a GitHub ni al frontend. Luego redeployar Railway y comprobar Cuenta → Notificaciones → Avisos por correo. La dirección Hotmail del administrador sigue sirviendo para ingresar. Para pruebas se puede verificar un remitente gratuito; Brevo puede reemplazarlo por su propio dominio y el correo puede caer en spam. Para mejorar la entrega, usar un dominio propio autenticado.

Los avisos por correo se activan automáticamente al crear una cuenta. El registro exige escribir el correo dos veces y valida coincidencia en el navegador y en la API. No verifica acceso a la casilla. Las cuentas existentes quedan activadas por defecto; la migración conserva las bajas explícitas del flujo anterior. Cada vecino puede desactivar o reactivar el correo con un botón en Cuenta → Notificaciones. No se envían códigos. Cerrar sesión no desactiva los avisos por correo. La baja de la cuenta impide envíos.

Solo se encolan avisos nuevos para destinatarios con correo activado: pánico a los demás miembros y alerta a sus destinatarios congelados. Se revalidan permisos y estado antes de cada intento. El mail contiene fecha y enlace autenticado, sin nombre del emisor, casa, GPS ni nota privada. La cola vive en SQLite y vence a los cinco minutos antes de enviar; un mail ya aceptado por Brevo puede llegar más tarde y no se puede retirar. Tres intentos como máximo, clave de idempotencia por envío y límite local conservador. Alcanzar el límite marca `quota_exceeded`, sin conservar alarmas para enviar al día siguiente. Push funciona independientemente.

[El plan gratuito de Brevo](https://help.brevo.com/hc/es/articles/208580669-FAQ-Cu%C3%A1les-son-los-l%C3%ADmites-del-plan-Gratis) tiene 300 emails diarios para toda la cuenta. El dominio puede tener costo y un barrio de 200 casas con varias cuentas puede superar el cupo con una sola alarma. El límite local no conoce envíos de otras aplicaciones de la misma cuenta; usar una cuenta dedicada y revisar el cupo del proveedor. El mail es un complemento y la aceptación no confirma llegada ni lectura.

Los SMS automáticos no se integraron porque se pidió que fueran gratis: [Twilio cobra por segmento hacia Argentina](https://www.twilio.com/en-us/sms/pricing/ar), además de posibles cargos de número y operador. No hay cuenta ni compra de créditos SMS configurada.

## Presentación y tutoriales en GitHub Pages

Pages puede publicar `/MiBarrio/` y sus tutoriales. El Action `Publicar presentación en Pages` compila Vite con ese prefijo y genera un HTML para cada ruta pública. En Settings → Pages, seleccionar **GitHub Actions** como origen; no publicar `main / (root)` porque contiene código TypeScript sin compilar.

Pages no ejecuta Node, SQLite ni el worker de notificaciones. La aplicación autenticada y su PWA siguen en Railway. Hasta configurar `APP_ORIGIN` en las variables del repositorio, Acceder muestra un aviso de acceso pendiente. Luego, volver a ejecutar el Action de Pages: Acceder apuntará a `APP_ORIGIN/app`. La descarga Android se publica en Pages; iOS instala la PWA desde el servidor.

El sitio de Pages es público aunque el repositorio sea privado. Solo se publica el build de presentación y capturas ficticias, sin base ni credenciales. Los permisos de vecinos y portería se verifican en el servidor de la app.

## Servicio configurado

- Proyecto: [MiBarrio en Railway](https://railway.com/project/5e76178d-f924-487f-9435-612dda6827d9).
- Servicio: `mibarrio-api`, entorno `production`, una réplica, sin suspensión.
- Dominio: `https://mibarrio-api-production.up.railway.app`.
- Volumen: `/app/data` (SQLite, clave QR, cola y APK).
- VAPID y token de publicación de APK configurados; Firebase Android requiere su cuenta de servicio.
- El Project Token de Railway debe crearse desde el panel y guardarse en GitHub como `RAILWAY_TOKEN`: la sesión OAuth del CLI rechazó su creación con `Not Authorized`.
- `APP_ORIGIN` de GitHub debe apuntar al dominio de arriba. Después de publicar la API, volver a ejecutar Pages para conectar Acceder.

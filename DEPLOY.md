# Publicar MiBarrio en Railway

La aplicación web, la API y el worker push se sirven en **un único servicio Railway**. GitHub Pages publica la presentación, los tutoriales y la descarga de Android. No se necesita Redis ni una base adicional: esta versión usa SQLite con cola persistente. Configurar una sola réplica y mantener el servicio encendido; desactivar Serverless/App Sleeping para que el worker procese avisos sin tráfico web.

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

**Pánico silencioso en quien lo envía:** la confirmación del pánico trae la casilla «Pánico silencioso en este celular», marcada por defecto y recordada por dispositivo (`localStorage` `mibarrio-silent-panic`, `src/silent-panic.ts`). Con la casilla marcada, el celular que envía no suena ni vibra, no se pone rojo, no abre el detalle y solo muestra una barra neutra «Aviso enviado · Llegó a N vecinos» (clase `own-panic-silent`, que también frena el OTA automático). El servidor nunca le manda el pánico a quien lo creó, así que el silencio depende solo de la pantalla. Los vecinos reciben la alarma completa. Verificado con `scripts/silent-panic-check.mts`.

La app abierta muestra un borde y fondo rojo con pulsación lenta para pánicos activos (recibidos sin confirmar, o propios con la casilla silenciosa desmarcada), y ámbar para alertas recibidas. La sirena está activada por defecto y es continua, sin corte al minuto. Se intenta habilitar al entrar y con cada interacción; el login también habilita audio antes de esperar la respuesta de la API. Si el navegador exige un toque, el aviso muestra Activar sonido y explica el bloqueo. Cuenta → Notificaciones permite probar una alarma local durante 10 segundos sin crear un incidente. Silenciar corta solo ese aviso; el siguiente vuelve a sonar. Confirmar lectura corta la alarma recibida; resolver/cancelar termina la propia. Con movimiento reducido, la señal roja permanece fija.

Con la app cerrada se usa la notificación del sistema, no una página intermitente. Web Push solicita vibración y aviso persistente; cada navegador decide qué admite. La futura APK incorpora `mibarrio_panico.wav` y el canal Android `mibarrio-panico-v2`; necesita Firebase configurado y una APK reconstruida. No se fuerza pantalla completa ni se evita No molestar.

Con dos vecinos de prueba y una cuenta de portería:

1. Abrir web desde Chrome y activar Cuenta → Notificaciones; enviar prueba con la app minimizada.
2. Instalar APK, ingresar, habilitar permiso y enviar prueba con la app cerrada y teléfono bloqueado. No forzar detención desde Ajustes.
3. En iPhone/iPad con iOS 16.4+, Safari → Compartir → Agregar a pantalla de inicio; ingresar desde el icono y activar notificaciones.
4. Verificar alerta privada solo al seleccionado; pánico a todos los demás activos; avisos de portería al barrio; visita nueva a portería e ingreso/salida al anfitrión.
5. Abrir cada notificación y comprobar el incidente o la sección correcta. Confirmar lectura desde la app.
6. Probar bajas, cierre de sesión, permisos denegados, pérdida de conexión y reinicio de Railway. Hacer backup y restaurar en un entorno aislado.

El proveedor puede aceptar un push que el sistema operativo no muestra. Los avisos vencen a los cinco minutos para evitar alarmas antiguas tras recuperar conexión. No molestar, ahorro de batería, detención forzada o pérdida de red afectan recepción. GPS sigue requiriendo app visible.

Las suscripciones se vinculan a la sesión, que es renovable: cada uso la extiende 365 días (como máximo una escritura por hora) y renueva la cookie. Logout o baja detienen nuevos envíos al instante; solo un teléfono sin abrir MiBarrio durante un año deja de recibir. Volver a ingresar renueva el dispositivo si ya estaba habilitado; verificar y enviar prueba. Esta restricción debe explicarse a los vecinos y revisarse antes de depender del sistema durante periodos largos sin abrir la app.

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
- VAPID, Firebase Android y Brevo configurados. La APK se publica en GitHub Pages.
- El Project Token de Railway debe crearse desde el panel y guardarse en GitHub como `RAILWAY_TOKEN`: la sesión OAuth del CLI rechazó su creación con `Not Authorized`.
- `APP_ORIGIN` de GitHub debe apuntar al dominio de arriba. Después de publicar la API, volver a ejecutar Pages para conectar Acceder.

## QR HTTPS y App Links Android

El QR nuevo contiene `APP_ORIGIN/app#pase=TOKEN`. La cámara del teléfono puede leerlo como un enlace web. Sin sesión, pide ingresar y conserva el pase. Solo portería/administración consultan los datos completos y registran ingreso o salida. Escanear consulta la autorización; nunca abre una barrera ni registra el ingreso automáticamente. El enlace que el vecino comparte al invitado sigue usando `/#visita=TOKEN`, sin exigir cuenta.

El APK nuevo declara el dominio Railway con `android:autoVerify=true`, atiende enlaces al arrancar y cuando ya está abierto, y el servidor publica `/.well-known/assetlinks.json` con la huella pública de la firma estable. El Action verifica que el certificado y el dominio del APK coincidan. Si Android no abre la app o no está instalada, el enlace funciona en el navegador. Los QR antiguos `mibarrio:visit:...` siguen siendo válidos en el lector de MiBarrio.

Si se cambia el dominio o la firma: actualizar el filtro de `AndroidManifest.xml`, el archivo de asociación del servidor y la URL de la API; compilar un APK nuevo. No cambiar la firma sin planificar la migración. Referencia: [verificación de App Links de Android](https://developer.android.com/training/app-links/verify-applinks).

Prueba local: `pnpm build` y `pnpm visits:check`. Incluye lectura del PNG del QR, login con pase pendiente, autorización por rol, identidad obligatoria, pase inexistente y reapertura sin doble ingreso. La asociación del dominio y el comportamiento de la cámara requieren además una prueba en un teléfono real.

## Auditoría de preparación para el lanzamiento

Revisión del 9 de octubre de 2026, con pruebas aisladas y consultas de solo lectura a producción. No se enviaron alarmas ni correos a vecinos. Resultado: **apto para preparar un piloto supervisado; no autorizar todavía el lanzamiento general como sistema de emergencia**.

### Comprobado

- API online, modo demo deshabilitado, HTTPS, cookies Secure/HttpOnly/SameSite=Strict y respuestas privadas sin caché. Las rutas privadas rechazan usuarios sin sesión y los orígenes ajenos no pueden ejecutar acciones.
- Pánico comunitario, alertas privadas, restricciones de portería, confirmaciones, toma exclusiva, cancelación/resolución, GPS con consentimiento y vencimiento, permisos de visitas, ingreso/salida y persistencia cubiertos por pruebas automáticas.
- Las 33 casas están cargadas y ubicadas. Al revisar había dos cuentas activas: un administrador y un residente; ninguna cuenta de portería.
- Web Push, Firebase y Brevo configurados. Configurado no significa recibido: la última prueba del administrador, un dispositivo web, figuraba como fallida. No se confirmó recepción real de Android/iPhone.
- Prueba local con 200 dispositivos y 40 consultas concurrentes: distribución a 200 destinatarios únicos y reintento sin duplicación, con proveedor simulado. No mide la latencia real de Firebase ni de la red móvil.
- Once pantallas revisadas con axe, texto al 200 % y espaciado WCAG; sin hallazgos automáticos A/AA ni desbordes en 320/390/768 px. No constituye certificación completa con lectores de pantalla.
- Backup consistente y reapertura de una copia verificados en entorno aislado. Deploy automático, firma estable, metadatos de actualización y checksums de APK disponibles.
- Auditoría de dependencias sin avisos conocidos después de corregir `shell-quote` de la herramienta de desarrollo y `uuid` del CLI. Referencias: [shell-quote](https://github.com/advisories/GHSA-pqg4-j6r4-53mv), [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq).

### Correcciones realizadas durante esta revisión

- QR HTTPS y apertura de la app/navegador sin perder el pase al iniciar sesión; compatibilidad con QR anteriores.
- Limpieza de la visita anterior al leer otro QR y protección contra respuestas tardías. Un pase inválido no deja otra autorización abierta.
- Limpieza de pantallas y diálogos al cambiar de cuenta.
- Las alarmas activas siguen visibles aunque haya más de cien avisos finalizados. El archivo reciente se limita a cien avisos; todas las alarmas activas se incluyen.
- Dispositivos con sesión vencida dejan de mostrarse como habilitados. Diagnóstico de error del proveedor sin exponer tokens, y endpoint de diagnóstico agregado `/api/admin/readiness`, solo para administración.
- Un usuario no puede reemplazar una inscripción ajena únicamente con su identificador; cambiar de cuenta en el mismo teléfono conserva la comprobación del endpoint/token.

### Audio opcional del aviso

El emisor puede adjuntar hasta tres mensajes de 30 segundos a un aviso activo. Mantener presionado y soltar envía; deslizar hacia la izquierda cancela. También hay un modo sin mantener presionado. Cerrar la pantalla, bloquear el teléfono o salir de la app cancela la grabación. Los reintentos requieren una acción explícita y no duplican el audio.

El servidor acepta como máximo 1 MiB por entrada y convierte WebM/MP4/Ogg a MP3 mono mediante FFmpeg, con recorte efectivo a 30 segundos, límite de concurrencia y timeout. Los audios y su metadata se guardan en SQLite, incluidos en `db:backup`; nunca se sirven como archivos públicos. La autorización usa los mismos destinatarios congelados del incidente, sin acceso implícito para administración/portería. Se emite una notificación informativa por audio; no se retrasa la alarma ni se reenvía el correo inicial.

Docker instala FFmpeg automáticamente. Para desarrollo fuera de Docker, instalar FFmpeg y ponerlo en PATH o configurar `FFMPEG_PATH` con la ruta a su ejecutable. Sin FFmpeg, el envío devuelve un error de servicio y permite reintentar. Ejecutar `pnpm audio:check` con Chrome instalado y FFmpeg disponible; usa micrófono simulado y base aislada. La prueba de conversión en `pnpm test` se activa al definir `FFMPEG_PATH`; CI siempre la ejecuta. Para Android se agregó el permiso de micrófono, por lo que es necesario actualizar la APK.

Validar todavía el permiso y la grabación/reproducción en teléfonos Android e iPhone reales. La conservación actual acompaña al historial del incidente; definir su plazo con el barrio antes del lanzamiento general. Una grabación pendiente se conserva solo en memoria mientras siga abierta su pantalla, no en almacenamiento offline. El uso de micrófono exige HTTPS (excepto localhost), y los formatos de grabación se detectan por dispositivo. Referencias: [MediaRecorder de WebKit](https://webkit.org/blog/11353/mediarecorder-api/), [formatos adicionales de Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/).

### Antes de invitar a todo el barrio

1. **Recepción real:** resolver la prueba push fallida; probar Android bloqueado, app en segundo plano/cerrada, y Safari instalado en inicio en iPhone. Usar primero notificación de prueba; coordinar cualquier simulacro de pánico. Registrar recepción y apertura correctas, no solo aceptación del proveedor.
2. **Sesión (resuelto el 21/10/2026):** antes vencía a los siete días fijos y con ella se cortaban las notificaciones, aunque el vecino usara la app. Ahora es renovable a 365 días y al arrancar el servidor se extienden las sesiones vigentes. Logout y baja siguen revocando acceso; no se cambió esta política sin definirla con el barrio.
3. **Portería:** invitar a operadores reales con cuentas identificables, probar QR desde la cámara común y desde MiBarrio, vencimiento, cancelación, identidad, ingreso y salida. No compartir la cuenta del administrador.
4. **Respaldo:** configurar backup automático fuera del volumen Railway y ensayar la restauración de la base real en un entorno aislado. Incluir la clave QR y respaldar el JKS de firma. La prueba local no confirma que exista un backup externo operativo.
5. **Soporte:** definir cómo recuperar un PIN olvidado, quién administra altas/bajas y quién responde a un aviso. La recuperación de PIN desde la app aún no existe. Acordar contacto alternativo si no hay conexión y responsable de seguimiento de fallos.
6. **Datos:** acordar plazos de conservación y acceso de GPS/visitas. No hay una política de borrado automático configurada. El seguimiento GPS requiere la app visible; no se garantiza una hora con el teléfono bloqueado.

Sirenas físicas y pulsadores siguen sin integrar. El correo es complementario y tiene cupo local de 300 intentos en 24 horas; puede caer en spam. No hay SMS ni WhatsApp automático. No molestar, permisos, ahorro de batería, detención forzada y falta de conexión afectan avisos. La app no reemplaza los canales de emergencia ni un protocolo de respuesta vecinal.

Propuesta de salida: invitar a 3–5 vecinos y portería, completar el protocolo de prueba de la sección 5, revisar el diagnóstico y después habilitar por tandas las 33 casas. Las comprobaciones pendientes son condiciones de lanzamiento, no pruebas ya realizadas.

### Inscripción por enlace y varios usuarios por casa

Cuenta → Administración → Abrir inscripción genera un enlace HTTPS compartible manualmente. Vence a los 30 días; Cerrar inscripción impide nuevas altas y Renovar enlace invalida el anterior. Las solicitudes existentes se conservan. El enlace está en el fragmento de la URL, aceptado también por App Links en Android; no se envía en logs de la petición HTTP. La base conserva la configuración del enlace, incluida en los backups.

La persona elige casa, nombre, correo repetido y PIN. La solicitud guarda el PIN con scrypt y no crea sesiones ni habilita acceso hasta aprobarse. Administración revisa las solicitudes, puede corregir la casa y aprobar o rechazar; solo se crea el rol vecino. Repetir un envío con el mismo requestKey no duplica el alta. El correo sigue siendo único por persona; la casa permite cualquier cantidad de miembros. Las invitaciones individuales para vecinos/portería siguen disponibles.

Mi casa usa kind alert y audience house; el servidor obtiene los miembros activos de la misma casa, excluye al emisor y portería e ignora destinatarios enviados por el cliente. Se guarda la lista al emitir: futuras altas/cambios de casa no conceden acceso a avisos previos. GPS, audio, lectura y notificaciones mantienen la misma autorización por destinatario. Portería sigue enviando a toda la comunidad. Administración puede corregir la casa de cuentas existentes; el cambio afecta solo a avisos futuros.

Pruebas: pnpm check y node --import tsx scripts/enrollment-check.mts. Este último usa cuentas/base aisladas y Chrome, verifica inscripción, bloqueo previo a aprobación, ingreso posterior, alerta Mi casa, privacidad, accesibilidad y anchos móviles. No envía mensajes reales.

### Novedades de portería, anuncios y reportes

La pestaña Novedades separa Portería, Barrio y Problemas de los incidentes de emergencia. Solo portería/administración publican mensajes a una casa o anuncios comunitarios. Los mensajes de casa congelan sus destinatarios al crearse, son accesibles también al personal autorizado y distinguen confirmación de lectura de atención/entrega física. **Lectura:** solo confirma quien recibe el aviso (nunca su autor; un mensaje de casa, solo esa casa; la API responde 422 a los demás). El vecino toca «Ya lo vi»; portería y administración ven en la tarjeta «Nadie de la casa lo vio todavía» o «Lo vio <nombre> · hh:mm» (campo `readers`), y el estado pasa a «Visto por la casa». Para un paquete, el cierre se llama «Entregado». La lista se refresca sola cada 15 s sin perder las páginas cargadas, así que no hace falta notificar a portería en cada lectura. En avisos del barrio el personal ve «Lo vieron N vecinos», sin contar al autor. Nuevos miembros no acceden automáticamente a mensajes privados previos. Los anuncios y problemas son visibles para los miembros activos, incluidos quienes se incorporen después. No hay lectura anónima.

Cualquier miembro puede reportar un problema con punto en mapa, categoría, detalle y foto opcional. Solo personal cambia los estados Pendiente / En reparación / Resuelto; todos los cambios quedan en auditoría. Los anuncios se pueden archivar. La lista pagina en grupos de 50 mediante cursor; Actualizar obtiene la página más reciente. Las notificaciones tienen severity info: no crean incidentes, no activan sirena ni correo de emergencia, y no incluyen detalles privados en pantalla bloqueada. El sonido normal del sistema depende de la configuración del teléfono. Reportes nuevos avisan al personal; los cambios de estado avisan al autor.

Las fotos JPEG/PNG se reducen en el navegador y el servidor las vuelve a codificar a JPEG con FFmpeg, sin metadatos, tamaño máximo, concurrencia y timeout. El original no se conserva; la imagen procesada va a SQLite y se entrega autenticada, sin URL pública ni caché offline. El backup incluye novedades, fotos, destinatarios y lecturas. La conservación acompaña al historial: definir su plazo con el barrio. Si falla la conversión, se puede quitar la foto y enviar el reporte sin ella. El mapa usa el proveedor OpenStreetMap ya configurado, sin API de Google Maps.

Verificación: pnpm check, pnpm accessibility:check y node --import tsx scripts/news-check.mts con FFMPEG_PATH y Chrome. El último recorre portería, lectura, anuncios, foto/mapa y resolución, comprueba WCAG automáticamente y genera capturas ficticias; no manda avisos reales. Las pruebas de dispositivos físicos siguen pendientes.

### Llamada al 911

Confirmación y detalle de pánico incluyen un enlace tel:911. En la APK lo abre AppLauncher con ACTION_VIEW, sin permiso CALL_PHONE ni llamada automática. El usuario completa la llamada en el teléfono. No crea incidentes, no avisa al barrio ni registra que la policía fue contactada. En equipos sin telefonía puede no haber un marcador disponible; el número sigue visible para marcarlo desde otro teléfono. El enlace permanece disponible aunque no pueda contactarse a la API. La prueba scripts/emergency-call-check.mts intercepta el enlace: nunca realiza llamadas reales.

### Actualizaciones automáticas del APK (OTA)

La nueva APK incluye @capgo/capacitor-updater en modo manual autoalojado: no requiere una cuenta ni plan de Capgo. GitHub Actions compila el mismo dist que incorpora la APK, genera un ZIP inmutable por commit, firma ota.json con RSA/SHA-256 y publica ambos junto a android.json en Pages. El plugin verifica SHA-256 del ZIP. La clave pública está en config/ota-public-key.json; la privada está en data/ota/private.pem (ignorada) y GitHub Secret OTA_SIGNING_KEY. Respaldar esa clave junto al keystore; no regenerarla para cada publicación. scripts/configure-ota-secret.mjs permite volver a cargar el secreto sin imprimirlo.

La app verifica la firma y origen HTTPS, rechaza versiones antiguas, fallidas o incompatibles con su huella nativa, y descarga sin cambiar la pantalla. No usa next(), recargas al minimizar ni server.url remoto. Solo activa un paquete pendiente al iniciar un nuevo contexto WebView, antes de montar la interfaz: volver desde otra app no instala nada. Conserva el enlace/QR al recargar. La interfaz confirma notifyAppReady después de montar App; si una actualización no llega a montar y confirmar en 30 segundos, el watchdog nativo recupera la última versión exitosa (o la incluida). Esto cubre fallos de arranque, no errores funcionales posteriores a la confirmación. El paquete fallido se excluye en ese dispositivo. Sin conexión conserva su código local; los servicios de emergencia siguen necesitando conectividad.

La huella incluye fuentes/recursos Android, configuración, clave pública, origen API y lock de dependencias; excluye assets web generados. Es conservadora: cambiar dependencias puede exigir APK aunque una modificación concreta sea web. Las mejoras de componentes React/CSS/textos no cambian la huella. Las APK se siguen generando en cada push, pero el aviso de reinstalación solo aparece si cambia la huella nativa. Para recuperar una versión anterior de la interfaz se revierte su código en un nuevo commit/push; no se reutiliza un manifiesto antiguo porque la secuencia impide retrocesos.

Quienes ya tienen una APK anterior deben instalar una vez la nueva APK con actualizador. Las nuevas instalaciones ya lo incluyen. Plugins/permisos/código nativo requieren otra APK y pueden requerir aceptación de Android. No se prometen instalaciones nativas silenciosas. No se crean permisos de instalación ni micrófono adicionales.

Verificación: pnpm check incluye firma manipulada, URL externa, compatibilidad, anti-repetición, descarga concurrente, activación exclusivamente al arrancar y exclusión de fallos. Antes de distribuir masivamente, probar en un Android físico: instalar esta APK, publicar un cambio de texto, abrir para descargar, cerrar y volver a abrir para aplicar, comprobar notificaciones, QR, micrófono y sesión. Probar además un bundle de arranque defectuoso en un entorno de prueba para comprobar la recuperación nativa; nunca publicar deliberadamente un bundle defectuoso en el canal del barrio.

Número visible: `shared/interface-revision.ts` define la revisión de interfaz (hoy 23) que Cuenta muestra como «MiBarrio · Interfaz 23». Subirlo en cada publicación que los vecinos deban notar. El número de APK (0.2.x, en letra chica como «Instalación Android») no cambia con OTA: en la prueba del 20/10 la APK 0.2.21-r90 ya había aplicado la interfaz 22, pero el usuario miraba el 0.2.21 y creyó que no se actualizaba. Por eso la revisión de interfaz es el único número destacado.

Aplicar ahora: cuando hay un paquete descargado y compatible, Cuenta muestra «Mejoras descargadas» y el botón «Aplicar ahora», que llama a `applyPending()` (marca el paquete como intentado y pide `set()` al plugin; el WebView se reinicia en el acto y conserva la ruta). Es la única activación fuera del arranque en frío y siempre la dispara el usuario. Si no toca el botón, el paquete se aplica igual en la próxima apertura. Buscar actualización responde «Ya tenés la última versión (Interfaz N)» cuando no hay nada pendiente.

Publicación local mientras dure la cuota de artifacts: `node scripts/publish-local.mjs --run N` compila la APK firmada y el paquete OTA con la misma huella nativa, arma el sitio de Pages y lo sube a la rama `gh-pages` (N = número de corrida del workflow; se usa attempt 90 para no chocar con las corridas automáticas). Requiere Android Studio (JBR Java 21 y SDK 36), `gh` autenticado y los archivos privados de `data/`.

### Interfaz 24 · Fácil de leer

`src/ui.css` se carga último y define el sistema visual: texto base grande, una idea por tarjeta y colores con significado fijo (rojo pánico, ámbar alerta privada, violeta mi casa, azul información y ubicación, verde resuelto o confirmado). Las tarjetas usan las clases `action-tile`, `info-card`, `toggle-tile`, `stat-tile`, `menu-link` e `incident-row` con un `tone-*`. Las aclaraciones largas se acortaron o pasaron a desplegables («¿No te llegan los avisos?», «Quiénes recibieron e historial»). El botón principal de cada hoja queda fijo abajo.

Las pruebas de navegador que suben audio o fotos necesitan ffmpeg. En esta PC no está en el PATH: usar `FFMPEG_PATH=.artifacts/audio-tools/package/ffmpeg.exe`. Las capturas de los tutoriales salen de `pnpm tutorial:captures` y además de `audio-check`, `news-check` y `enrollment-check`, que guardan en `.artifacts/` y se copian a `public/tutorial/` (owner→audio-enviar, recipient→audio-escuchar, porteria-*→novedad-porteria-*, sin-pase-* y barrio-*/problema-* con el mismo nombre; de `scripts/pin-check.mts`, que arma un servidor como el de producción, salen acceso, olvide-pin, registro-barrio y registro-enviado; approve→aprobar-altas, house-alert→mi-casa, house-detail→casa-detalle).


### Aplicación automática de mejoras (interfaz 26)

Además del arranque en frío, `src/ota.ts` aplica el paquete descargado cuando el vecino vuelve a la app después de al menos 5 minutos fuera (`OTA_IDLE_MS`), dentro del minuto siguiente a esa vuelta (`OTA_APPLY_WINDOW_MS`), incluso si la descarga termina recién en ese momento. Nunca se aplica con un `dialog` abierto (hojas de aviso, formularios, detalle con grabación de audio), con la pantalla de alarma activa o con ubicación en vivo (`setOtaBlocker`). La regla está en `autoApplyAllowed` de `shared/ota-lifecycle.ts` y tiene pruebas. Quien tenga una interfaz anterior a la 26 necesita aplicar una vez a mano (o cerrar y abrir la app) para incorporar esta regla.


### Navegación y botón atrás (interfaz 27)

Las pantallas forman una pila con Inicio abajo (`stack` en `MemberApp`). Las cuatro pestañas inferiores reemplazan la pila; las demás pantallas se apilan sobre la de origen, y la barra superior dice adónde vuelve («← Cuenta», «← Avisos»). Una sola regla, `goBack`, atiende la barra, el botón atrás de Android (`@capacitor/app` `backButton`) y el gesto atrás del navegador o iPhone (una entrada de historial de guarda mientras no se está en Inicio): primero cierra la hoja abierta, después vuelve a la pantalla anterior y, en Inicio, minimiza la app en Android para que sigan llegando las alarmas. Una alarma entrante no es una hoja: atrás nunca la descarta. Los `popstate` sintéticos de enlaces y notificaciones se ignoran (`isTrusted`). Prueba: `pnpm navigation:check`.

### Revisión UX de lanzamiento (interfaz 34, 26/10/2026)

Cambios de procesos, pensados para vecinos mayores y para que la administración no dependa de una sola persona:

- **Pánico manteniendo apretado 2 segundos** (`src/PanicButton.tsx`). Ya no hay hoja de confirmación: un anillo blanco se llena dentro del botón y, si se suelta antes, no se envía nada. El aviso sale con ubicación (salvo portería). Mensaje, audio y seguimiento se agregan después desde Ver aviso. «Pánico silencioso en este celular» y **Llamar al 911** quedan en Inicio, debajo del botón.
- **Quien recibe ve primero dónde ir**: tarjeta con la casa y **Cómo llegar** (Google Maps con ruta a la ubicación compartida o a la casa). Los botones se llaman **Me enteré** y **Voy para allá**.
- **Olvidé mi PIN** (`server/pin.ts`): código de 6 números por correo (Brevo), vence en 15 minutos, 5 intentos, un correo cada 2 minutos y 5 por día; la respuesta no revela si el correo existe. Al confirmar entra directo y conserva las sesiones de otros celulares. **Cuenta → Cambiar mi PIN** pide el actual. `/api/status` informa `pinResetReady`; sin correo configurado, el login sigue derivando a administración.
- **Visita sin pase**: portería toca **Llegó alguien sin pase** (Inicio o Visitas), elige la casa y escribe quién llegó. Es una novedad «Visita esperando»; la casa responde **Dejar pasar** o **No lo conozco** (`POST /api/neighborhood-notices/:id/answer`, tabla `notice_answers`). La primera respuesta queda; portería recibe una notificación y ve la respuesta con nombre y hora.
- **Nombres**: la pestaña Avisos pasó a **Alertas** (solo emergencias). La alarma de portería se llama **Alarma al barrio** y es roja. Novedades queda para lo que no suena.
- **Novedades**: secciones en una fila con su propio número sin leer (`unreadByKind` en bootstrap), sin botón Actualizar (refresca sola), los avisos del barrio no muestran «Pendiente», y el título de un reporte es opcional (se usa el tipo).
- **Fechas**: un solo formato (`src/time.ts`): «Recién», «Hace 5 min», «Hoy 14:32», «Ayer 09:05», «26/10 14:32», siempre en 24 horas.
- **Visitas**: horarios con un toque (Próximas 4 horas, Hoy, Mañana, Fin de semana) y Otro horario para fechas exactas.
- **Cuenta**: Cambiar mi PIN, Ayuda y tutoriales, Cerrar sesión pide confirmación, y Mi sirena se oculta hasta que el hardware exista (`hardwareReady`). La barra de arriba solo muestra el estado cuando no hay conexión.
- **Administración**: las cuentas se agrupan por casa con buscador; casa, PIN, Dar de baja y Borrar cuenta están dentro de la ficha de cada persona. El grupo de Cuenta se llama «Gestión de MiBarrio».
- **Alta y web**: el alta dice «Sumate a Laguna Azul 2» y aclara si entra al instante. La portada se acortó a tres pasos para empezar y seis funciones.

Verificación: `pnpm test` (113), `scripts/silent-panic-check.mts` (mantener 2 s, toque corto no envía, silencio, Cómo llegar), `scripts/pin-check.mts` (Olvidé mi PIN con correo simulado y Cambiar mi PIN), `scripts/news-check.mts` (incluye visita sin pase), `pnpm accessibility:check` (14 pantallas) y `pnpm tutorial:captures`.

### Pase de visita con el QR en la vista previa de WhatsApp (02/11/2026)

El vecino comparte `https://<servidor>/pase/<token>` en lugar de `/#visita=<token>` (los links viejos siguen funcionando). Para esa ruta el servidor (`server/pass-preview.ts`) agrega al HTML etiquetas Open Graph y `og:image` apunta a `/pase/<token>/qr.png`, un PNG apaisado de 1200×630 con el QR del pase, generado sin dependencias nuevas. WhatsApp arma la tarjeta del link con esa imagen: llegan el link y el QR en un solo mensaje, sin APK nuevo. La imagen es el mismo QR que escanea portería (`scripts/visit-links-check.mts` la lee con «Leer imagen QR»).

Privacidad: la vista previa no muestra el nombre de la visita, solo «Pase de visita · <barrio>» y el horario. Un link desconocido, cancelado o vencido muestra una vista genérica sin imagen y el PNG responde 404. Las respuestas llevan `noindex` y `Referrer-Policy: no-referrer`. MiBarrio no registra las URL, pero el token ahora viaja en la ruta: los registros HTTP de Railway pueden mostrarlo (solo los ve el dueño del proyecto). La vista previa la genera el celular de quien comparte; si tarda o no aparece, el link funciona igual.

## Copias de seguridad (backup)

Railway Hobby no permite crear backups del volumen (piden el plan Pro), así que las copias se guardan **fuera de Railway, en la VPS** del dueño (alias SSH `padelgo-vps`).

- **Qué se copia:** la base SQLite completa (cuentas con PIN cifrado, casas, avisos, visitas, audios, fotos, novedades y la clave de los QR). Es una copia consistente hecha con `VACUUM INTO`.
- **Cómo:** `GET /api/backup` (`server/backup-route.ts`). Solo funciona si existe la variable `BACKUP_TOKEN` en Railway y con esa llave como `Authorization: Bearer`. No acepta sesiones. Máximo una copia cada 10 minutos. Cada copia queda en la tabla `backup_log`.
- **Cuándo:** todos los días a las 03:30 de Argentina (cron de root en la VPS: `30 6 * * * /opt/mibarrio-backup/backup.sh`, la VPS está en UTC).
- **Dónde:** `/opt/mibarrio-backup/copias/` en la VPS, solo legible por root. Guarda 14 diarias, 8 semanales (domingos) y 6 mensuales (día 1), comprimidas con gzip. El registro está en `/opt/mibarrio-backup/backup.log`.
- **Script:** versionado en `deploy/vps-backup/backup.sh`. La llave vive en `/opt/mibarrio-backup/config` (permiso 600) y en Railway; copia local privada en `data/vps-backup/config`.
- **Control:** en la app, Cuenta → Administración muestra «Copia de seguridad al día» en verde, o en rojo si la última copia tiene más de 36 horas.

Primera copia verificada el 24/10/2026: integridad ok, 33 casas, cuentas, avisos, visitas y clave QR presentes.

### Revisar las copias

```
ssh padelgo-vps 'tail -5 /opt/mibarrio-backup/backup.log; ls -lh /opt/mibarrio-backup/copias/diarias | tail -3'
```

### Restaurar una copia

Hacerlo en un momento sin uso: la app queda unos segundos sin servicio. **Este procedimiento todavía no se ejecutó en producción** (para no pisar datos reales); sí se descargó y abrió una copia real.

1. Traer la copia y descomprimirla:
   ```
   scp padelgo-vps:/opt/mibarrio-backup/copias/diarias/<archivo>.sqlite.gz .
   gzip -d <archivo>.sqlite.gz
   ```
2. Verificar que abre: `node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('<archivo>.sqlite',{readOnly:true});console.log(db.prepare('PRAGMA integrity_check').get(), db.prepare('SELECT COUNT(*) n FROM members').get())"`
3. Requisito previo: las operaciones de archivos del volumen exigen una llave SSH registrada en la cuenta de Railway (`railway ssh keys add` o `railway ssh keys github`). No está registrada a propósito: es un cambio en la cuenta del dueño y hay que pedírselo.
   Subir la copia al volumen reemplazando la base y borrar los archivos temporales de SQLite:
   ```
   railway volume files upload <archivo>.sqlite mibarrio.sqlite --overwrite
   railway volume files delete mibarrio.sqlite-wal
   railway volume files delete mibarrio.sqlite-shm
   ```
4. Reiniciar el servicio: `railway redeploy --service <serviceId> --environment <environmentId> -y` (ids en `data/railway-deployment.json`).
5. Comprobar `/api/status` y entrar a la app.

### Cambiar la llave de backup

Generar una nueva, cargarla en Railway (`railway variable set BACKUP_TOKEN=...`) y en `/opt/mibarrio-backup/config` de la VPS, y guardar la copia local en `data/vps-backup/config`. La skill `mibarrio-ops` lo hace sin mostrar la llave.


## Qué puede hacer cada rol

Fuente única: `roleColumns` y `roleRows` en `src/tutorials.ts`, que también se muestra en la web (/tutoriales#perfiles). Si cambia un permiso en el servidor, actualizar esos datos y esta tabla.

| Acción | Vecino | Portería | Administración del barrio | Administración |
|---|---|---|---|---|
| Activar un pánico para todo el barrio | Sí | Sí | Sí | Sí |
| Recibir los pánicos | Sí | Sí | Sí | Sí |
| Enviar una alerta privada a quien elija | Sí | — | — | Sí |
| Avisar solo a su casa | Sí | — | — | Sí |
| Mandar un aviso con alarma a todo el barrio | — | Sí | — | — |
| Ofrecerse a ayudar en un aviso | Sí | — | — | Sí |
| Crear pases de visita | Sí | — | — | — |
| Registrar ingresos y salidas | — | Sí | — | Sí |
| Ver visitas | Las suyas | Todas | — | Todas |
| Avisar a una casa (paquetes, alguien esperando) | — | Sí | — | Sí |
| Publicar avisos para todos, sin alarma | — | Sí | Sí | Sí |
| Reportar un problema del barrio | Sí | Sí | Sí | Sí |
| Atender problemas (cambiar su estado) | — | — | Sí | Sí |
| Ver quién reportó un problema | Nombre | Nombre | Solo la casa | Nombre |
| Aprobar altas, invitar y dar de baja | — | — | — | Sí |
| Preguntarle a una casa por alguien sin pase | — | Sí | — | — |
| Responder Dejar pasar o No lo conozco | Sí | — | — | — |
| Restablecer PIN y editar casas | — | — | — | Sí |
| Eliminar novedades y problemas | — | — | — | Sí |
| Leer alertas privadas de otros | — | — | — | — |

«Administración» es el dueño de MiBarrio (único administrador). «Administración del barrio» es la empresa administradora: rol `manager`.


## Limpieza previa al lanzamiento

El 24/10/2026 se borró toda la actividad de prueba antes de abrir la inscripción: 10 avisos con sus audios, recorridos y eventos, 1 visita, 2 invitaciones, las colas de notificaciones y correos, el registro de auditoría y 2 dispositivos sin sesión. Se conservaron las 2 cuentas del dueño (administrador y vecino de la casa 12), sus sesiones, el celular registrado, las 33 casas ubicadas, la configuración del barrio y la clave de los QR. No había sirenas guardadas. Antes se hizo un backup en la VPS (`mibarrio-2026-10-24T2237Z`).

Cómo funciona (`server/maintenance.ts`): al arrancar, si existe la variable `MIBARRIO_RESET_ACTIVITY=<etiqueta>`, el servidor borra la actividad dentro de una transacción, registra la etiqueta en `app_secrets` y nunca repite la misma etiqueta. Se eligió así porque reemplazar el archivo de la base con el servidor andando puede corromperla y el acceso a archivos del volumen exige llaves SSH. Para repetirlo: backup en la VPS, vista previa sobre esa copia con `.artifacts/reset-preview.mts`, cargar la variable con una etiqueta nueva, comprobar el log («Actividad de prueba borrada») y borrar la variable (`railway variable delete`, sin `--skip-deploys`, que esa orden no acepta).

## Inscripción abierta

El 24/10/2026 se abrió la inscripción del barrio. El enlace vence el 23/11/2026 y está guardado en `data/enrollment-link.txt` (privado). Se renueva o cierra en Cuenta → Administración. El tutorial para mandar al grupo es https://kunio83.github.io/MiBarrio/tutoriales/empezar y la tabla de perfiles está en https://kunio83.github.io/MiBarrio/tutoriales#perfiles.

### Aprobación automática de altas (24/10/2026)

A pedido del dueño, que no conoce a todos los vecinos, el enlace de inscripción puede aprobar solo: el interruptor «Aprobar automáticamente» en Cuenta → Administración (`autoApprove` en el enlace guardado en `app_secrets`). Con él activo, la inscripción crea la cuenta activa al instante y el vecino entra directo. Siguen valiendo la casa del padrón, el correo único, el límite por conexión y el vencimiento de 30 días del enlace. Los enlaces nuevos empiezan en aprobación manual. Si aparece alguien que no corresponde: Borrar cuenta (sin historial) o Dar de baja, y Renovar enlace si se filtró. Riesgo aceptado por el dueño: cualquiera con el enlace ve nombres y casas, recibe pánicos con ubicación y puede activar uno.

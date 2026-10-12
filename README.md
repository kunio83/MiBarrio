# MiBarrio

App web móvil para el cuidado vecinal en Carlos Spegazzini, Ezeiza. La cantidad de viviendas es flexible; las 200 casas proyectadas no son un límite del sistema.

## Estado de esta implementación

### Web de presentación y tutoriales

El servidor sirve un único sitio: `/` es la presentación institucional, `/tutoriales` reúne nueve guías y `/tutoriales/:tema` muestra pasos con capturas ampliables. `/app` abre la aplicación privada desde Chrome. Los enlaces anteriores de invitación (`/?invitation=...`) y de visita (`/#visita=...`) siguen funcionando sin pasar por la presentación.

La APK abre directamente la aplicación, con la misma interfaz y API. Compilar con `VITE_NATIVE_API_URL` apuntando al dominio HTTPS publicado de este mismo servidor: las cuentas, casas, incidentes y visitas comparten la base. La interfaz nativa se empaqueta al compilar; actualizar la web no actualiza automáticamente una APK ya instalada. Para nuevas funciones, distribuir una nueva APK.

Las capturas en `public/tutorial/` corresponden a la interfaz real y se generaron con datos ficticios mediante un servidor HTTP y SQLite en memoria. No usan la base del piloto ni datos de vecinos. El script también verifica rutas, menús, imágenes y ausencia de desbordes en pantallas de 320, 390, 768 y 1440 píxeles.

```powershell
pnpm tutorial:captures
pnpm site:verify
```

Requiere Chrome instalado. `MIBARRIO_BROWSER=msedge` permite usar Edge; en Linux se puede usar `chromium` si está instalado. La automatización abre un navegador aislado y sin ventana. Las capturas quedan versionadas; el informe y las capturas de revisión en `.artifacts/` no se publican en Git. No son capturas nativas de Android.

### Lectura y accesibilidad

La interfaz usa texto principal de 18 px, texto secundario de 16 px y unidades relativas para respetar la ampliación del navegador. Los controles principales tienen un área de toque de al menos 48 px y foco de teclado visible. Avisos, formularios, navegación, mapas y tutoriales comparten estos ajustes.

Después de `pnpm build`, ejecutar `pnpm accessibility:check` con Chrome instalado. El script revisa 11 pantallas usando axe con reglas WCAG 2.1 A/AA, comprueba desbordes a 320, 390 y 768 px con texto al 200 % y prueba el espaciado de texto de WCAG. Usa una base de prueba aislada; el informe y las capturas quedan en `.artifacts/accessibility/`. Estas comprobaciones automáticas no sustituyen una evaluación completa con lectores de pantalla y dispositivos reales.

### Qué falta para publicarla y usarla en el barrio

1. **Publicación:** web y API publicadas en Railway con HTTPS y SQLite persistente; presentación, tutoriales y descarga APK publicados en GitHub Pages. Ver [auditoría y condiciones del lanzamiento](DEPLOY.md#auditoría-de-preparación-para-el-lanzamiento).
2. **Avisos con la app cerrada:** Web Push y Firebase Android configurados, con permisos por dispositivo y reintentos persistentes. Falta comprobar recepción real en Android e iPhone con pantalla bloqueada. Las sesiones vencen a los siete días y cortan el envío push; requiere una decisión antes del lanzamiento general.
3. **Cuentas:** crear las cuentas reales de portería y vecinos; falta recuperación de PIN y protección adicional de cuentas privilegiadas. Brevo está configurado. El registro repite el correo sin verificar la casilla, por decisión del barrio.
4. **Android:** APK firmada y publicada automáticamente con cada push. Probar instalación, actualización, App Links, cámara, compartir, GPS y pérdida de conexión en teléfonos reales.
5. **Operación:** programar backups fuera del volumen y ensayar restauración, definir plazos de conservación para GPS/visitas y un protocolo vecinal de respuesta. El backup actual incluye la clave de los pases QR.
6. **Hardware:** elegir y probar sirena/pulsadores antes de desarrollar el puente de activación. Los equipos registrados todavía no reciben comandos.

El repositorio incluye Actions de CI, deploy Railway y publicación de APK firmada. Ver [configuración de Railway y Firebase](DEPLOY.md). El deploy se omite hasta configurar el servicio; la APK necesita su URL HTTPS y Firebase. Bases, variables, claves privadas y dependencias quedan fuera del repositorio.

Versión funcional publicada, pendiente de las pruebas operativas del piloto antes de habilitar todo el barrio.

- Correo + PIN de cuatro números, con hash scrypt, cookie de sesión HttpOnly y bloqueo temporal después de cinco PIN incorrectos por cuenta. El bloqueo se conserva en la base.
- Invitaciones de administración, con vencimiento de siete días y uso único. Sin registro abierto.
- Pánico dirigido a todos los miembros activos y alertas privadas con destinatarios elegidos manualmente.
- Autorización en servidor: ni portería ni administración pueden leer alertas privadas ajenas por su rol.
- Portería confirma lectura; no se presenta como un servicio de seguridad ni toma la coordinación vecinal.
- Confirmación de lectura, toma exclusiva del caso, liberación, resolución y cancelación con historial.
- Audio opcional del emisor: mantener presionado para grabar y soltar para enviar; cancelación, reintento explícito y reproducción solo para destinatarios. Hasta tres mensajes de 30 segundos por aviso activo; conversión a MP3 en servidor. Ver configuración de FFmpeg en [DEPLOY.md](DEPLOY.md#audio-opcional-del-aviso).
- Ubicación inicial y sesiones de hasta una hora, con consentimiento, vencimiento en servidor y detención. La web debe permanecer visible para actualizar GPS.
- Registro de sirenas propias y preferencia de participación. Los equipos quedan **sin verificar ni conectar**.
- Padrón administrable, bajas con revocación de sesiones y contactos, interfaz adaptable y manifest de aplicación.
- Docker y configuración Nginx disponibles; la instalación actual está en Railway.

**Web Push y Firebase Android implementados**, con consentimiento, cola SQLite, envíos concurrentes, reintentos y vencimiento a cinco minutos. La notificación no muestra nombres, GPS ni notas privadas. Aceptación del proveedor y confirmación de lectura son estados distintos. El service worker no almacena datos privados offline. La sesión dura siete días: al vencer hay que volver a ingresar para renovar los avisos. No envía SMS/correos ni controla sirenas. Ver [DEPLOY.md](DEPLOY.md) para habilitar los canales y probarlos.

## Ejecutar localmente

### Visitas y pases QR

La barra inferior tiene Inicio, Avisos, Visitas y Cuenta. Vecinos y contactos siguen disponibles desde Cuenta.

- El vecino crea una invitación con nombre, patente opcional y horario (hasta siete días). El pase permite un solo ingreso y se puede cancelar antes de usarlo.
- Compartir abre el selector del teléfono en Android: el vecino elige WhatsApp u otra app. En la web utiliza el selector del navegador si está disponible, con Copiar enlace como alternativa. No se envía ningún mensaje automáticamente ni se registra entrega por WhatsApp.
- El invitado abre el enlace sin registrarse y muestra el QR. La página pública muestra solamente estado y horario, sin nombre, casa ni datos del anfitrión. El token viaja en el fragmento del enlace; el QR se genera localmente.
- Portería consulta el QR con la cámara o una imagen; también puede buscar por nombre, casa o patente. Escanear no consume el pase: debe verificar la identidad y confirmar el ingreso. Después registra la salida. Quedan hora, operador e historial.
- Cada vecino consulta solamente sus visitas. Portería y administración acceden al registro completo. Los pases vencidos, cancelados o de vecinos dados de baja no autorizan nuevos ingresos; los reintentos no duplican movimientos.

Para probar: crear un pase como María, copiar su enlace y abrirlo en una ventana privada. Abrir Portería en otro perfil de navegador, leer el QR o buscar la visita y registrar ingreso/salida. También probar cancelar antes del ingreso. El registro se refresca cada cinco segundos con la pantalla visible; con canales configurados, las visitas avisan por push a portería y los movimientos al anfitrión.

Los enlaces de `localhost` o `127.0.0.1` solamente sirven en la computadora local. Para invitados y cámara en teléfonos se necesita el dominio HTTPS accesible del servidor. La APK debe compilarse con ese mismo dominio. La integración del selector Android y de la cámara todavía requiere verificación en un teléfono real.

Respaldar la base completa: incluye la clave de pases en `app_secrets`. Restaurar solamente la tabla de visitas sin esa clave impide recuperar los pases existentes. Los registros se conservan en SQLite; esta versión todavía no implementa eliminación automática por antigüedad.

Requisitos: Node.js 22.13 o posterior y pnpm 10.13.1. `node:sqlite` emite una advertencia de API experimental en Node 22.

```powershell
pnpm install
pnpm dev
```

Abrir **http://127.0.0.1:5173**. API: `http://127.0.0.1:3001`.

Se crean cinco personas ficticias: María, Martín, Clara, Portería y Administración. Entrar usando los botones de prueba. Los PIN de estas cuentas no se publican; el atajo de demo existe solo con `--demo`, en loopback y fuera de `NODE_ENV=production`.

La base de pruebas se guarda en `data/pilot.sqlite`. Se conserva entre reinicios. Las cuentas y datos normales usan **otra base**, `data/mibarrio.sqlite`.

### Probar los flujos

1. Ingresar como María; editar el círculo y emitir una alerta solo a Martín. Desmarcar GPS si se desea probar sin permisos.
2. Cerrar sesión desde el perfil del menú y entrar como Clara, Portería o Administración: no deben ver esa alerta.
3. Entrar como Martín: confirmar lectura y ofrecer ayuda. María puede ver el responsable y resolver o cancelar.
4. Emitir un pánico: los otros perfiles activos lo ven, incluida Portería. La lectura de portería no cuenta como toma de un servicio de seguridad.
5. Entrar como Administración, generar una invitación y abrirla en una ventana privada: permite crear una cuenta con correo y PIN. Probar su vencimiento/uso único.
6. Registrar una sirena: la preferencia de participación se guarda, pero ningún comando físico se ejecuta.

Las ventanas del mismo navegador comparten cookie. Usar perfiles de navegador o ventanas privadas diferentes para observar dos usuarios al mismo tiempo.

### Compilación y pruebas

```powershell
pnpm build
pnpm test
```

Las pruebas ejercitan la API real con SQLite y HTTP: privacidad, invitaciones, PIN, bloqueo, bajas, idempotencia, concurrencia, expiración de GPS, propiedad de equipos y persistencia. No reemplazan pruebas en iPhone/Android ni pruebas eléctricas o acústicas.

Para servir la compilación sin Vite, con datos ficticios locales:

```powershell
pnpm build
pnpm start --demo
```

Abrir `http://127.0.0.1:3001`. Este modo tampoco envía notificaciones.

## Crear el primer administrador fuera de demo

Crear las variables `ADMIN_EMAIL`, `ADMIN_PIN` (exactamente cuatro números) y opcionalmente `ADMIN_NAME` solo durante la operación; ejecutar `pnpm setup:admin` y eliminarlas después. No guardar el PIN en Git ni en una configuración compartida. El bootstrap se niega a reemplazar una cuenta administradora existente.

Ejemplo de variables, con valores a completar:

```powershell
$env:ADMIN_EMAIL = 'tu-correo@tu-dominio.com'
$env:ADMIN_NAME = 'Tu nombre'
# Asignar ADMIN_PIN desde una entrada privada; no usar un PIN de ejemplo.
pnpm setup:admin
Remove-Item Env:ADMIN_EMAIL,Env:ADMIN_PIN,Env:ADMIN_NAME -ErrorAction SilentlyContinue
```

Copiar `.env.example` a `.env` y configurar lo necesario. `pnpm start` lee ese archivo y sirve `dist/`. Antes debe ejecutarse `pnpm build`.

## VPS con Docker y Nginx

Los archivos de despliegue están preparados para un servicio independiente. **No se reemplaza Nginx, no se reutilizan volúmenes de otras aplicaciones y no se ejecutan migraciones en sus bases.**

1. Elegir un subdominio y comprobar que el puerto local `3081` esté disponible. Puede cambiarse con `MIBARRIO_PORT`.
2. Configurar `APP_ORIGIN=https://el-subdominio-real` en `.env` junto al Compose. Se rechaza publicar en `0.0.0.0` sin un origen HTTPS configurado.
3. Ejecutar `docker compose build` y `docker compose up -d` cuando se decida desplegar.
4. Crear el administrador dentro del contenedor con el bootstrap y variables temporales, conservando el volumen `/app/data`.
5. Adaptar `deploy/nginx.conf.example` como un sitio adicional. Verificar rutas de certificados y `nginx -t` antes de recargar.
6. Probar sesión, invitaciones y permisos bajo HTTPS antes de habilitar vecinos reales. No anunciarlo como sistema operativo de emergencias hasta completar push, respuesta, pruebas y hardware.

El contenedor funciona como usuario `node`, sin capacidades adicionales. Solo publica `127.0.0.1:3081`; Nginx lo expone mediante HTTPS. Las cookies pasan a `Secure` cuando `APP_ORIGIN` es HTTPS. El servidor no confía automáticamente en encabezados de proxy para limitar intentos, y los bloqueos por cuenta permanecen en la base.

SQLite requiere un **volumen persistente y una sola réplica** de esta versión. No distribuir el archivo entre varios servidores ni ubicarlo en un filesystem compartido. Antes de escalar horizontalmente, implementar el adaptador PostgreSQL y pruebas de concurrencia correspondientes.

## Railway

Se incluye `railway.json` con Dockerfile y healthcheck. Configurar `APP_ORIGIN` con el dominio HTTPS real, `HOST=0.0.0.0` y `DATA_DIR=/app/data`; agregar un volumen montado en `/app/data`. Railway proporciona `PORT`. Sin volumen, perderías la base al reemplazar el contenedor. Mantener una sola réplica.

## Motor de base de datos y evolución

**Actualmente SQLite**, aislado en `server/store.ts`. pgAdmin suele administrarse con PostgreSQL; eso debe confirmarse en el VPS antes de integrar nada. No hay integración PostgreSQL ni variable `DATABASE_URL` implementadas en esta entrega.

La siguiente decisión de infraestructura puede ser un PostgreSQL exclusivo para MiBarrio, usando tu motor existente con usuario/base separados o un contenedor propio. Para hacerlo, habrá que pasar la capa de almacenamiento y las transacciones a un cliente asíncrono, agregar migraciones versionadas, migrar y verificar datos y repetir pruebas de privacidad y concurrencia. No se debe cambiar solo la cadena de conexión ni afirmar que ambos motores son intercambiables actualmente.

## Backup

`pnpm db:backup` crea una copia SQLite consistente con `VACUUM INTO` en `data/backups/`, configurable con `BACKUP_DIR`. No copiar un archivo SQLite abierto ignorando su WAL. Proteger los backups porque contienen datos personales; copiarlos fuera del host con el mecanismo que se acuerde.

No hay un cron de backup ni un procedimiento de restauración automatizado configurado todavía. Restaurar primero en un entorno aislado y verificar permisos, sesiones y bajas antes de sustituir la base activa.

## Estructura

```text
src/                    Interfaz React, API cliente y estilos
shared/types.ts         Contratos compartidos
server/app.ts           API, validación, autorización y reglas de incidentes
server/store.ts         SQLite, transacciones, sesiones y datos
server/bootstrap.ts     Creación inicial de administración
server/backup.ts        Copia consistente de la base
tests/api.test.ts       Pruebas de integración
deploy/                 Ejemplo de Nginx
entregables/             Investigación y plan del proyecto
```

## Padrón inicial y portería

Administración → Cuenta → Barrio y casas permite guardar nombre/localidad y cargar casas/lotes manualmente o por CSV UTF-8 exportado de Excel. Encabezado: `casa,nombre,latitud,longitud`; separador coma o punto y coma, coordenadas con punto decimal. Ambas coordenadas pueden quedar vacías. La importación tiene vista previa, rechaza códigos duplicados y no modifica casas existentes; las ubicaciones se editan por separado. Permite 1000 casas por carga y cargas sucesivas, sin un límite total fijo de 200.

Las casas y los residentes son entidades diferentes: cargar un lote vacío no crea una cuenta. Las invitaciones eligen una casa del padrón una vez cargado y pueden asignar varias personas a la misma casa. Para cuentas anteriores, cargar el mismo código que aparece en su referencia de casa conserva la asociación. Las casas permanecen guardadas en SQLite y entran en el backup.

El setup incluye un mapa interactivo Leaflet con fondo de calles OpenStreetMap: elegir una casa, activar «Marcar ubicación», tocar el mapa o mover el pin y guardar. También se puede ingresar un pin o coordenadas de Google Maps manualmente. El centro de referencia facilitado por el usuario es `-34.927686, -58.607191`; no ubica automáticamente ninguna casa. La cantidad inicial sugerida es 33 y puede editarse. «Preparar casas 1 a 33» crea registros sin ubicación y conserva las casas existentes. No se importaron coordenadas estimadas desde la captura adjunta, ni se usa esa captura como fondo editable.

El fondo descarga solamente las teselas visibles, muestra atribución y respeta el caché del navegador; no tiene descarga masiva ni modo offline. El servicio público OSM no cobra por una clave y su disponibilidad no está garantizada; ver [política de teselas](https://operations.osmfoundation.org/policies/tiles/). `VITE_MAP_TILE_URL` permite cambiar el proveedor al compilar; revisar también la atribución al cambiarlo. Se envía referrer de origen en web y se identifica MiBarrio en el user agent de Android. No hay API de Google Maps, geocodificación automática ni resolución de enlaces cortos dentro de la app. Guardar la ubicación no crea una ficha pública en Google. La ubicación de una casa no se presenta como GPS actual de una persona. El croquis de Vecinos permanece disponible para ver los puntos registrados sin fondo externo.

Portería no tiene círculo privado: tanto su pánico como su aviso comunitario toman todos los miembros activos del servidor, aunque una solicitud manipulada incluya una lista reducida. Sus avisos comunitarios se identifican como tales y no equivalen a pánico ni activan sirenas. Los residentes conservan alertas privadas con destinatarios elegidos y pueden incluir a portería explícitamente. Los incidentes anteriores conservan sus destinatarios; modificar contactos no redistribuye una alerta enviada.

## Próximos pasos

La interfaz principal ahora usa textos cortos y dos acciones visibles: pánico y alerta privada. El proyecto Android está generado en `android/`, con HTTP y geolocalización nativos. Ver [generación e instalación de APK](android/README.md). La APK no se compiló en esta PC: faltan Android SDK y JDK 21. No se ha probado todavía en teléfonos. El Action Android genera una APK release firmada y la publica en la web una vez configurados URL, Firebase y secretos. Conservar backup privado de la firma en `data/android-signing/`.

La [comparación de pulsadores](entregables/pulsadores.html) incluye opciones cercanas a US$5, compra por cantidad, receptores y límites de cobertura. La integración física sigue pendiente del piloto.

1. Confirmar invitaciones/solicitudes y recuperación de PIN con el usuario. Recuperación todavía no implementada; no hay envío de correo ni verificación de posesión del email.
2. Revisar UX en teléfonos reales y completar iconos raster para iPhone, service worker y guía de instalación.
3. Configurar VAPID/Firebase y validar recepción en teléfonos reales. La cola, los reintentos y los estados ya están implementados; no equivaler aceptación del proveedor a recepción humana.
4. Implementar recuperación/verificación por correo con proveedor acordado. Para el PIN corto, revisar además protección de cuentas privilegiadas y endurecimiento antes de exposición pública.
5. Elegir sirena de piloto; comprobar el modelo, vincular propiedad de equipo, guardar secretos solo en servidor y validar comandos con vencimiento y apagado local.
6. Definir coordinadores vecinales, contactos locales y protocolo. La app aún no llama a servicios de emergencia.
7. Implementar retención, purga de GPS, registro de consentimientos versionado, migraciones y revisión de seguridad. En esta primera versión las muestras permanecen en la base después de su vencimiento, aunque el vivo deja de exponerse.
8. Elegir PostgreSQL/SQLite para el primer entorno compartido y validar Docker cuando el daemon esté disponible.

El [plan completo](entregables/plan-mibarrio.html) documenta alcance, límites web, etapas y presupuesto. Esta primera iteración cubre la base local, no todo el plan de producción.

Inscripción por enlace compartible desde Administración, aprobación de altas y varias cuentas por casa implementadas. Inicio incluye Mi casa para avisos exclusivos del hogar, con ubicación y audio opcionales.

Novedades separadas de alarmas: mensajes privados de portería por casa, anuncios comunes y reportes con mapa/foto y estados. Disponibles desde Avisos → Novedades, con tutoriales paso a paso.

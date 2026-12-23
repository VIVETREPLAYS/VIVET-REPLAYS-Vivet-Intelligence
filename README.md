# VIVET REPLAYS

Proyecto web para analizar repeticiones HaxBall `.hbr2` y `.hbr` (formato antiguo de Flash) con el motor open-source HaxBall Replay Analyzer (`@hbra/replay-core`) y un lector nativo propio para los `.hbr`. Los `.hbr2` se analizan en el navegador mediante un Web Worker y usan la RAM del dispositivo; el servidor conserva el análisis como respaldo. Incluye cuentas de usuario con registro, login, sesión persistente, logout, cambio de idioma, tema claro/oscuro, identidad personalizada de equipos y dos modos de visualización.

## Requisitos
- Node.js 20 o superior
- Git (solo si el motor no está en `vendor/`)
- Para leer `.hbr`: un compilador C (`cc`), `make` no es necesario y `zlib`. En Debian/Ubuntu: `gcc libc6-dev zlib1g-dev`. La imagen Docker ya lo compila; sin compilador, `.hbr2` sigue funcionando y los `.hbr` muestran un error explicativo.

## Instalación local
```bash
npm install
npm start
```
Abre http://localhost:3000

El motor se incluye en `vendor/haxball-replay-analyzer`. Si falta, `npm install` lo descarga automáticamente (o ejecuta `npm run setup:engine`). Ese comando también compila el lector nativo de `.hbr` en `server/legacy/bin/`; el binario generado no se versiona. El Web Worker del navegador se genera con `npm run build:client-engine` y el bundle de `public/engine/` se versiona para que producción no necesite `esbuild`. Mantén la terminal abierta mientras utilizas la web.

## Cuentas de usuario
- Los usuarios se guardan en `data/users.json` y las contraseñas se almacenan cifradas con scrypt (nunca en texto plano).
- **MIS PARTIDOS**: cada replay analizado con la sesión iniciada guarda automáticamente un resumen (archivo, marcador, MVP, duración y goles) en el historial de esa cuenta. Los análisis nuevos guardan además una copia comprimida del informe y del visor. Pulsa **VOLVER A VER ESTA REPETICIÓN** en cualquier tarjeta con repetición guardada para recargarla sin subir el archivo otra vez. Se conservan los últimos 50 partidos por usuario y solo el propio usuario puede verlos. Es el único historial de partidos: no existe una galería pública, una sección Partidos de la Comunidad ni las rutas `/api/community/...`.
- Las tarjetas antiguas que solo conservan el resumen muestran **Solo resumen · vuelve a analizarla para revivirla**. Vuelve a subir el archivo para crear una tarjeta nueva con el visor completo. Los `.hbr` antiguos también pueden guardarse, pero su informe solo incluye lo que existe en el formato: marcador, goles, equipos, chat y visor.
- En la esquina superior derecha de cada tarjeta hay una **×** para eliminar el partido. Pide confirmación y borra tanto el resumen como su repetición guardada; la acción no se puede deshacer.
- La sesión usa una cookie firmada `HttpOnly` de 7 días; en producción lleva la marca `Secure`.
- `data/` contiene información privada: no la subas a Git ni la compartas. Haz copias de seguridad de esa carpeta.
- En local, las cuentas creadas solo existen en tu ordenador.

## Idioma
- El selector de la barra superior alterna entre **Español**, **English** y **Português**.
- El idioma se guarda en `localStorage` (`vivet:language`), se aplica al instante y se recuerda en ese navegador. El español es el idioma por defecto.
- Se traducen la interfaz, los mensajes de estado, las tarjetas de partido, el informe, el visor, el chat y la tarjeta de jugador. Los nombres personalizados de los equipos se conservan tal como los escribiste.

## Tema y Discord
- **Tema claro/oscuro**: el botón de sol/luna está en la barra superior, junto al selector de idioma y al acceso de cuenta. El tema original (oscuro) es el predeterminado. El modo claro aclara la página con superficies azul grisáceo/crema, no blanco puro, y conserva el visor y la pantalla de carga con su apariencia original. La preferencia se guarda en `localStorage` (`vivet:theme`) y se aplica antes de pintar la página para evitar parpadeos; el icono muestra el modo al que se cambiará (sol en oscuro, luna en claro).
- **Discord**: encima de la cabecera hay una franja pequeña con el enlace **¡ÚNETE A NUESTRO SERVIDOR!** a `https://discord.gg/3rCghPgWbA`; se abre en una pestaña nueva. Es solo acceso a la comunidad en Discord, no una galería de partidos.

## Navegación
- La cabecera muestra el estado **VIVET INTELLIGENCE** junto a la marca y añade accesos directos 3D a **INICIO**, **ANALIZAR** y **REPLAYS**; la sección activa queda resaltada. El menú mantiene una separación extra respecto al bloque de idioma, tema y cuenta.
- En pantallas estrechas la cabecera se reparte en varias filas según el espacio disponible. Los enlaces calculan la altura real de la cabecera para que el inicio de cada sección quede siempre visible debajo de ella.

## Identidad de equipos
- Antes de analizar una repetición, el bloque **IDENTIDAD DEL PARTIDO** permite poner un nombre opcional al equipo rojo y al equipo azul.
- También puedes añadir una foto por equipo (PNG, JPG o WebP). La imagen se recorta en cuadrado en el navegador y se guarda con el partido; si no pones foto, se usa el escudo por defecto.
- Los nombres y fotos aparecen en las tarjetas de **MIS PARTIDOS**, en el informe, en el marcador del visor y al volver a ver una repetición guardada.
- Los límites son 28 caracteres por nombre y 160 KB por imagen ya optimizada; si una imagen no es válida, la app avisa y no analiza el archivo.

## Visor, sonido y estadísticas
- El visor reproduce la repetición sobre el campo con marcador y reloj sincronizados. La barra de reproducción (reproducir/pausar, tiempo, línea de tiempo con goles, velocidad y silenciar) está integrada en la parte inferior del propio contenedor del visor, para no tener que bajar por la página. Permite pausar, avanzar por la línea de tiempo, cambiar la velocidad y silenciar el partido.
- **Modo DT**: botón opcional en la barra del visor para analizar jugadas con el equipo. Añade una capa de dibujo transparente sobre la cancha con lápiz, flechas, círculos, cuatro colores, grosor regulable, borrador individual y **Limpiar pizarra**. Se puede pausar, dibujar y reanudar sin alterar la reproducción.
- **Dos modos de visualización**: elige entre **AVANZADA** (cámara táctica, efectos y etiquetas VIVET) y **ORIGINAL** (aspecto literal de una partida de HaxBall: fondo, color y texturas reales del mapa —césped o pista de hielo—, líneas, arcos, jugadores y balón con su estilo original, sin gradas, publicidad ni efectos VIVET). El fondo se reconstruye con los metadatos `bg` del mapa que guarda el grabador. Si una repetición antigua no incluye esos datos, la app intenta recuperar el fondo real a partir de otro análisis del mismo mapa; si no encuentra ninguna referencia, usa un fondo oscuro neutro en lugar de forzar césped. El modo se cambia desde el propio visor y se recuerda por navegador (`vivet:viewer-mode`); **Avanzada** es el modo por defecto.
- **Cámara**: el visor incluye una cámara de transmisión automática, activada por defecto, que alterna entre campo completo en el saque, seguimiento suave del balón durante el juego y acercamiento/alejamiento progresivo según el tamaño del mapa (`x1`, `x3`, `x4`, `x5`, `x7`, `x11`). “Zoom automático” se puede desactivar; entonces se usan cinco niveles manuales: **1** (vista completa), **2** (1.45×), **3** (1.9×), **4** (2.35×) y **5** (2.8×). Los niveles 4 y 5 solo están disponibles en mapas **x5 o superiores**. La app reconoce el tamaño por el nombre del mapa y, si falta, por su anchura. La preferencia se recuerda en `localStorage`.
- **Extrapolación**: selector compacto de **0, 50, 100, 150 y 200 ms** que avanza la física real de HaxBall desde el fotograma actual, con subpasos de 1/60 s, rozamiento, masas y colisiones de discos, paredes, segmentos rectos/curvos y vértices. Se guarda en `vivet:extrapolation` y se aplica en las vistas Original, Avanzada y al exportar video.
- **Avatares y medidas reales**: los jugadores usan los radios y los avatares del replay (incluidos los cambios con `/avatar`), con jersey o dorsal como respaldo. La pelota usa el radio real del mapa y no se añaden halos ni contornos que inflen su tamaño.
- **Línea de tiempo con goles**: cada gol se marca con una línea roja o azul según el equipo beneficiado; incluye la indicación de autogol cuando corresponde. Al pulsarla, la reproducción se coloca 2 segundos antes del gol para ver la jugada completa.
- **Chat del partido**: los mensajes de jugadores se muestran en tarjetas con su color de equipo, avatar, rol, handle, dorsal, hora y texto. Los goles, pausas y avisos del sistema aparecen como filas compactas. Puedes filtrar entre **Todos** y **Jugadores**; las repeticiones antiguas también se siguen leyendo.
- **Sonido**: incluye toques de balón, un gol con sonido tipo HaxBall y ambiente de grada, cargados desde `public/sounds`. El navegador exige una interacción para reproducir audio: pulsa **VOLVER A VER ESTA REPETICIÓN** o el aviso **TOCA PARA ACTIVAR EL SONIDO**.
- El botón **MUTEAR PARTIDO** / **ACTIVAR SONIDO** silencia todo el partido y recuerda la preferencia en ese navegador (`localStorage`, sin afectar al historial de la cuenta).
- **Compartir replay**: cada repetición guardada tiene un botón **COMPARTIR** (en la tarjeta de Mis Partidos y en la barra "Repetición guardada"). Copia un enlace público `/r/<token>` que muestra el informe y el visor sin necesidad de cuenta. El enlace lleva una tarjeta decorada para Discord/X (título con equipos y marcador, descripción con goles y MVP, imagen de marca `assets/vivet-share-card.png`). El token es aleatorio de 32 caracteres y puedes revocarlo con `DELETE /api/matches/:id/share` (o volviendo a compartir se conserva el mismo enlace). Nota: para que la tarjeta aparezca al pegar el link, la app debe estar publicada en internet (en `localhost` Discord no puede rastrear la página).

- Cada gol muestra un cartel con el equipo, el marcador, el goleador y la asistencia; en propia puerta se indica expresamente. En el modo **ORIGINAL** ese cartel se oculta para mantener el aspecto clásico.
- El informe incluye estadísticas de equipo, MVP, cronología de goles y hasta 16 jugadores destacados ordenados por índice de rendimiento. Si el partido tiene más jugadores, se muestra una nota con el total.
- El índice de rendimiento es una fórmula propia de VIVET, no una puntuación oficial de HaxBall.

## Publicar en internet

La app necesita un servidor Node en ejecución (no vale como web estática). Sirven Render, Railway, Fly.io, un VPS con Nginx o cualquier hosting que ejecute Node 20.

### Opción A: Buildpack del hosting (Render, Railway, Fly...)
1. Sube el proyecto a un repositorio de GitHub (incluye `vendor/`; `node_modules/`, `data/` y `.env` quedan fuera por `.gitignore`).
2. Crea el servicio con:
   - Build command: `npm ci`
   - Start command: `npm start`
   - Node 20 o superior
3. En las variables de entorno define:
   - `NODE_ENV=production`
   - `SESSION_SECRET=<cadena aleatoria de 32 o más caracteres>` (opcional pero recomendado; genera una con `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
   - `SUPABASE_URL=https://<proyecto>.supabase.co` y `SUPABASE_SERVICE_KEY=<service_role key del proyecto>` (opcionales; necesarias juntas para la persistencia en Supabase)
   - `VIVET_DATA_DIR=<ruta de la caché local>` (opcional; por ejemplo `/app/data`)
   - `PORT` normalmente lo asigna el hosting; no lo fijes salvo que te lo pidan.
4. Configura Supabase si quieres conservar cuentas y repeticiones aunque el disco sea efímero (es el caso de Render Free). Si no usas Supabase, añade un **disco/volumen persistente** y móntalo en la ruta de `VIVET_DATA_DIR`; sin Supabase ni disco, las cuentas se borran en cada redeploy o reinicio.

### Persistencia con Supabase (recomendada en Render Free)
Render Free no conserva el sistema de archivos entre reinicios. La app puede respaldar en Supabase:

- `users.json`, `session.key` y `map-backgrounds.json` en la tabla `vivet_files`.
- Las repeticiones guardadas en el bucket privado `replays`.

Define `SUPABASE_URL` y `SUPABASE_SERVICE_KEY` en el hosting. La service key da acceso completo al proyecto: guárdala como secreto y nunca la publiques ni la pongas en el cliente.

Estructura mínima en el SQL Editor de Supabase:

```sql
create table if not exists public.vivet_files (
  file_path text primary key,
  content text not null,
  updated_at timestamptz not null default now()
);

insert into storage.buckets (id, name, public)
values ('replays', 'replays', false)
on conflict (id) do nothing;
```

`file_path` debe ser clave primaria (o única) para que los guardados actualicen el archivo existente. El bucket debe ser privado; la app usa la service key y no necesita exponerlo. Si falta la tabla, el bucket o el permiso, la consola muestra el error concreto de Supabase y el guardado no se da por completado.

Al arrancar, el servidor espera a que termine la restauración antes de abrir el puerto. Si falla, registra el error y no inicia para evitar sobrescribir datos remotos; Render reintentará el arranque. La caché de `VIVET_DATA_DIR` puede seguir siendo efímera: las cuentas y repeticiones se recuperan de Supabase.

### Opción B: Docker
```bash
docker build -t vivet-replays .
docker run -d --name vivet-replays \
  -p 3000:3000 \
  -e SESSION_SECRET="una-cadena-larga-y-aleatoria" \
  -v vivet-data:/app/data \
  vivet-replays
```
Abre http://localhost:3000. El volumen `vivet-data` conserva las cuentas entre actualizaciones. Si usas un bind mount, asegúrate de que el usuario `node` (UID 1000) pueda escribir en la carpeta.

### Opción C: VPS con Nginx
1. Instala Node 20, copia el proyecto y ejecuta `npm ci`.
2. Ejecuta `NODE_ENV=production SESSION_SECRET=... VIVET_DATA_DIR=/var/lib/vivet-data PORT=3000 npm start` con `pm2`, `systemd` o similar.
3. Pon Nginx delante con HTTPS (Certbot) y pasa las cabeceras `X-Forwarded-For` y `X-Forwarded-Proto`. Ese es el modo de despliegue con el que las cookies `Secure` y la limitación de intentos funcionan correctamente.
4. No expongas el puerto 3000 directamente a internet.

### Notas para producción
- Usa **una sola instancia** de la app: el almacenamiento en JSON no se comparte entre varias instancias. Si más adelante necesitas escalar, migra las cuentas a una base de datos.
- La app ya escucha en `0.0.0.0` y respeta `PORT`.
- Cabeceras de seguridad (Helmet + CSP), `trust proxy`, límite de intentos en login/registro y validación de entradas están activados.
- Los `.hbr2` se analizan normalmente en el navegador mediante el Web Worker y el resultado se guarda, si hay sesión, con `POST /api/matches/save-client-analysis` (cuerpo JSON de hasta 80 MB). El respaldo del servidor para `.hbr2` solo acepta archivos de hasta **1.5 MB**: si el navegador no puede procesar uno más grande, la API devuelve `413 hbr2_fallback_too_large` en lugar de arriesgar la memoria de Render Free. Los `.hbr` mantienen el límite de subida de 8 MB y se procesan con su lector nativo en un proceso hijo aislado con un límite de heap de 410 MB. El servidor permite un solo análisis de respaldo (`.hbr2` o `.hbr`) a la vez; al terminar, el proceso hijo se cierra y libera su memoria.
- No se recomienda un hosting serverless (Vercel/Netlify Functions) por el tamaño de subida y la duración del análisis.
- El servidor se cierra de forma ordenada con `SIGINT`/`SIGTERM`.

## Importante
- Se admiten archivos `.hbr2` y `.hbr` antiguos de hasta 8 MB.
- El lector `.hbr` es propio y nativo: reconstruye el visor simulando la física del replay. El formato `.hbr` no guarda autor de cada gol ni estadísticas de jugadores, tiros, pases o posesión, así que esas secciones no se inventan ni se muestran. Si un archivo contiene varios partidos, se devuelve un solo informe combinado y no se dividen.
- El modo liga no se aplica a los `.hbr`: se analizan como un partido normal porque el formato no permite reconstruir sus comandos con fiabilidad.
- El índice MVP es una fórmula propia de VIVET, no una puntuación oficial de HaxBall.

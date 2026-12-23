# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Jugadores de HaxBall que quieren revisar una repetición propia o de su comunidad sin depender de una herramienta externa. La norma de uso es cualquier jugador de HaxBall, no un rol administrativo concreto.

## Product Purpose

Convertir un archivo de repetición HaxBall `.hbr2` o `.hbr` en un informe web y un visor reproducibles: marcador, goles, estadísticas de equipo, MVP, jugadores destacados, cronología, chat, sonido y una lectura visual del partido. El producto permite además guardar partidos en la cuenta en **Mis Partidos**, un historial privado, volver a verlos y compartirlos mediante un enlace público.

## Positioning

Analizador y visor de repeticiones HaxBall en español, con una capa de análisis de liga opcional que entiende fragmentos de partido, `!swap`, `!rr`, pausas y cambios de jugadores. Reúne reproducción, estadísticas, historial privado y enlaces compartibles en una misma aplicación web autoalojable, sin convertir la subida normal en un análisis de liga.

## Operating Context

- Los `.hbr2` se analizan siempre en el navegador del usuario mediante un Web Worker, usando la RAM del dispositivo y mostrando el progreso real. El flujo web nunca los reenvía al servidor ni aplica el límite de memoria ofrecido por el respaldo del servidor; si el navegador no puede procesarlos, devuelve un error claro sin analizarlos. Al terminar, el resultado normalizado se envía a `POST /api/matches/save-client-analysis` si hay sesión iniciada. Los `.hbr` se procesan con el lector C nativo en el servidor. En hostings con disco efímero (como Render Free), las cuentas y repeticiones se restauran desde Supabase (`vivet_files` y el bucket privado `replays`) antes de abrir el puerto.
- El flujo principal es subir una repetición, opcionalmente marcar **MODO LIGA**, analizar, revisar el informe y reproducirla en el visor. En modo liga se pregunta antes por el test de lag y se ofrecen decisiones sobre marcadores cuando corresponde.
- Las cuentas guardan un historial privado y sus repeticiones en **Mis Partidos**; los enlaces públicos de un partido concreto usan `/r/<token>`. No existe una galería pública de partidos ni una sección Partidos de la Comunidad. El producto está pensado también para pantallas estrechas.
- La interfaz está disponible en español (por defecto), inglés y portugués. El análisis de una repetición y sus datos son el núcleo de la experiencia.

## Capabilities and Constraints

- **Capacidades confirmadas:** carga de `.hbr2` y `.hbr` antiguos hasta 8 MB; informe con marcador, MVP, estadísticas, goles y jugadores para `.hbr2`; para `.hbr`, solo los datos reales del formato (marcador, goles, equipos, chat y visor) y una nota que explica las secciones ausentes; visor con reproducción integrada en el contenedor, línea de tiempo, cámara, modos **Avanzada** y **Original**, **Modo DT** con capa de dibujo táctica opcional, chat, sonido y compartir; cuentas con historial privado de hasta 50 partidos por usuario en **Mis Partidos**; identidad personalizada de equipos; tema claro/oscuro; español, inglés y portugués; modo liga opcional con detección de comandos, combinación de fragmentos, `!swap` y `!rr`; preguntas explícitas de confirmación antes de cambiar o reiniciar marcadores.
- **Restricción durable del propietario:** toda la lógica actual debe permanecer intacta. Los cambios futuros de apariencia, tipografía, espaciados y colores no deben alterar reproducción, listados de replays, botones de acción, formularios, enlaces, conexiones con datos/API, rutas, IDs ni nombres de funciones existentes.
- **Límites técnicos conocidos:** una sola instancia de la app; almacenamiento en archivos JSON con respaldo opcional en Supabase; Node.js 20 o superior; no es un hosting serverless ni una web estática; el análisis local de `.hbr2` depende de la RAM y del soporte de Web Workers del navegador, y el flujo web no lo deriva al servidor ni a un límite de 410 MB (los `.hbr` mantienen el límite de subida de 8 MB); el lector `.hbr` necesita compilador C y zlib en tiempo de build (la imagen Docker lo incluye) y no inventa estadísticas que el formato no guarda; los `.hbr` no usan modo liga y combinan varios partidos en un solo informe.
- **Accesibilidad:** se aplican prácticas básicas (contraste, foco visible, navegación por teclado y uso en móvil). No se ha comprometido un nivel WCAG formal.

## Brand Commitments

- Nombre y marco de marca: **VIVET Replays** / **VIVET Intelligence**.
- Comunidad VIVET como contexto de uso y comunicación; la franja de acceso al Discord forma parte de la identidad actual. No existe galería pública ni sección Partidos de la Comunidad; el historial de partidos es privado en **Mis Partidos**.
- El español es el idioma por defecto y la interfaz se ofrece también en inglés y portugués.
- Se conservan los activos y la identidad visual existentes; no se ha autorizado una marca nueva.

## Evidence on Hand

- `README.md`: alcance, cuentas, idioma, tema, navegación, identidad de equipos, visor, Modo DT, compatibilidad `.hbr`, publicación y límites del producto.
- Código y activos en `server/`, `public/` y `vendor/`: implementación del informe, visor, modo liga, estadísticas, traducciones, imágenes y sonidos.
- No hay testimonios, métricas de uso, casos de estudio ni precios en el repositorio; no deben inventarse.

## Product Principles

1. La repetición y sus datos mandan: la interfaz debe hacer más fácil entender y revivir el partido, no competir con él.
2. Las acciones que alteran el marcador se explican y se preguntan; el usuario puede mantener el resultado actual.
3. El modo liga es opt-in: una subida normal conserva el comportamiento normal de análisis y reproducción.
4. Al mejorar la apariencia se preservan los contratos existentes (rutas, IDs, funciones, formularios, enlaces, API y datos).
5. La experiencia debe ser clara para cualquier jugador de HaxBall y mantener la identidad VIVET sin inventar funciones ajenas al análisis de repeticiones.

## Accessibility & Inclusion

Prácticas básicas confirmadas: buen contraste, foco visible, navegación por teclado y uso en móvil. No se exige un nivel WCAG formal. El uso en pantallas estrechas forma parte del contexto actual.

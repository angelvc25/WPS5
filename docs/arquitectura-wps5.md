# WPS5 · Guía de la implementación de escritorio

## Dónde trabajar

| Área | Punto de entrada | Responsabilidad |
| --- | --- | --- |
| Escritorio | `frontend/electron/main.js` | Crea la ventana, inicia los servicios locales y sirve la exportación web en producción. En desarrollo conecta a Expo en el puerto 8081. |
| Puente con Windows | `frontend/electron/preload.js`, `frontend/electron/ipc/` | Expone `window.electronAPI`. Los manejadores se reparten entre biblioteca, sistema, metadatos, emulación, Steam, Epic y overlay. |
| Sesión | `frontend/app/_layout.tsx`, `frontend/contexts/` | Vídeo de arranque, selección de perfil, idioma, tema y colecciones. |
| Inicio | `frontend/app/(tabs)/index.tsx` | Coordina la navegación, los fondos, el carrusel, los widgets, los modales y el lanzamiento de juegos. |
| Entrada | `frontend/hooks/useFocusNavigation.ts`, `useGamepadInput.ts` | Mantienen el foco y traducen acciones de teclado y mando. |
| Datos | `frontend/hooks/useLibrary.ts`, `useSteamSync.ts` | Cargan los datos locales y combinan las fichas con Steam, Epic y Xbox. |
| Logros | `frontend/components/TrophiesView.tsx`, `frontend/services/gameTrophiesService.ts` | Construyen la lista de candidatos, consultan resúmenes y resuelven los trofeos de cada juego compatible. |
| Tienda | `backend/src/app.js` | API Express con rutas `/api/store` y `/api/psn`. Usa el puerto 3000 por defecto. |

## Del arranque a la primera interacción

1. Electron inicializa `database.json` en el directorio de datos de usuario y crea la ventana. La muestra al recibir `ready-to-show`.
2. Tras seleccionar un perfil, Inicio solicita los datos por IPC. Cuando la interfaz y las aplicaciones están listas, `useLibrary` intenta precargar el fondo y emite `wps5-home-ready`. El layout tiene una espera de seguridad de ocho segundos.
3. Al retirarse la selección de perfil, `markLauncherRevealed` activa el reloj de `useLauncherSettled.ts`. Este observa los intervalos entre fotogramas con `requestAnimationFrame`. Cada etapa tiene un tiempo máximo para evitar dejar oculta la interfaz en equipos lentos.
4. `settled` monta el panel de bienvenida. `animReady` anima la opacidad y el desplazamiento de ese mismo panel. `introReady` inicia las entradas escalonadas de las tarjetas. `introDone` llega 1,8 segundos después y habilita las consultas de los widgets y la sincronización de tiendas.

Si hay tirones, conviene distinguir la entrada de las tarjetas de la carga posterior de datos. Una advertencia `[launcher-clock] TIMEOUT sin estabilizar` indica que una etapa avanzó sin reunir los fotogramas estables previstos. Por sí sola no identifica la causa.

## Animaciones y portadas

El primer render de `useSteamSync` recupera las cachés de Steam por cuenta y de Epic por equipo. La lectura de la base local de Epic también se inicia antes de la entrada. La sincronización remota puede completar las fichas después. Si la portada tarda, `ConsoleCarousel` muestra el título sobre un fondo oscuro. Electron conserva la caché HTTP al minimizar y al abrir un juego.

`AnimatedCardWrapper` separa la entrada escalonada de la transición CSS de foco. `DesktopMotionConfig` actualiza Reanimated cuando cambia la preferencia de movimiento del sistema o la ventana recupera el foco. Las animaciones siguen respetando el movimiento reducido de Windows.

- `components/home/CarouselBackground.tsx` conserva el fondo visible mientras carga el siguiente. Tras 100 ms de foco estable solicita la imagen y espera a que se decodifique. El primer cambio y los siguientes usan un barrido CSS de 750 ms. Si cambia la selección, descarta las respuestas anteriores. El sentido depende del índice y del ajuste de inversión.
- `components/home/panelMotion.ts` calcula las posiciones de la cabecera, el carrusel y el panel según el foco. Chromium interpola esos estilos durante 300 ms. Al bajar a Jugar, el desplazamiento vertical del scroll sigue en cero. El movimiento proviene del cambio de altura del carrusel y la cabecera, del espacio superior y de la traslación de la ficha. Las filas inferiores conservan sus destinos de scroll en `useFocusNavigation.ts`.

## Catálogo y último juego

- `loadApps()` lee la biblioteca por IPC y conserva las fichas locales en `games`. `lastPlayedGame` indica qué juego representa la tarjeta especial. Los fijados conservan su posición.
- `markGameAsLastPlayed()` actualiza la fecha al lanzar el juego. Solo la lista de Inicio, `currentData`, omite la tarjeta normal del juego ya representado en `last_played`.
- `catalog` aplica las ediciones locales una vez por ficha. `displayedLibraryGames` conserva las reglas de cada pestaña y `LibraryGrid` decide qué juegos están instalados. Búsqueda utiliza `searchableLibraryGames`.
- Logros combina las fichas de búsqueda con los registros locales disponibles mientras las tiendas sincronizan. Da prioridad al juego desde el que se abre la vista y luego a los recientes. Elimina duplicados por identificador. El barrido en segundo plano revisa hasta 25 candidatos adicionales. La presencia en Biblioteca no garantiza que existan trofeos compatibles.

## Comprobación en Windows

Desde `frontend`, ejecutar `npm run web` y, en otra terminal, `npm run electron:dev`. Para validar el código, ejecutar `npx tsc --noEmit` y `node --test tests/*.test.js`. El instalador se genera con `npm run electron:build`. Una instalación anterior sigue ejecutando su propia copia.

1. Para medir el arranque en frío, usar una compilación actualizada con el contador de FPS activado en ajustes de rendimiento. Reiniciar Windows y entrar con el mismo usuario, fondo y monitor. Anotar cuándo empiezan los tirones y cuánto duran. Repetir el recorrido tras Ctrl + R. La recarga conserva el proceso principal de Electron y parte de la caché.
2. Para comprobar la biblioteca, lanzar un juego A con logros conocidos, cerrarlo y revisar Inicio, Biblioteca y Logros. Repetir con B y recargar. A debe volver al carrusel si cabe dentro del límite configurado. B debe ocupar una sola tarjeta de Inicio. Ambos deben conservar sus fichas.
3. Repetir con un juego fijado y una ficha de Steam con título personalizado. El fijado debe mantener su posición y el título editado debe coincidir entre Biblioteca y Logros.

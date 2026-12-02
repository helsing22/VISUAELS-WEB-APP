# VISUALES WEB APP

Interfaz web moderna para **explorar, buscar y descargar** el contenido de [visuales.uclv.cu](https://visuales.uclv.cu/) de forma rapida y organizada.

El sitio original es un indice de directorios en texto plano, sin API ni buscador. Esta app lo lee en vivo desde el navegador y lo convierte en una biblioteca visual con buscador global instantaneo, filtros, favoritos y descarga directa.

**100% estatica y sin backend**: lista para GitHub Pages.

---

## Caracteristicas

- **Explorador por categorias**: Peliculas, Series, Documentales, Musica, Libros, Infantiles, Reality Shows y mas.
- **Buscador global instantaneo**: indexa el arbol completo del sitio (`listado.html`, ~4.4 MB, se descarga una vez y queda en tu navegador via IndexedDB) y busca en los miles de archivos a la vez, sin volver a pedir nada al sitio.
- **Vista Recientes**: lo ultimo agregado al sitio, ordenado por fecha.
- **Metadatos automaticos**: anio, calidad (720p/1080p/HEVC...), temporada/episodio y tipo de archivo inferidos del nombre.
- **Filtros y orden**: por tipo (video, audio, documento, subtitulo, comprimido), por nombre, fecha o tamano; filtro rapido dentro de cada carpeta.
- **Descarga directa**: enlace original del sitio + copiar enlace (ideal para gestores como IDM o Xtreme Download Manager) y apertura directa en pestaña nueva.
- **Favoritos e historial**: guardados en tu navegador, sin cuentas ni servidores.
- **Deteccion de zona y red**: la app lee la zona horaria del equipo (`America/Havana` = Cuba) y prueba la red automaticamente: sabe si estas en La Habana o fuera, ordena las vias de conexion segun tu zona (en Cuba el directo primero; desde fuera, proxies), evita perder tiempo y datos en vias condenadas al geo-bloqueo y explica cada fallo con un diagnostico concreto. Chip de estado en la barra superior, panel "Zona y red" en Ajustes (con anulacion manual si tu reloj no tiene buena zona) y la prueba se puede repetir cuando quieras.
- **Modo local**: script `server.py` incluido que sirve la app y el contenido en el mismo origen (sin CORS y sin proxies), la opcion mas rapida y fiable desde Cuba.
- **PWA instalable**: manifest + service worker para tenerla como app en el movil.

## Cómo funciona (sin API)

1. **Explorar**: la app pide la pagina del directorio (p. ej. `https://visuales.uclv.cu/Peliculas/`), la parsea en el navegador y la pinta con tarjetas, badges y filtros.
2. **Buscar**: descarga `listado.html` (arbol completo del sitio), reconstruye las rutas de cada archivo y guarda un indice ligero en IndexedDB. La busqueda corre en memoria: resultados al instante.
3. **Descargar**: los enlaces apuntan al archivo original del sitio. Copiar el enlace a un gestor de descargas suele ser la mejor opcion.

### Vias de conexion (en orden automatico)

| Via | Descripcion |
| --- | --- |
| Servidor local | `server.py` expone el sitio en `/vx/` en el mismo origen: sin CORS y sin bloqueos (recomendado desde Cuba). |
| Directo | Funciona solo si el sitio envia cabeceras CORS o si la app se sirve desde el propio dominio. |
| Proxies publicos | AllOrigins, corsproxy.io, CodeTabs, cors.workers.dev (pueden fallar o saturarse). |
| Proxy personalizado | Plantilla configurable en Ajustes, p. ej. `https://mi-worker.tld/?url={url}`. |

> **Nota**: el sitio aplica **geo-bloqueo** (redirige a `oops.uclv.edu.cu` a IPs de fuera de Cuba) y **no envia cabeceras CORS**. Por eso, desde GitHub Pages la app prueba automaticamente las vias anteriores; si todas fallan, la solucion garantizada es el modo local (`python server.py`) o servir la app desde la propia red del campus. En **Ajustes** hay un **diagnostico** que prueba cada via y muestra cual funciona.

### Deteccion de zona (¿estas en La Habana?)

Al arrancar, la app:

1. **Lee la zona horaria del equipo** con `Intl.DateTimeFormat()`: si es `America/Havana`, el usuario esta en Cuba y el chip de la barra superior lo muestra (verde). Si el equipo no reporta zona fiable, marca "Sin determinar" y permite fijarla a mano.
2. **Prueba la red** en segundo plano contra `Recientes/` (respuesta minima, cacheada 10 minutos para no gastar datos):
   - `Directo OK`: el navegador lee el sitio directamente.
   - `Llega pero sin lectura (CORS)`: la red alcanza el sitio, pero el navegador bloquea la lectura (tipico en Cuba via GitHub Pages; la solucion es el modo local).
   - `Geo-bloqueo`: la peticion viene de una IP exterior.
   - `Sin acceso`: el sitio no responde (caido, congestion o red bloqueada).
3. **Ordena las vias** segun el resultado: en Cuba el directo va primero (con timeout mas largo para redes nacionales lentas) y los proxies publicos se omiten si la prueba demostro que no sirven; desde fuera, los proxies van primero.

El veredicto se puede anular en **Ajustes -> Zona y red** ("Estoy en Cuba / Estoy fuera") o por URL: `?zone=cuba`, `?zone=world` o `?tz=America/Havana`.

## Deployment en GitHub Pages

### Opcion A - desde la rama (la mas simple)

1. En el repo: **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**.
2. Branch: `main`, carpeta: `/ (root)`. Guardar.
3. En 1-2 minutos la app estara en: `https://helsing22.github.io/VISUAELS-WEB-APP/`

### Opcion B - via GitHub Actions

1. En el repo: **Settings -> Pages -> Source: GitHub Actions**.
2. En la pestaña **Actions**, selecciona el workflow **Deploy a GitHub Pages** y pulsa **Run workflow** (tambien se ejecuta en cada push a `main`).

### Modo local (recomendado dentro de Cuba)

```bash
git clone https://github.com/helsing22/VISUAELS-WEB-APP.git
cd VISUAELS-WEB-APP
python server.py        # abre http://localhost:8080
```

Sin dependencias: solo Python 3 estandar. Tambien funciona en Termux (Android).

## Estructura del proyecto

```
VISUAELS-WEB-APP/
├── index.html                  # shell de la app
├── manifest.webmanifest        # PWA
├── sw.js                       # service worker (cache del shell)
├── server.py                   # modo local: statics + proxy /vx/
├── assets/
│   ├── css/style.css           # tema oscuro/claro, componentes
│   ├── js/
│   │   ├── config.js           # categorias, tipos, proxies, constantes
│   │   ├── icons.js            # iconos SVG en linea
│   │   ├── store.js            # ajustes, favoritos e historial (localStorage)
│   │   ├── db.js               # indice global en IndexedDB + busqueda
│   │   ├── fetcher.js          # multi-via: local -> directo -> proxies
│   │   ├── parser.js           # parser del autoindex y del arbol listado.html
│   │   └── app.js              # router (hash) y vistas
│   └── img/favicon.svg
└── .github/workflows/pages.yml # deploy opcional via Actions
```

## Personalizacion rapida

- **Categorias**: edita `CATEGORIES` en `assets/js/config.js`.
- **Proxies**: edita `PROXIES` en el mismo archivo o usa el proxy personalizado en Ajustes.
- **Colores/tema**: variables CSS al inicio de `assets/css/style.css`.
- **URL del sitio**: constante `SITE` en `config.js` (por si cambia el dominio o usas un mirror).

## Limitaciones conocidas

- El geo-bloqueo y la falta de CORS del sitio pueden impedir el uso desde GitHub Pages fuera de Cuba; el diagnostico de Ajustes lo confirma y el modo local lo resuelve.
- Los proxies publicos son gratuitos y saturables: pueden fallar en horas punta.
- El indice global depende de `listado.html`; si el sitio deja de publicarlo, la busqueda global deja de actualizarse (explorar siempre funciona en vivo).

## Uso responsable

Proyecto de utilidad personal para navegar mas comodo un contenido ya publico. Respeta los derechos de autor de las obras y las normas de tu institucion.

## Licencia

MIT - ver [LICENSE](LICENSE).

# VISUALES WEB APP

Buscador web para el contenido de [visuales.uclv.cu](https://visuales.uclv.cu/): rapido, organizado y **sin intermediarios**.

El sitio original es un indice de directorios sin API ni buscador. Esta app incluye un **indice estatico** del sitio dentro de la propia app: buscar y navegar funciona al instante, incluso sin conexion, y **al descargar se abre el enlace directo del archivo en el servidor original** — el navegador habla con `visuales.uclv.cu`, sin proxies ni servidores en medio. Eso elimina los errores de CORS y de proxies publicos de la version anterior.

**100% estatica**: lista para GitHub Pages, sin backend.

---

## Como funciona

1. **Buscar y navegar**: la app carga un indice de **261.924 entradas** (29.977 carpetas + 231.947 archivos) que vive en el repo como partes de texto (`assets/data/`). Todo corre en tu navegador: resultados instantaneos, filtros por tipo, resaltado de coincidencias.
2. **Descargar**: cada archivo tiene el boton **Descargar** que abre `https://visuales.uclv.cu/<ruta>` en una pestana nueva (enlace directo, ideal tambien para copiarlo a un gestor como IDM). Las carpetas se abren en la app o en el sitio original.
3. **Actualizar el indice** (opcional, desde Cuba): abre [`listado.html`](https://visuales.uclv.cu/listado.html) en el navegador, guardalo (Ctrl+S) y subelo en **Ajustes -> Indice de busqueda**. La app acepta el HTML guardado, el MHTML de "pagina completa" o el `listado.txt`, y actualiza la estructura de carpetas al momento sin tocar la red.

### Datos del indice

| Fuente | Que aporta | Fecha |
| --- | --- | --- |
| `listado.html` del sitio (guardado por el usuario) | estructura completa de carpetas (29.994) con nombres exactos | 2026-12-05 |
| [brayanbc22/VEMP](https://github.com/brayanbc22/VEMP) (`mapa_base.json.gz`) | archivos de todo el sitio, validados contra las carpetas actuales | 2025-11-27 |
| [ManuelAlex18/Buscador-Visuales](https://github.com/ManuelAlex18/Buscador-Visuales) | archivos de Peliculas y Series (mas frescos) | 2026-03-06 |

Los archivos de carpetas creadas despues de esas fechas pueden faltar del buscador, pero la carpeta si aparece y puedes abrirla en el sitio original.

## Caracteristicas

- **Inicio organizado**: estadisticas y tarjetas por categoria (Peliculas, Series, Musica, Infantiles, Cursos, MegaLibros...).
- **Buscador instantaneo**: busca por nombre (y como segunda pasada por ruta completa), con filtros de tipo y resaltado. No distingue tildes: buscar `peliculas` encuentra `Películas`.
- **Explorador de carpetas** con breadcrumb, orden A-Z/Z-A y paginacion.
- **Descarga directa** + copiar enlace al portapapeles.
- **Favoritos, recientes e historial** guardados en tu navegador (sin cuentas).
- **Deteccion de zona por zona horaria** (`America/Havana` = Cuba) con chip de estado y opcion manual en Ajustes. Solo informativa: no es necesario para nada, porque la app ya no depende de la red para buscar.
- **PWA instalable** (manifest + service worker con cache del shell y del indice).
- **Indice personalizable**: sube tu propio `listado.html` para refrescar la estructura.

## Deployment en GitHub Pages

### Opcion A - desde la rama (la mas simple)

1. En el repo: **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**.
2. Branch: `main`, carpeta: `/ (root)`. Guardar.
3. En 1-2 minutos la app estara en: `https://helsing22.github.io/VISUAELS-WEB-APP/`

### Opcion B - via GitHub Actions (recomendada)

1. En el repo: **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
2. El workflow **Build indice y Deploy a GitHub Pages** (`.github/workflows/pages.yml`) se ejecuta en cada push a `main`: genera el indice, lo commitea al repo y publica el sitio. Tambien puedes lanzarlo a mano desde la pestana **Actions**.
3. La app estara en: `https://helsing22.github.io/VISUAELS-WEB-APP/`

> Con cualquiera de las dos opciones, el primer run del workflow deja el indice commiteado en el repo, asi que el sitio queda completo.
>
> Nota: si renombras el repo (por ejemplo `VISUAELS` -> `VISUALES`), actualiza la constante `REPO_URL` en `assets/js/config.js` y la URL de clonado de este README.

### Desarrollo local

```bash
git clone https://github.com/helsing22/VISUAELS-WEB-APP.git
cd VISUAELS-WEB-APP
python server.py        # abre http://localhost:8080
```

Sin dependencias: solo Python 3 estandar. Funciona tambien en Termux (Android).

## Regenerar el indice

Las partes del indice (`assets/data/vx-index-*.txt` + `meta.json`) se generan **automaticamente en GitHub Actions**: en cada push a `main`, el workflow ejecuta `scripts/bake_ci.py`, que descarga las fuentes publicas (pinneadas por commit), aplica el delta de carpetas frescas (`scripts/data/*.gz.b64`, derivado del `listado.html` oficial del 2026-12-05), y commitea el resultado. Verificado localmente: la salida es identica byte a byte al bake de referencia.

Para regenerarlo en tu maquina:

1. Consigue las fuentes descritas en la tabla anterior (los JSON de VEMP y Buscador-Visuales).
2. Ejecuta `VWA_LOCAL_SRC=/ruta/de/los/json python3 scripts/bake_ci.py`, o usa `scripts/bake_index.py` si ya tienes las carpetas frescas extraidas.
3. El script normaliza rutas, descarta basura (`jpg`, `nfo`, `db`...), valida que cada archivo pertenezca a una carpeta actual y parte el resultado en trozos de ~2 MB.

## Estructura del proyecto

```
VISUAELS-WEB-APP/
├── index.html                  # shell de la app
├── manifest.webmanifest        # PWA
├── sw.js                       # service worker (shell + indice, runtime)
├── server.py                   # servidor de desarrollo estatico
├── assets/
│   ├── css/style.css           # tema oscuro/claro, componentes
│   ├── data/                   # indice estatico (meta.json + vx-index-NN.txt)
│   ├── js/
│   │   ├── config.js           # constantes, tipos, enlace directo, zona
│   │   ├── icons.js            # iconos SVG en linea
│   │   ├── store.js            # tema, favoritos, historial, recientes
│   │   ├── db.js               # IndexedDB (indice personalizado subido)
│   │   ├── parser.js           # parser de listado.html / MHTML / arbol txt
│   │   ├── data.js             # carga del indice, busqueda y navegacion
│   │   └── app.js              # router (hash) y vistas
│   └── img/favicon.svg
├── scripts/
│   ├── bake_ci.py              # genera el indice en CI (fuentes + delta)
│   ├── bake_index.py           # variante local del bake
│   └── data/*.gz.b64           # delta de carpetas frescas (listado oficial)
└── .github/workflows/pages.yml # bake del indice + deploy via Actions
```

## Uso responsable

Proyecto de utilidad para navegar mas comodo un contenido ya publico. No se aloja ni se redistribuye contenido: las descargas son entre tu navegador y el servidor original. Respeta los derechos de autor de las obras y las normas de tu institucion.

## Licencia

MIT - ver [LICENSE](LICENSE).

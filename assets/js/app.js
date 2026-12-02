/* Visuales Web App - aplicacion principal (router + vistas) */

import {
  SITE, SITE_NAME, CATEGORIES, HIDDEN_ROOT, PAGE_SIZE, LISTADO_URL, REPO_URL,
  TYPE_LABELS, FILTER_TYPES, iconOfType, typeOf,
} from './config.js';
import { icon, hydrateStaticIcons } from './icons.js';
import {
  applyTheme, getSettings, setSetting,
  getFavorites, isFavorite, toggleFavorite,
  getHistory, pushHistory, clearHistory,
} from './store.js';
import { fetchPage, fetchWithProgress, detectLocalMode, localModeActive, ERR,
  getZoneInfo, resetZoneCache, zoneLabel, utcLabel, probeNetwork, probeStatus, probeDetailText } from './fetcher.js';
import { parseAutoindex, parseListado, guessMeta } from './parser.js';
import { loadIndexFromDb, saveIndex, clearIndex, indexLoaded, indexStats, searchIndex } from './db.js';

/* ---------- estado global ---------- */

const view = document.getElementById('view');
const modal = document.getElementById('modal');
const searchInput = document.getElementById('globalSearch');

let currentCtl = null;              // AbortController de la vista actual
const dirCache = new Map();         // ruta -> { entries, ts } (cache de sesion)
const CACHE_TTL = 5 * 60 * 1000;

let browseState = {                 // estado de la vista de exploracion actual
  entries: [], visible: PAGE_SIZE, q: '', type: 'all', sort: 'name', total: 0,
};

/* ---------- arranque ---------- */

hydrateStaticIcons();
applyTheme();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

detectLocalMode().then(() => { paintZoneChip(); if (route().name === 'home') renderHome(); });
loadIndexFromDb().then((rows) => {
  if (rows && ['indice', 'search'].includes(route().name)) render();
});

window.addEventListener('hashchange', render);
document.addEventListener('keydown', onGlobalKey);
searchInput.addEventListener('keydown', onSearchKey);

render();

/* Detecta la zona y, en segundo plano, prueba la red para el chip de estado */
initZoneProbe();

/* ---------- utilidades ---------- */

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toast(msg, kind = 'info') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = icon(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info') + '<span>' + esc(msg) + '</span>';
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2600);
  setTimeout(() => el.remove(), 3000);
}

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch { /* noop */ }
  ta.remove();
  return Promise.resolve();
}

function encPath(p) { return encodeURIComponent(p); }

function decPath(p) { try { return decodeURIComponent(p); } catch { return p; } }

function fmtDate(d) {
  if (!d) return '';
  return d.replace('T', ' ');
}

function prettySize(s) { return s || ''; }

/* ---------- deteccion de zona y red ---------- */

function initZoneProbe() {
  paintZoneChip();
  probeNetwork().then(() => {
    paintZoneChip();
    if (route().name === 'home') renderHome();
  }).catch(() => { paintZoneChip(); });
}

function paintZoneChip() {
  const el = document.getElementById('zoneChip');
  if (!el) return;
  const z = getZoneInfo();
  const p = probeStatus();
  el.classList.remove('hidden');
  el.className = 'zonechip zone-' + z.zone;
  const dot = p === 'direct_ok'
    ? '<span class="zdot" title="Red: OK"></span>'
    : p === 'net_only'
      ? '<span class="zdot warn" title="Red: el navegador no puede leer el sitio (CORS)"></span>'
      : p === 'unreachable'
        ? '<span class="zdot bad" title="Red: sin acceso al sitio"></span>'
        : p === 'geoblock'
          ? '<span class="zdot warn" title="Red: geo-bloqueo"></span>'
          : '';
  el.innerHTML = icon(z.zone === 'world' ? 'globe' : 'pin') + dot
    + '<span class="zonetxt">' + esc(zoneLabel(z.zone)) + '</span>';
  el.title = 'Zona horaria: ' + (z.tz || 'desconocida') + ' (' + utcLabel(z.offsetMin) + ')'
    + '\nDeteccion: ' + z.source
    + '\nRed: ' + probeDetailText()
    + '\nClic para ver el diagnostico';
  el.onclick = () => { location.hash = '#/ajustes'; };
}

/* Tarjeta de estado para la vista de inicio */
function zoneCardHTML() {
  const z = getZoneInfo();
  if (z.zone === 'cuba') {
    return `<div class="statuscard">
      <h3>${icon('pin')} Zona detectada: Cuba</h3>
      <p>La app detecto la zona horaria <code>${esc(z.tz || 'America/Havana')}</code>, asi que prueba primero la <b>conexion directa</b> con el sitio (las IPs de Cuba no sufren geo-bloqueo). Si el navegador no puede leerlo (CORS), la via garantizada es el <b>modo local</b>: <code>python server.py</code>.</p>
    </div>`;
  }
  if (z.zone === 'world') {
    return `<div class="statuscard">
      <h3>${icon('globe')} Zona detectada: fuera de Cuba</h3>
      <p>El sitio aplica geo-bloqueo a las IPs exteriores y los proxies publicos tambien lo sufren. Se intenta primero via proxies; para uso continuo conviene un <b>proxy propio</b> en Ajustes o el modo local desde la red del campus.</p>
    </div>`;
  }
  return `<div class="statuscard">
    <h3>${icon('info')} Zona sin determinar</h3>
    <p>Tu equipo no reporta una zona horaria clara. En <a href="#/ajustes">Ajustes</a> puedes decirle a la app si estas en Cuba o fuera para elegir la mejor via de conexion.</p>
  </div>`;
}

function probeText() {
  const p = probeStatus();
  if (p === 'unknown') return 'sin probar todavia';
  const nombres = { direct_ok: 'Directo OK', net_only: 'Llega pero sin lectura (CORS)', unreachable: 'Sin acceso', geoblock: 'Geo-bloqueo' };
  return (nombres[p] || p) + ' - ' + probeDetailText();
}

function rawServerUrl() {
  return REPO_URL.replace('github.com', 'raw.githubusercontent.com') + '/main/server.py';
}

/* ---------- rutas ---------- */

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [namePart, query] = h.split('?');
  const params = new URLSearchParams(query || '');
  const name = namePart.split('/')[0];
  if (!name) return { name: 'home' };
  if (name === 'c') return { name: 'browse', path: decPath(namePart.slice(2)) };
  if (name === 'buscar') return { name: 'search', q: params.get('q') || '' };
  return { name };
}

function setNavActive(name) {
  const map = { recientes: 0, favoritos: 1, indice: 2, ajustes: 3 };
  document.querySelectorAll('.topnav .navbtn').forEach((a, i) => {
    a.classList.toggle('active', map[name] === i);
  });
}

function abortCurrent() {
  if (currentCtl) { try { currentCtl.abort(); } catch { /* noop */ } currentCtl = null; }
}

async function render() {
  abortCurrent();
  closeModal();
  const r = route();
  setNavActive(r.name);
  window.scrollTo(0, 0);
  try {
    if (r.name === 'home') await renderHome();
    else if (r.name === 'browse') await renderBrowse(r.path, {});
    else if (r.name === 'recientes') await renderBrowse('Recientes/', { recientes: true });
    else if (r.name === 'search') await renderSearch(r.q);
    else if (r.name === 'indice') renderIndex();
    else if (r.name === 'favoritos') renderFavorites();
    else if (r.name === 'ajustes') renderSettings();
    else renderHome();
  } catch (e) {
    view.innerHTML = errorPanelHTML(e);
    wireErrorPanel(e);
  }
}

/* ---------- inicio ---------- */

function renderHome() {
  const s = getSettings();
  const hist = getHistory();
  const favCount = getFavorites().length;
  const stats = indexStats();

  const catHTML = CATEGORIES.map((c) => `
    <a class="catcard" href="#/c/${encPath(c.path)}">
      <span class="catico">${icon(c.icon)}</span>
      <span class="catname">${esc(c.label)}</span>
    </a>`).join('');

  view.innerHTML = `
    <div class="hero">
      <h1>Todo el contenido de <b>${esc(SITE_NAME)}</b>, a un clic</h1>
      <p>Explora por categorias, busca en todo el sitio de forma instantanea y descarga directamente. Sin API: la app lee el sitio en vivo y lo presenta bonito.</p>
    </div>
    ${localModeActive() ? `<div class="statuscard" style="margin:14px 0">
        <h3>${icon('zap')} Modo local activo</h3>
        <p>Se detecto un servidor local (server.py): el contenido se obtiene sin proxies, la forma mas rapida y fiable.</p>
      </div>` : ''}
    ${zoneCardHTML()}
    <div class="sectiontitle">${icon('folder')} Categorias</div>
    <div class="catgrid">${catHTML}</div>
    <div class="sectiontitle">${icon('zap')} Accesos rapidos</div>
    <div class="catgrid">
      <a class="catcard" href="#/recientes"><span class="catico">${icon('clock')}</span><span class="catname">Recientes</span></a>
      <a class="catcard" href="#/indice"><span class="catico">${icon('database')}</span><span class="catname">Indice global${stats ? ' (' + stats.count.toLocaleString('es') + ')' : ''}</span></a>
      <a class="catcard" href="#/favoritos"><span class="catico">${icon('star')}</span><span class="catname">Favoritos${favCount ? ' (' + favCount + ')' : ''}</span></a>
      <a class="catcard" href="#/ajustes"><span class="catico">${icon('sliders')}</span><span class="catname">Ajustes y diagnostico</span></a>
    </div>
    ${hist.length ? `<div class="sectiontitle">${icon('clock')} Busquedas recientes</div>
      <div class="historychips">${hist.map((h) => `<button class="chip" data-q="${esc(h)}">${esc(h)}</button>`).join('')}</div>` : ''}
  `;

  view.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    location.hash = '#/buscar?q=' + encPath(b.dataset.q);
  }));
}

/* ---------- explorar directorio ---------- */

async function renderBrowse(path, { recientes = false } = {}) {
  currentCtl = new AbortController();
  const enc = path.split('/').map(encodeURIComponent).join('/');
  view.innerHTML = crumbsHTML(path) + `
    <div class="toolbar">
      <span class="count" id="bcount">${icon('refresh')} Cargando...</span>
    </div>
    <div class="skelgrid">${'<div class="skeleton skelcard"></div>'.repeat(12)}</div>`;

  let entries;
  const cached = dirCache.get(path);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    entries = cached.entries;
  } else {
    try {
      const { text, via } = await fetchPage(enc, { signal: currentCtl.signal });
      entries = parseAutoindex(text, SITE);
      dirCache.set(path, { entries, ts: Date.now() });
      browseState.via = via;
    } catch (e) {
      if (e.kind === 'cancelled') return;
      view.innerHTML = crumbsHTML(path) + errorPanelHTML(e);
      wireErrorPanel(e);
      return;
    }
  }

  // ocultar archivos tecnicos si estamos en la raiz de una categoria de primer nivel
  if (!path.includes('/') || path.indexOf('/') === path.length - 1) {
    const depth = path.split('/').filter(Boolean).length;
    if (depth === 1) entries = entries.filter((e) => !HIDDEN_ROOT.has(e.name));
  }

  browseState = {
    entries,
    visible: PAGE_SIZE,
    q: '',
    type: 'all',
    sort: recientes ? 'date' : 'name',
    total: entries.length,
    recientes,
  };

  view.innerHTML = crumbsHTML(path) + `
    ${recientes ? `<div class="sectiontitle">${icon('clock')} Recientes en el sitio</div>` : ''}
    <div class="toolbar" id="btoolbar">
      <span class="count" id="bcount"></span>
      <input type="search" id="bq" placeholder="Filtrar en esta carpeta" value="">
      <select id="bsort" title="Ordenar">
        <option value="name">Nombre A-Z</option>
        <option value="date">Mas nuevos</option>
        <option value="size">Mas pesados</option>
      </select>
    </div>
    <div class="chips" id="btypes"></div>
    <div class="grid" id="bgrid"></div>
    <button class="btn morebtn hidden" id="bmore">Mostrar mas</button>
  `;

  const sel = document.getElementById('bsort');
  sel.value = browseState.sort;
  sel.addEventListener('change', () => { browseState.sort = sel.value; paintBrowse(); });

  document.getElementById('bq').addEventListener('input', (ev) => {
    browseState.q = ev.target.value.trim().toLowerCase();
    browseState.visible = PAGE_SIZE;
    paintBrowse();
  });

  paintBrowse();
}

function filteredEntries() {
  const st = browseState;
  let list = st.entries;
  if (st.q) list = list.filter((e) => e.name.toLowerCase().includes(st.q));
  if (st.type !== 'all') list = list.filter((e) => e.type === st.type);
  const dirFirst = (a, b) => (a.isDir === b.isDir ? 0 : a.isDir ? -1 : 1);
  const cmp = {
    name: (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }),
    date: (a, b) => (new Date(b.date || 0)) - (new Date(a.date || 0)),
    size: (a, b) => (sizeToBytes(b.size) || 0) - (sizeToBytes(a.size) || 0),
  }[st.sort] || ((a, b) => 0);
  return [...list].sort((a, b) => dirFirst(a, b) || cmp(a, b));
}

function sizeToBytes(s) {
  if (!s) return 0;
  const m = s.match(/([\d.]+)\s*([KMG]?)/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const unit = (m[2] || '').toUpperCase();
  return n * (unit === 'G' ? 1e9 : unit === 'M' ? 1e6 : unit === 'K' ? 1e3 : 1);
}

function paintBrowse() {
  const st = browseState;
  const list = filteredEntries();
  const shown = list.slice(0, st.visible);

  document.getElementById('bcount').textContent =
    list.length.toLocaleString('es') + (list.length !== st.total ? ' de ' + st.total.toLocaleString('es') : '') + ' elementos' +
    (st.via && !st.recientes ? '  -  via ' + st.via : '');

  // chips de tipo
  const counts = {};
  st.entries.forEach((e) => { if (e.type !== 'dir') counts[e.type] = (counts[e.type] || 0) + 1; });
  const chips = ['all', ...FILTER_TYPES.filter((t) => counts[t])]
    .map((t) => `<button class="chip ${st.type === t ? 'on' : ''}" data-t="${t}">${t === 'all' ? 'Todos' : TYPE_LABELS[t]} ${t === 'all' ? st.entries.filter((e) => !e.isDir).length : counts[t]}</button>`)
    .join('');
  document.getElementById('btypes').innerHTML = chips;
  document.querySelectorAll('#btypes .chip').forEach((c) => c.addEventListener('click', () => {
    browseState.type = c.dataset.t;
    browseState.visible = PAGE_SIZE;
    paintBrowse();
  }));

  document.getElementById('bgrid').innerHTML = shown.map(cardHTML).join('');
  document.querySelectorAll('#bgrid .card').forEach((el) => {
    el.addEventListener('click', (ev) => {
      const e = st.entries.find((x) => x.url === el.dataset.url);
      if (!e) return;
      if (ev.target.closest('.favstar')) {
        toggleFavorite(e);
        paintBrowse();
        return;
      }
      if (e.isDir) location.hash = '#/c/' + encPath(e.path.endsWith('/') ? e.path : e.path + '/');
      else openDetail(e);
    });
  });

  const more = document.getElementById('bmore');
  if (list.length > st.visible) {
    more.classList.remove('hidden');
    more.textContent = 'Mostrar mas (' + (list.length - st.visible).toLocaleString('es') + ' restantes)';
    more.onclick = () => { st.visible += PAGE_SIZE; paintBrowse(); };
  } else more.classList.add('hidden');
}

function cardHTML(e) {
  const fav = isFavorite(e.url);
  const meta = guessMeta(e.name);
  const bits = [];
  if (e.type !== 'dir') bits.push(`<span class="badge ${e.type}">${TYPE_LABELS[e.type]}</span>`);
  if (meta.year) bits.push(`<span class="mchip">${esc(meta.year)}</span>`);
  if (meta.quality) bits.push(`<span class="mchip">${esc(meta.quality)}</span>`);
  if (e.size && !e.isDir) bits.push(`<span class="mchip">${esc(e.size)}</span>`);
  if (e.date) bits.push(`<span class="mchip">${icon('clock')} ${esc(fmtDate(e.date).slice(0, 16))}</span>`);
  return `
    <div class="card" data-url="${esc(e.url)}">
      ${fav ? `<button class="favstar" title="Quitar de favoritos">${icon('starFill')}</button>` : ''}
      <span class="cardico">${icon(iconOfType(e.type))}</span>
      <span class="cardname">${esc(e.name)}</span>
      <span class="cardmeta">${bits.join('')}</span>
    </div>`;
}

/* ---------- migas de pan ---------- */

function crumbsHTML(path) {
  const parts = path.split('/').filter(Boolean);
  const out = [`<a href="#/">${icon('home')} Inicio</a>`];
  let acc = '';
  parts.forEach((p, i) => {
    acc += encodeURIComponent(p) + '/';
    const isLast = i === parts.length - 1;
    out.push(icon('chev'));
    out.push(isLast
      ? `<span class="here">${esc(p)}</span>`
      : `<a href="#/c/${encodeURIComponent(acc)}">${esc(p)}</a>`);
  });
  return `<nav class="crumbs">${out.join('')}</nav>`;
}

/* ---------- busqueda ---------- */

async function renderSearch(q) {
  if (searchInput.value !== q) searchInput.value = q;
  pushHistory(q);
  const hist = getHistory();

  if (!q) {
    view.innerHTML = `
      <div class="centerbox">
        ${icon('search')}
        <h2>Buscador global</h2>
        <p>Escribe arriba (o pulsa la tecla <b>/</b>) para buscar en todo el sitio a la vez.</p>
      </div>
      ${hist.length ? `<div class="historychips">${hist.map((h) => `<button class="chip" data-q="${esc(h)}">${esc(h)}</button>`).join('')}</div>` : ''}`;
    wireChips();
    return;
  }

  await ensureIndex();
  if (!indexLoaded()) return; // ensureIndex ya dibujo el estado o el error
  paintSearchResults(q, searchIndex(q, { limit: 400 }));
}

function wireChips() {
  view.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    location.hash = '#/buscar?q=' + encPath(b.dataset.q);
  }));
}

function paintSearchResults(q, rows) {
  const shown = rows.slice(0, 150);
  const listHTML = shown.length ? `<div class="rowlist">${shown.map(rowHTML).join('')}</div>` : `
    <div class="centerbox">${icon('search')}
      <h2>Sin resultados</h2>
      <p>No hay nada que coincida con <b>${esc(q)}</b> en el indice. Prueba con otras palabras o revisa el estado del indice.</p>
      <a class="btn" href="#/indice">${icon('database')} Ver indice</a>
    </div>`;

  view.innerHTML = `
    <div class="sectiontitle">${icon('search')} Resultados para "${esc(q)}"</div>
    ${rows.length ? `<div class="toolbar"><span class="count">${rows.length.toLocaleString('es')} coincidencias (mostrando ${shown.length})</span></div>` : ''}
    ${listHTML}
    ${rows.length > 150 ? '<button class="btn morebtn" id="smore">Mostrar mas resultados</button>' : ''}
  `;

  wireResultRows(shown);
  const more = document.getElementById('smore');
  if (more) more.onclick = () => {
    const next = rows.slice(0, shown.length + 150);
    document.querySelector('.rowlist').innerHTML = next.map(rowHTML).join('');
    wireResultRows(next);
    if (rows.length <= next.length) more.remove();
  };
}

function rowHTML(p) {
  const name = p.split('/').pop();
  const dir = !/\.[a-z0-9]{1,5}$/i.test(name);
  const type = dir ? 'dir' : typeOf(name, false);
  const cat = p.split('/')[0] || '';
  return `
    <div class="rowitem" data-p="${esc(p)}">
      <span class="rowico">${icon(iconOfType(type))}</span>
      <div>
        <div class="rowname">${esc(name)}</div>
        <div class="rowpath">${esc(p)}</div>
      </div>
      <div class="rowmeta"><span class="badge ${dir ? 'dir' : 'file'}">${dir ? 'Carpeta' : TYPE_LABELS[type]}</span></div>
    </div>`;
}

function wireResultRows(rows) {
  view.querySelectorAll('.rowitem').forEach((el) => {
    el.addEventListener('click', () => {
      const p = el.dataset.p;
      if (!p) return;
      const name = p.split('/').pop();
      if (!/\.[a-z0-9]{1,5}$/i.test(name)) {
        const target = p.endsWith('/') ? p : p + '/';
        location.hash = '#/c/' + encPath(target);
      } else {
        openDetail(pathToEntry(p));
      }
    });
  });
}

function pathToEntry(p) {
  const name = p.split('/').pop();
  const url = SITE + p.split('/').map(encodeURIComponent).join('/');
  return { name, url, path: p, isDir: false, type: typeOf(name, false), ext: '', size: '', date: '' };
}

/* carga el indice global si hace falta; dibuja estados y devuelve true/false */
async function ensureIndex() {
  if (indexLoaded()) return true;
  await loadIndexFromDb();
  if (indexLoaded()) return true;
  renderIndex();
  return runIndexLoad();
}

/* ---------- indice global ---------- */

function renderIndex() {
  const stats = indexStats();
  if (stats) {
    const fecha = stats.ts ? new Date(stats.ts).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    view.innerHTML = `
      <div class="sectiontitle">${icon('database')} Indice global del sitio</div>
      <div class="statuscard">
        <h3>Indice cargado</h3>
        <p>Tienes el listado completo del sitio indexado en este navegador: la busqueda es instantanea y no necesita volver a descargar nada.</p>
        <div class="meta">
          <span class="mchip">${stats.count.toLocaleString('es')} elementos</span>
          <span class="mchip">${icon('clock')} ${esc(fecha)}</span>
        </div>
        <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">
          <a class="btn primary" href="#/buscar">${icon('search')} Buscar en el indice</a>
          <button class="btn" id="ixRefresh">${icon('refresh')} Actualizar</button>
          <button class="btn danger" id="ixDelete">${icon('trash')} Eliminar indice</button>
        </div>
      </div>
      <p style="color:var(--text-dim);font-size:13px;max-width:720px;margin-top:14px">
        El indice se genera a partir del archivo <code>listado.html</code> del sitio (~4.4 MB, una sola vez).
        Si el sitio publica contenido nuevo, pulsa <b>Actualizar</b> para refrescarlo.
      </p>`;
    document.getElementById('ixRefresh').onclick = () => runIndexLoad();
    document.getElementById('ixDelete').onclick = async () => {
      await clearIndex();
      toast('Indice eliminado', 'ok');
      renderIndex();
    };
    return;
  }

  view.innerHTML = `
    <div class="sectiontitle">${icon('database')} Indice global del sitio</div>
    <div class="statuscard">
      <h3>${icon('info')} Todavia no hay indice</h3>
      <p>Con el indice cargado puedes <b>buscar en todo el sitio de una vez</b> (peliculas, series, musica, libros...), algo que el sitio original no ofrece. Se descarga un archivo de ~4.4 MB una sola vez y queda guardado en tu navegador.</p>
      <div class="progresswrap hidden" id="ixProgress">
        <div class="progresslabel"><span id="ixLabel">Preparando...</span><span id="ixPct"></span></div>
        <div class="progressbar"><div id="ixBar"></div></div>
      </div>
      <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">
        <button class="btn primary" id="ixLoad">${icon('download')} Cargar indice ahora</button>
      </div>
      <p style="margin-top:12px">Si prefieres no descargarlo, puedes explorar por <a href="#/recientes">Recientes</a> o por <a href="#/">categorias</a>.</p>
    </div>`;
  document.getElementById('ixLoad').onclick = () => runIndexLoad();
}

async function runIndexLoad(after) {
  const bar = document.getElementById('ixBar');
  const pct = document.getElementById('ixPct');
  const label = document.getElementById('ixLabel');
  const wrap = document.getElementById('ixProgress');
  if (wrap) wrap.classList.remove('hidden');

  try {
    label.textContent = 'Descargando listado...';
    const { text, via } = await fetchWithProgress('listado.html', (p) => {
      if (p.total) {
        bar.style.width = p.pct.toFixed(1) + '%';
        pct.textContent = (p.loaded / 1048576).toFixed(1) + ' / ' + (p.total / 1048576).toFixed(1) + ' MB';
      } else {
        pct.textContent = (p.loaded / 1048576).toFixed(1) + ' MB';
      }
    });
    label.textContent = 'Procesando arbol...';
    bar.style.width = '85%';
    pct.textContent = '';
    await new Promise((r) => setTimeout(r, 30));

    const rows = parseListado(text);
    if (!rows.length) throw Object.assign(new Error('El listado llego vacio o con formato inesperado'), { kind: ERR.BADRESPONSE });

    label.textContent = 'Guardando en el navegador...';
    bar.style.width = '95%';
    await saveIndex(rows, Date.now());
    bar.style.width = '100%';
    label.textContent = 'Listo';
    toast('Indice cargado: ' + rows.length.toLocaleString('es') + ' elementos (via ' + via + ')', 'ok');
    if (after) after();
    else renderIndex();
    return true;
  } catch (e) {
    if (e.kind === 'cancelled') return false;
    view.innerHTML = `<div class="sectiontitle">${icon('database')} Indice global</div>` + errorPanelHTML(e);
    wireErrorPanel(e);
    return false;
  }
}

/* ---------- favoritos ---------- */

function renderFavorites() {
  const favs = getFavorites();
  if (!favs.length) {
    view.innerHTML = `
      <div class="centerbox">
        ${icon('star')}
        <h2>Sin favoritos todavia</h2>
        <p>Marca cualquier archivo con la estrella y aparecera aqui para tenerlo a mano.</p>
        <a class="btn primary" href="#/">${icon('home')} Explorar</a>
      </div>`;
    return;
  }
  view.innerHTML = `
    <div class="sectiontitle">${icon('star')} Favoritos (${favs.length})</div>
    <div class="rowlist">${favs.map((f) => `
      <div class="rowitem" data-url="${esc(f.url)}">
        <span class="rowico">${icon(iconOfType(f.type))}</span>
        <div>
          <div class="rowname">${esc(f.name)}</div>
          <div class="rowpath">${esc(f.path || '')}</div>
        </div>
        <div class="rowmeta">
          ${f.size ? `<span class="mchip">${esc(f.size)}</span>` : ''}
          <button class="rowstar" title="Quitar de favoritos">${icon('trash')}</button>
        </div>
      </div>`).join('')}</div>`;
  view.querySelectorAll('.rowitem').forEach((el) => {
    const url = el.dataset.url;
    const fav = favs.find((f) => f.url === url);
    el.querySelector('.rowstar').addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleFavorite(fav);
      toast('Quitado de favoritos', 'ok');
      renderFavorites();
    });
    el.addEventListener('click', () => openDetail(fav));
  });
}

/* ---------- ajustes ---------- */

function renderSettings() {
  const s = getSettings();
  const z = getZoneInfo();
  const proxyOpts = [
    ['auto', 'Automatico (local, directo y luego proxies)'],
    ['direct', 'Solo directo (sin proxy)'],
    ...['allorigins', 'corsproxy', 'codetabs', 'workers'].map((id) => [id, 'Forzar proxy: ' + id]),
  ].map(([v, l]) => `<option value="${v}" ${s.proxyMode === v ? 'selected' : ''}>${l}</option>`).join('');

  view.innerHTML = `
    <div class="settings">
      <div class="sectiontitle">${icon('sliders')} Ajustes</div>

      <section>
        <h3>Apariencia</h3>
        <p class="sub">Tema visual de la aplicacion.</p>
        <label for="sTheme">Tema</label>
        <select id="sTheme">
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Oscuro</option>
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Claro</option>
        </select>
      </section>

      <section>
        <h3>Zona y red</h3>
        <p class="sub">La app mira la zona horaria del equipo (Cuba = America/Havana) y prueba la red para ordenar las vias de conexion y explicarte los fallos.</p>
        <div class="zonestatus">
          <div><span class="zk">Zona horaria</span><span class="zv">${esc(z.tz || 'desconocida')} (${utcLabel(z.offsetMin)})</span></div>
          <div><span class="zk">Veredicto</span><span class="zv">${esc(zoneLabel(z.zone))} - ${esc(z.source)}</span></div>
          <div><span class="zk">Prueba de red</span><span class="zv" id="zoneProbeVal">${esc(probeText())}</span></div>
        </div>
        <label for="sZoneOv">¿Donde estas? (anula la deteccion automatica)</label>
        <select id="sZoneOv">
          <option value="auto" ${z.override === 'auto' ? 'selected' : ''}>Automatico (usar la zona horaria)</option>
          <option value="cuba" ${z.override === 'cuba' ? 'selected' : ''}>Estoy en Cuba</option>
          <option value="world" ${z.override === 'world' ? 'selected' : ''}>Estoy fuera de Cuba</option>
        </select>
        <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
          <button class="btn" id="sZoneProbe">${icon('zap')} Probar red de nuevo</button>
        </div>
      </section>

      <section>
        <h3>Conexion</h3>
        <p class="sub">El sitio esta protegido con geo-bloqueo y no envia cabeceras CORS, asi que la app prueba varias vias: servidor local, directo y proxies publicos. Usa el diagnostico para ver cual funciona en tu red.</p>
        <label for="sProxy">Estrategia de conexion</label>
        <select id="sProxy">${proxyOpts}</select>
        <label for="sCustom">Proxy personalizado (opcional)</label>
        <input type="text" id="sCustom" placeholder="https://mi-proxy.tld/?url={url}" value="${esc(s.customProxy)}">
        <label for="sBase">URL base alternativa (opcional, mirror o IP del campus)</label>
        <input type="text" id="sBase" placeholder="${esc(SITE)}" value="${esc(s.baseUrl)}">
        <div class="row">
          <button class="btn" id="sDiag">${icon('zap')} Ejecutar diagnostico</button>
          <span id="diagStatus" style="color:var(--text-dim);font-size:13px"></span>
        </div>
        <div id="diagOut"></div>
      </section>

      <section>
        <h3>Datos guardados</h3>
        <p class="sub">Favoritos, historial e indice viven solo en este navegador.</p>
        <div class="row">
          <button class="btn" id="sClearHist">${icon('trash')} Limpiar historial</button>
          <button class="btn danger" id="sClearFav">${icon('trash')} Borrar favoritos</button>
          <button class="btn danger" id="sClearIdx">${icon('trash')} Eliminar indice</button>
        </div>
      </section>

      <section>
        <h3>Acerca de</h3>
        <p class="sub">Visuales Web App - explorador no oficial de ${esc(SITE_NAME)}.</p>
        <p class="sub">Proyecto 100% estatico y sin API: lee el indice de directorios del sitio en vivo. Usa el contenido de forma personal y respeta los derechos de los autores. <a href="${esc(REPO_URL)}" target="_blank" rel="noopener">Codigo en GitHub</a></p>
        <p class="sub">${localModeActive() ? 'Modo local detectado: activo. ' : 'Modo local: no detectado (ejecuta <code>python server.py</code> en la carpeta del proyecto para la mejor experiencia en Cuba). '}</p>
      </section>
    </div>`;

  document.getElementById('sTheme').addEventListener('change', (e) => {
    setSetting('theme', e.target.value);
    applyTheme();
  });
  document.getElementById('sProxy').addEventListener('change', (e) => setSetting('proxyMode', e.target.value));
  document.getElementById('sZoneOv').addEventListener('change', (e) => {
    setSetting('zoneOverride', e.target.value);
    resetZoneCache();
    paintZoneChip();
    toast(e.target.value === 'auto' ? 'Deteccion automatica restaurada' : 'Zona fijada manualmente: ' + zoneLabel(e.target.value === 'cuba' ? 'cuba' : 'world'), 'ok');
    renderSettings();
  });
  document.getElementById('sZoneProbe').onclick = async () => {
    const el = document.getElementById('zoneProbeVal');
    el.textContent = 'probando red... (puede tardar unos segundos)';
    try {
      const res = await probeNetwork({ fresh: true });
      el.textContent = res.status + ' (' + res.ms + ' ms) - ' + res.detail;
      paintZoneChip();
      toast('Prueba de red completada: ' + res.status, res.status === 'direct_ok' ? 'ok' : 'info');
    } catch (err) {
      el.textContent = 'la prueba fallo: ' + err.message;
    }
  };
  document.getElementById('sCustom').addEventListener('change', (e) => setSetting('customProxy', e.target.value.trim()));
  document.getElementById('sBase').addEventListener('change', (e) => setSetting('baseUrl', e.target.value.trim()));

  document.getElementById('sClearHist').onclick = () => { clearHistory(); toast('Historial limpiado', 'ok'); };
  document.getElementById('sClearFav').onclick = () => { setSetting('favorites', []); toast('Favoritos borrados', 'ok'); renderSettings(); };
  document.getElementById('sClearIdx').onclick = async () => { await clearIndex(); toast('Indice eliminado', 'ok'); };

  document.getElementById('sDiag').onclick = async () => {
    const out = document.getElementById('diagOut');
    const st = document.getElementById('diagStatus');
    st.textContent = 'Probando vias de conexion...';
    out.innerHTML = '<div class="spinner" style="margin:16px auto"></div>';
    try {
      const { testStrategies } = await import('./fetcher.js');
      const results = await testStrategies('Recientes/', 3);
      st.textContent = 'Resultado:';
      out.innerHTML = `
        <table class="diagtable">
          <tr><th>Via</th><th>Estado</th><th>Detalle</th></tr>
          ${results.map((r) => `
            <tr>
              <td>${esc(r.label)}</td>
              <td class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'OK (' + r.ms + ' ms)' : 'Fallo'}</td>
              <td>${esc(r.msg || '')}</td>
            </tr>`).join('')}
        </table>`;
    } catch (e) {
      out.innerHTML = '';
      st.textContent = 'Error en el diagnostico: ' + e.message;
    }
  };
}

/* ---------- modal de detalle ---------- */

function openDetail(e) {
  const meta = guessMeta(e.name);
  const fav = isFavorite(e.url);
  const chips = [
    `<span class="badge ${e.type}">${TYPE_LABELS[e.type] || 'Archivo'}</span>`,
    e.size && !e.isDir ? `<span class="mchip">${esc(e.size)}</span>` : '',
    e.date ? `<span class="mchip">${icon('clock')} ${esc(fmtDate(e.date))}</span>` : '',
    meta.year ? `<span class="mchip">Ano ${esc(meta.year)}</span>` : '',
    meta.quality ? `<span class="mchip">${esc(meta.quality)}</span>` : '',
    meta.episode ? `<span class="mchip">${esc(meta.episode)}</span>` : '',
  ].filter(Boolean).join('');

  const hint = e.type === 'video'
    ? 'Si el navegador reproduce el video en vez de descargarlo, usa el menu del reproductor (Guardar video como) o copia el enlace y pegalo en tu gestor de descargas. '
    : e.type === 'sub'
      ? 'Renombra el archivo .srt con el mismo nombre del video para que tu reproductor lo cargue automaticamente. '
      : e.type === 'audio' || e.type === 'book'
        ? 'Consejo: copia el enlace y pegalo en tu gestor de descargas para mayor velocidad. '
        : '';

  modal.innerHTML = `
    <div class="backdrop" id="mback"></div>
    <div class="panel">
      <button class="closebtn" id="mclose">${icon('x')}</button>
      <h3>${esc(meta.title || e.name)}</h3>
      <div class="filepath">${esc(e.path || e.name)}</div>
      <div class="modalmeta">${chips}</div>
      <div class="actions">
        <a class="btn primary" href="${esc(e.url)}" target="_blank" rel="noopener" download>${icon('download')} Descargar</a>
        <a class="btn" href="${esc(e.url)}" target="_blank" rel="noopener">${icon('external')} Abrir</a>
        <button class="btn" id="mcopy">${icon('link')} Copiar enlace</button>
        <button class="btn" id="mfav">${icon(fav ? 'starFill' : 'star')} ${fav ? 'Quitar favorito' : 'Favorito'}</button>
      </div>
      <div class="hint">${hint}Enlace directo: <span id="mlink" style="user-select:all">${esc(e.url)}</span></div>
    </div>`;

  modal.classList.remove('hidden');
  document.getElementById('mclose').onclick = closeModal;
  document.getElementById('mback').onclick = closeModal;
  document.getElementById('mcopy').onclick = async () => {
    await copyText(e.url);
    toast('Enlace copiado al portapapeles', 'ok');
  };
  document.getElementById('mfav').onclick = () => {
    const added = toggleFavorite(e);
    document.getElementById('mfav').innerHTML = icon(added ? 'starFill' : 'star') + (added ? ' Quitar favorito' : ' Favorito');
    toast(added ? 'Anadido a favoritos' : 'Quitado de favoritos', 'ok');
  };
}

function closeModal() {
  if (!modal.classList.contains('hidden')) {
    modal.classList.add('hidden');
    modal.innerHTML = '';
  }
}

modal.addEventListener('click', (e) => { if (e.target.id === 'mback') closeModal(); });

/* ---------- errores ---------- */

function errorPanelHTML(e) {
  const geo = e.kind === ERR.GEOBLOCK;
  const all = e.kind === ERR.ALLFAILED;
  const z = getZoneInfo();
  const title = geo
    ? 'El sitio bloqueo la peticion (geo-bloqueo)'
    : all
      ? 'No se pudo conectar con el sitio'
      : 'No se pudo cargar la pagina';
  const resumen = z.zone === 'cuba'
    ? `Estas en Cuba (zona horaria <code>${esc(z.tz || '?')}</code>): las IPs cubanas no sufren geo-bloqueo, asi que el problema es de red o de lectura del navegador.`
    : z.zone === 'world'
      ? 'Fuera de Cuba el sitio rechaza las peticiones directas: sin una via que sortee el geo-bloqueo, no hay contenido.'
      : 'No se detecto una zona horaria clara en tu equipo; en Ajustes puedes indicar si estas en Cuba o fuera.';
  const tips = [
    resumen,
    localModeActive()
      ? 'El modo local esta activo; si aun asi falla, el sitio mismo debe estar caido o congestionado. Reintenta en unos minutos.'
      : 'Ejecuta <code>python server.py</code> en la carpeta del proyecto y abre <code>http://localhost:8080</code>: es la via mas fiable desde Cuba (sin proxies, sin CORS). <a href="' + rawServerUrl() + '" target="_blank" rel="noopener">Descargar server.py</a>',
    'Revisa tu conexion; el sitio solo responde con estabilidad desde Cuba.',
    'En Ajustes puedes probar el diagnostico y configurar un proxy personalizado.',
    geo ? 'El geo-bloqueo redirige a oops.uclv.edu.cu cuando la peticion viene de fuera de Cuba.' : '',
  ].filter(Boolean).map((t) => `<li>${t}</li>`).join('');

  return `
    <div class="errorpanel">
      <h3>${icon('alert')} ${title}</h3>
      <p>${esc(e.message || 'Error desconocido')}</p>
      ${e.attempts && e.attempts.length ? `<div class="attempts">${esc(e.attempts.join('\n'))}</div>` : ''}
      <div class="errzone" id="errZone">${esc('Zona: ' + zoneLabel(z.zone) + ' | Red: ' + probeDetailText())}</div>
      <ul>${tips}</ul>
      <div class="actions">
        <button class="btn primary" id="eretry">${icon('refresh')} Reintentar</button>
        <a class="btn" href="#/ajustes">${icon('sliders')} Ir a Ajustes</a>
      </div>
    </div>`;
}

/* Diagnostico concreto segun zona + prueba de red, mostrado en el panel de error */
function errZoneHTML(res) {
  const z = getZoneInfo();
  const mapa = {
    cuba: {
      direct_ok: 'La prueba de red funciono ahora: la via directa esta bien, reintenta (debio ser un fallo puntual).',
      net_only: '<b>La red SI llega al sitio</b>, pero el navegador bloquea la lectura directa (el sitio no envia cabeceras CORS). Para eso existe el modo local: <code>python server.py</code> y abrir <code>http://localhost:8080</code>.',
      unreachable: '<b>La red no llega al sitio</b>: el servidor esta caido, la red nacional esta congestionada o tu conexion cayo. No es un problema de la app; reintenta mas tarde.',
      geoblock: 'El sitio respondio con geo-bloqueo a pesar de tu zona: si usas VPN o una red corporativa, desactivala e intentalo de nuevo.',
      unknown: 'No se pudo completar la prueba de red.',
    },
    world: {
      direct_ok: 'La lectura directa funciono ahora; reintenta.',
      net_only: 'La red alcanza el sitio, pero estando fuera de Cuba el geo-bloqueo impide leer el contenido y los proxies publicos tambien lo sufren. Un <b>proxy propio</b> (Ajustes) es la alternativa.',
      unreachable: 'La red no llega al sitio (el servidor solo atiende con estabilidad desde Cuba).',
      geoblock: 'Geo-bloqueo confirmado: el sitio rechaza las IPs exteriores.',
      unknown: 'No se pudo completar la prueba de red.',
    },
  };
  const fila = mapa[z.zone] || mapa.world;
  return `<b>${icon('pin')} ${esc(zoneLabel(z.zone))}</b> (${esc(z.tz || 'sin zona horaria')}): ${fila[res.status] || fila.unknown}`;
}

function wireErrorPanel() {
  const b = document.getElementById('eretry');
  if (b) b.onclick = () => render();
  // completa el diagnostico de zona cuando la prueba termine en segundo plano
  probeNetwork().then((res) => {
    paintZoneChip();
    const el = document.getElementById('errZone');
    if (el) el.innerHTML = errZoneHTML(res);
  }).catch(() => {});
}

/* ---------- atajos globales ---------- */

function onGlobalKey(ev) {
  if (ev.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    ev.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
  if (ev.key === 'Escape') closeModal();
}

function onSearchKey(ev) {
  if (ev.key === 'Enter') {
    const q = searchInput.value.trim();
    if (q) location.hash = '#/buscar?q=' + encPath(q);
    else location.hash = '#/buscar';
  }
}

/* Visuales Web App v2 — buscador con indice estatico y descargas por enlace directo.
   Sin proxies, sin backend: buscar y navegar no toca la red; descargar abre
   el enlace original de visuales.uclv.cu en una pestana nueva. */

import {
  SITE, SITE_NAME, REPO_URL, directUrl, iconOfType, TYPE_LABELS,
  FILTERS, categoryLook, zoneInfo, PAGE_SIZE,
} from './config.js';
import { icon, hydrateStaticIcons } from './icons.js';
import {
  applyTheme, getSettings, setSetting,
  getFavorites, isFavorite, toggleFavorite,
  getHistory, pushHistory, clearHistory,
  getRecents, pushRecent, clearRecents,
} from './store.js';
import * as data from './data.js';
import { parseAnyListado } from './parser.js';

/* ---------- refs y estado ---------- */

const view = document.getElementById('view');
const searchInput = document.getElementById('globalSearch');
const zoneChip = document.getElementById('zoneChip');

let currentQ = '';
let searchType = 'all';
let searchShown = PAGE_SIZE;
let browseShown = PAGE_SIZE;
let browseCtx = { path: '', sort: 'name' };

/* ---------- utilidades ---------- */

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function toast(msg, kind = 'info') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span data-icon="${kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info'}"></span><span>${esc(msg)}</span>`;
  hydrateStaticIcons(el);
  box.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function fmtDate(iso) {
  if (!iso) return '';
  return iso;
}

function encPath(p) { return encodeURIComponent(p); }

/* Resalta las palabras de la busqueda dentro de un nombre */
function highlight(name, words) {
  if (!words || !words.length) return esc(name);
  const low = data.fold(name);
  const ranges = [];
  for (const w of words) {
    let i = low.indexOf(w);
    while (i !== -1) {
      ranges.push([i, i + w.length]);
      i = low.indexOf(w, i + w.length);
    }
  }
  if (!ranges.length) return esc(name);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [ranges[0]];
  for (const [s, e] of ranges.slice(1)) {
    const last = merged[merged.length - 1];
    if (s <= last[1]) last[1] = Math.max(last[1], e); else merged.push([s, e]);
  }
  let out = '', pos = 0;
  for (const [s, e] of merged) {
    out += esc(name.slice(pos, s)) + '<mark>' + esc(name.slice(s, e)) + '</mark>';
    pos = e;
  }
  return out + esc(name.slice(pos));
}

function parentOf(path) {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

function typeChip(t) {
  const label = TYPE_LABELS[t] || 'Archivo';
  return `<span class="mchip">${esc(label)}</span>`;
}

/* ---------- arranque ---------- */

hydrateStaticIcons();
applyTheme();
updateZoneChip();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function updateZoneChip() {
  const s = getSettings();
  const z = zoneInfo();
  const mode = s.zoneOverride === 'cuba' || s.zoneOverride === 'world'
    ? { isCuba: s.zoneOverride === 'cuba', label: s.zoneOverride === 'cuba' ? 'Cuba' : 'Fuera de Cuba', manual: true }
    : { isCuba: z.isCuba, label: z.label, manual: false };
  zoneChip.classList.remove('hidden', 'zone-cuba', 'zone-world');
  zoneChip.classList.add(mode.isCuba ? 'zone-cuba' : 'zone-world');
  zoneChip.title = mode.manual
    ? `Zona fijada a mano (${mode.label})`
    : (mode.isCuba
      ? `Zona horaria ${z.tz}: estas en Cuba. Las descargas directas deben ir rapidas.`
      : `Zona horaria ${z.tz || 'desconocida'}: desde fuera de Cuba el sitio puede bloquear la descarga por region.`);
  zoneChip.innerHTML = `<span class="zdot${mode.isCuba ? '' : ' warn'}"></span><span class="zonetxt">${esc(mode.label)}</span>`;
}
zoneChip.addEventListener('click', () => { location.hash = '#/ajustes'; });

renderLoading('Preparando la app...');
data.loadData({
  onStatus: (st) => {
    const el = document.getElementById('loadStatus');
    if (el && !st.custom && st.total > 1) el.textContent = `Cargando indice... parte ${st.done}/${st.total}`;
    else if (el && st.custom) el.textContent = 'Cargando tu indice personalizado...';
  },
}).then(() => route()).catch((err) => renderLoadError(err));

window.addEventListener('hashchange', () => { if (data.state().ready) route(); });

/* ---------- router ---------- */

function route() {
  const h = location.hash || '#/';
  view.scrollTop = 0;
  window.scrollTo(0, 0);
  markNav(h);
  if (h === '#' || h === '#/' || h === '') return viewHome();
  if (h.startsWith('#/c/')) return viewBrowse(decodeURIComponent(h.slice(4)));
  if (h.startsWith('#/q/')) return viewSearch(decodeURIComponent(h.slice(4)));
  if (h === '#/favoritos') return viewFavorites();
  if (h === '#/recientes') return viewRecents();
  if (h === '#/ajustes') return viewSettings();
  return viewHome();
}

function markNav(h) {
  document.querySelectorAll('.topnav .navbtn').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('href') === h);
  });
}

/* ---------- estados ---------- */

function renderLoading(text) {
  view.innerHTML = `
    <div class="centerbox">
      <div class="spinner"></div>
      <h2>Un momento</h2>
      <p id="loadStatus">${esc(text)}</p>
    </div>`;
}

function renderLoadError(err) {
  view.innerHTML = `
    <div class="errorpanel">
      <h3><span data-icon="alert"></span> No se pudo cargar el indice</h3>
      <p>La app descarga su indice de busqueda desde GitHub Pages. Revisa tu conexion e inténtalo otra vez.</p>
      <p class="attempts">${esc(String(err && err.message || err))}</p>
      <div class="actions">
        <button class="btn primary" id="retryLoad"><span data-icon="refresh"></span> Reintentar</button>
      </div>
    </div>`;
  hydrateStaticIcons(view);
  document.getElementById('retryLoad').onclick = () => {
    renderLoading('Preparando la app...');
    data.loadData({ onStatus: (st) => {
      const el = document.getElementById('loadStatus');
      if (el && st.total > 1) el.textContent = `Cargando indice... parte ${st.done}/${st.total}`;
    } }).then(() => route()).catch((e2) => renderLoadError(e2));
  };
}

/* ---------- filas y tarjetas ---------- */

function fileRow(e, { words = null, star = true } = {}) {
  const fav = isFavorite(e.path);
  return `
    <div class="rowitem" data-open="${esc(e.path)}" data-t="${esc(e.t)}" role="button" tabindex="0">
      <span class="rowico" data-icon="${iconOfType(e.type)}"></span>
      <span class="rowgrow">
        <span class="rowname">${highlight(e.name, words)}</span>
        <span class="rowpath">${esc(parentOf(e.path))}</span>
      </span>
      <span class="rowmeta">
        ${typeChip(e.type)}
        ${star ? `<button class="rowstar" data-act="fav" title="${fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}"><span data-icon="${fav ? 'starFill' : 'star'}"></span></button>` : ''}
        <button class="rowstar" data-act="copy" title="Copiar enlace directo"><span data-icon="link"></span></button>
        <a class="btn primary sm rowdl" data-act="dl" href="${esc(directUrl(e.path))}" target="_blank" rel="noopener" title="Abrir el enlace directo del sitio original"><span data-icon="download"></span> Descargar</a>
      </span>
    </div>`;
}

function dirCard(e) {
  return `
    <a class="catcard" href="#/c/${encPath(e.path)}">
      <span class="catico" data-icon="${iconOfType('dir')}"></span>
      <span class="catgrow">
        <span class="catname">${esc(e.name)}</span>
      </span>
    </a>`;
}

function dirRow(e, words) {
  return `
    <div class="rowitem" data-goto="${esc(e.path)}" role="button" tabindex="0">
      <span class="rowico" data-icon="folder"></span>
      <span class="rowgrow">
        <span class="rowname">${highlight(e.name, words)}</span>
        <span class="rowpath">${esc(parentOf(e.path))}</span>
      </span>
      <span class="rowmeta">
        <span class="mchip">Carpeta</span>
        <button class="rowstar" data-act="copy" title="Copiar enlace directo"><span data-icon="link"></span></button>
        <a class="btn sm" data-act="ext" href="${esc(directUrl(e.path))}" target="_blank" rel="noopener" title="Abrir esta carpeta en el sitio original"><span data-icon="external"></span></a>
      </span>
    </div>`;
}

function wireRows(root) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    if (!el.firstElementChild) el.innerHTML = icon(el.getAttribute('data-icon'));
  });
}

/* delegacion global de clicks en filas */
view.addEventListener('click', (ev) => {
  const act = ev.target.closest('[data-act]');
  if (act) {
    const kind = act.dataset.act;
    const row = act.closest('[data-open],[data-goto]');
    const path = row ? (row.dataset.open || row.dataset.goto) : '';
    if (kind === 'dl' || kind === 'ext') {
      // dejar que el <a> abra el enlace directo en pestana nueva (sin preventDefault)
      if (kind === 'dl' && path) pushRecent({ path, t: row.dataset.t || 'o' });
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (kind === 'fav') {
      if (!path) return;
      const t = row.dataset.t || 'o';
      const name = path.slice(path.lastIndexOf('/') + 1);
      const on = toggleFavorite({ path, name, t });
      toast(on ? 'Agregado a favoritos' : 'Quitado de favoritos', 'ok');
      route();
      return;
    }
    if (kind === 'copy') {
      copyLink(path);
      return;
    }
    return;
  }
  const openRow = ev.target.closest('[data-open]');
  if (openRow) {
    pushRecent({ path: openRow.dataset.open, t: openRow.dataset.t || 'o' });
    window.open(directUrl(openRow.dataset.open), '_blank', 'noopener');
    return;
  }
  const gotoRow = ev.target.closest('[data-goto]');
  if (gotoRow) location.hash = '#/c/' + encPath(gotoRow.dataset.goto);
});

view.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  const t = ev.target.closest('[data-open],[data-goto]');
  if (!t) return;
  if (t.dataset.open) {
    pushRecent({ path: t.dataset.open, t: t.dataset.t || 'o' });
    window.open(directUrl(t.dataset.open), '_blank', 'noopener');
  } else location.hash = '#/c/' + encPath(t.dataset.goto);
});

function copyLink(path) {
  const url = directUrl(path);
  const done = () => toast('Enlace directo copiado', 'ok');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
  } else fallbackCopy(url, done);
}

function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch { toast('No se pudo copiar', 'err'); }
  ta.remove();
}

/* ---------- vista: inicio ---------- */

function viewHome() {
  document.title = 'Visuales Web App';
  currentQ = '';
  searchInput.value = '';
  const st = data.state();
  const m = data.metaSummary();
  const updated = m.kind === 'builtin' ? fmtDate(m.structureDate) : (m.ts ? new Date(m.ts).toISOString().slice(0, 10) : 'hoy');
  const z = zoneInfo();
  const zoneNote = z.isCuba
    ? 'Estas en Cuba: al descargar se abre el sitio original directamente, a toda velocidad.'
    : 'Desde fuera de Cuba el sitio original puede bloquear las descargas por region.';

  const cats = [...st.topCounts.entries()]
    .filter(([name]) => !['icons', 'nginxy', 'Recientes'].includes(name))
    .sort((a, b) => b[1] - a[1]);

  const history = getHistory();
  const histChips = history.length
    ? `<div class="historychips">${history.slice(0, 8).map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`
    : '';

  view.innerHTML = `
    <div class="hero">
      <h1>Todo <b>${esc(SITE_NAME)}</b>, a un click</h1>
      <p>Buscador con el indice incluido: buscar y navegar funciona al instante, sin conectar al sitio. Al descargar, se abre el <b>enlace directo</b> del archivo original. Sin intermediarios.</p>
    </div>
    <div class="statrow">
      <span class="statchip"><span data-icon="database"></span> ${st.stats.dirs.toLocaleString('es')} carpetas</span>
      <span class="statchip"><span data-icon="file"></span> ${st.stats.files.toLocaleString('es')} archivos</span>
      <span class="statchip"><span data-icon="clock"></span> indice: ${esc(updated)}</span>
      ${m.kind === 'custom' ? '<span class="statchip custom">personalizado</span>' : ''}
    </div>
    ${histChips}
    <p class="zonehint"><span data-icon="pin"></span> ${esc(zoneNote)}</p>
    <div class="sectiontitle"><span data-icon="folder"></span> Contenido organizado</div>
    <div class="catgrid">
      ${cats.map(([name, count]) => {
        const look = categoryLook(name);
        return `<a class="catcard" href="#/c/${encPath(name)}">
          <span class="catico" data-icon="${look.icon}"></span>
          <span class="catgrow">
            <span class="catname">${esc(look.label)}</span>
            <span class="catcount">${count.toLocaleString('es')} entradas</span>
          </span>
        </a>`;
      }).join('')}
    </div>`;
  hydrateStaticIcons(view);
  view.querySelectorAll('[data-q]').forEach((b) => {
    b.onclick = () => { searchInput.value = b.dataset.q; goToSearch(b.dataset.q); };
  });
}

/* ---------- vista: explorar carpeta ---------- */

function viewBrowse(path) {
  document.title = `${path || 'Inicio'} - Visuales Web App`;
  currentQ = '';
  browseCtx = { path, sort: browseCtx.path === path ? browseCtx.sort : 'name' };
  browseCtx.path = path;
  browseShown = PAGE_SIZE;
  pushRecent({ path: path || '', t: 'd' });
  renderBrowse();
}

function renderBrowse() {
  const { path, sort } = browseCtx;
  const kids = data.listChildren(path || '');
  let dirs = kids.filter((k) => k.t === 'd');
  let files = kids.filter((k) => k.t !== 'd');
  const sortFn = (a, b) => sort === 'z' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
  dirs.sort(sortFn); files.sort(sortFn);

  const crumbs = renderCrumbs(path);
  const total = dirs.length + files.length;

  view.innerHTML = `
    ${crumbs}
    <div class="toolbar">
      <span class="count">${total.toLocaleString('es')} elementos${path ? '' : ' (raiz)'}</span>
      <select id="sortSel" aria-label="Orden">
        <option value="name"${sort === 'name' ? ' selected' : ''}>Nombre A-Z</option>
        <option value="z"${sort === 'z' ? ' selected' : ''}>Nombre Z-A</option>
      </select>
      ${path ? `<a class="btn sm" href="${esc(directUrl(path))}" target="_blank" rel="noopener" title="Abrir esta carpeta en el sitio original"><span data-icon="external"></span> Abrir en el sitio</a>` : ''}
    </div>
    ${dirs.length ? `<div class="sectiontitle"><span data-icon="folder"></span> Carpetas (${dirs.length.toLocaleString('es')})</div>
    <div class="catgrid" id="dirGrid">${dirs.slice(0, browseShown).map(dirCard).join('')}</div>` : ''}
    ${files.length ? `<div class="sectiontitle"><span data-icon="file"></span> Archivos (${files.length.toLocaleString('es')})</div>
    <div class="rowlist" id="fileList">${files.slice(0, browseShown).map((e) => fileRow(e)).join('')}</div>` : ''}
    ${(dirs.length > browseShown || files.length > browseShown) ? '<button class="btn morebtn" id="moreBtn">Ver mas</button>' : ''}
    ${!total ? `<div class="centerbox"><span class="big" data-icon="folder"></span><h2>Carpeta vacia</h2><p>No hay entradas de esta carpeta en el indice.</p></div>` : ''}`;
  hydrateStaticIcons(view);

  const sortSel = document.getElementById('sortSel');
  if (sortSel) sortSel.onchange = () => { browseCtx.sort = sortSel.value; renderBrowse(); };
  const moreBtn = document.getElementById('moreBtn');
  if (moreBtn) moreBtn.onclick = () => { browseShown += PAGE_SIZE * 2; renderBrowse(); };
}

function renderCrumbs(path) {
  const segs = (path || '').split('/').filter(Boolean);
  let acc = '';
  const parts = ['<a href="#/">Inicio</a>', '<span class="sep" data-icon="chev"></span>'];
  for (let i = 0; i < segs.length; i++) {
    acc = acc ? acc + '/' + segs[i] : segs[i];
    if (i === segs.length - 1) parts.push(`<span class="here">${esc(segs[i])}</span>`);
    else parts.push(`<a href="#/c/${encPath(acc)}">${esc(segs[i])}</a>`, '<span class="sep" data-icon="chev"></span>');
  }
  return `<nav class="crumbs" aria-label="Ruta">${parts.join('')}</nav>`;
}

/* ---------- vista: busqueda ---------- */

function viewSearch(q) {
  document.title = `${q} - Busqueda`;
  currentQ = q;
  searchShown = PAGE_SIZE;
  if (q && getHistory()[0] !== q) pushHistory(q);
  renderSearch();
}

function renderSearch() {
  const q = currentQ;
  const words = data.fold(q).split(/\s+/).filter(Boolean);
  const res = q ? data.search(q, { type: searchType }) : { dirs: [], files: [], pathMatches: [], total: 0 };

  const chips = FILTERS.map((f) => `<button class="chip${searchType === f.key ? ' on' : ''}" data-filter="${f.key}">${esc(f.label)}</button>`).join('');

  const dirRows = res.dirs.slice(0, 10).map((e) => dirRow(e, words)).join('');
  const fileRows = res.files.slice(0, searchShown).map((e) => fileRow(e, { words })).join('');
  const pathRows = res.pathMatches.slice(0, 12).map((e) => fileRow(e, { words, star: false })).join('');

  view.innerHTML = `
    <div class="sectiontitle"><span data-icon="search"></span> Resultados para "${esc(q)}"</div>
    <div class="chips">${chips}</div>
    <p class="count">${res.total ? `${res.total.toLocaleString('es')} coincidencias` : 'Sin coincidencias'}</p>
    ${dirRows ? `<div class="sectiontitle"><span data-icon="folder"></span> Carpetas</div><div class="rowlist">${dirRows}</div>` : ''}
    ${fileRows ? `<div class="sectiontitle"><span data-icon="file"></span> Archivos</div><div class="rowlist">${fileRows}</div>` : ''}
    ${res.files.length > searchShown ? '<button class="btn morebtn" id="moreBtn">Ver mas resultados</button>' : ''}
    ${pathRows ? `<div class="sectiontitle"><span data-icon="chev"></span> Coinciden en la ruta</div><div class="rowlist">${pathRows}</div>` : ''}
    ${!res.total ? `<div class="centerbox">
        <span class="big" data-icon="search"></span>
        <h2>Nada por aqui</h2>
        <p>Prueba con otras palabras o revisa el filtro de tipo. Tambien puedes navegar por las categorias desde el inicio.</p>
        <a class="btn primary" href="#/"><span data-icon="home"></span> Ir al inicio</a>
      </div>` : ''}`;
  hydrateStaticIcons(view);

  view.querySelectorAll('[data-filter]').forEach((b) => {
    b.onclick = () => { searchType = b.dataset.filter; searchShown = PAGE_SIZE; renderSearch(); };
  });
  const moreBtn = document.getElementById('moreBtn');
  if (moreBtn) moreBtn.onclick = () => { searchShown += PAGE_SIZE * 3; renderSearch(); };
}

function goToSearch(q) {
  const target = q ? '#/q/' + encodeURIComponent(q) : '#/';
  if (location.hash.startsWith('#/q/')) location.replace(target);
  else location.hash = target;
}

/* entrada de busqueda global */
let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => goToSearch(searchInput.value.trim()), 240);
});
searchInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    searchInput.value = '';
    if (location.hash.startsWith('#/q/')) location.replace('#/');
    searchInput.blur();
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === '/' && document.activeElement !== searchInput && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
    ev.preventDefault();
    searchInput.focus();
  }
});

/* ---------- vista: favoritos ---------- */

function storedRow(item, opts = {}) {
  const e = { path: item.path, name: item.name, t: item.t, type: ({ d: 'dir', v: 'video', a: 'audio', b: 'book', z: 'zip' })[item.t] || 'file' };
  return fileRow(e, opts);
}

function viewFavorites() {
  document.title = 'Favoritos - Visuales Web App';
  const favs = getFavorites();
  view.innerHTML = `
    <div class="sectiontitle"><span data-icon="star"></span> Favoritos</div>
    ${favs.length
      ? `<div class="rowlist">${favs.map((f) => storedRow(f)).join('')}</div>`
      : `<div class="centerbox"><span class="big" data-icon="star"></span><h2>Todavia no hay favoritos</h2><p>Toca la estrella de cualquier archivo para guardarlo aqui.</p><a class="btn primary" href="#/">Explorar contenido</a></div>`}`;
  hydrateStaticIcons(view);
}

function viewRecents() {
  document.title = 'Recientes - Visuales Web App';
  const rec = getRecents();
  view.innerHTML = `
    <div class="toolbar" style="margin-top:18px">
      <div class="sectiontitle" style="margin:0"><span data-icon="clock"></span> Recientes</div>
      ${rec.length ? '<button class="btn sm danger" id="clearRec" style="margin-left:auto"><span data-icon="trash"></span> Vaciar</button>' : ''}
    </div>
    ${rec.length
      ? `<div class="rowlist">${rec.map((f) => storedRow(f, { star: false })).join('')}</div>`
      : `<div class="centerbox"><span class="big" data-icon="clock"></span><h2>Sin recientes</h2><p>Aqui aparecen las carpetas que visitas y los archivos que abres.</p></div>`}`;
  hydrateStaticIcons(view);
  const btn = document.getElementById('clearRec');
  if (btn) btn.onclick = () => { clearRecents(); toast('Recientes vaciado', 'ok'); route(); };
}

/* ---------- vista: ajustes ---------- */

function viewSettings() {
  document.title = 'Ajustes - Visuales Web App';
  const s = getSettings();
  const m = data.metaSummary();
  const z = zoneInfo();
  const src = m.kind === 'builtin'
    ? `Indice incluido en la app &middot; estructura del sitio: <b>${esc(m.structureDate)}</b> &middot; archivos indexados: <b>${esc(m.filesDate.peliculasSeries || '')}</b> y <b>${esc(m.filesDate.vemp || '')}</b> &middot; ${m.stats.entries.toLocaleString('es')} entradas`
    : `Indice <b>personalizado</b>: ${esc(m.label)} &middot; ${m.stats.entries.toLocaleString('es')} entradas`;

  view.innerHTML = `
    <div class="settings">
      <section>
        <h3><span data-icon="sliders"></span> Apariencia</h3>
        <p class="sub">Tema de la interfaz.</p>
        <label for="themeSel">Tema</label>
        <select id="themeSel">
          <option value="dark"${s.theme !== 'light' ? ' selected' : ''}>Oscuro</option>
          <option value="light"${s.theme === 'light' ? ' selected' : ''}>Claro</option>
        </select>
      </section>

      <section>
        <h3><span data-icon="pin"></span> Zona</h3>
        <p class="sub">La app lee la zona horaria del equipo para saber si estas en Cuba (${esc(z.tz || 'sin zona')}). En Cuba las descargas directas al sitio original van rapidas; desde fuera el sitio puede bloquearlas por region.</p>
        <label for="zoneSel">Deteccion</label>
        <select id="zoneSel">
          <option value="auto"${s.zoneOverride === 'auto' ? ' selected' : ''}>Automatica (zona horaria)</option>
          <option value="cuba"${s.zoneOverride === 'cuba' ? ' selected' : ''}>Estoy en Cuba</option>
          <option value="world"${s.zoneOverride === 'world' ? ' selected' : ''}>Estoy fuera de Cuba</option>
        </select>
      </section>

      <section>
        <h3><span data-icon="database"></span> Indice de busqueda</h3>
        <p class="sub">${src}</p>
        <p class="sub">Si el sitio agrega contenido nuevo puedes refrescar la estructura: desde Cuba abre <a href="${esc(SITE)}listado.html" target="_blank" rel="noopener">listado.html</a> en el navegador, guardalo (Ctrl+S, tipo "Pagina completa" o "Solo HTML") y sube el archivo aqui. La app detecta el formato (HTML, MHTML o texto del arbol) y actualiza carpetas al momento.</p>
        <div class="upzone" id="upzone">
          <span data-icon="upload"></span>
          <p><b>Suelta aqui</b> tu listado.html o listado.txt</p>
          <p class="sub">o toca para elegir el archivo</p>
          <input type="file" id="fileInput" accept=".html,.htm,.txt,.mhtml,.mht" hidden>
        </div>
        <div class="row">
          ${data.hasCustom() ? '<button class="btn" id="useBuiltin"><span data-icon="refresh"></span> Volver al indice incluido</button>' : ''}
        </div>
      </section>

      <section>
        <h3><span data-icon="trash"></span> Datos guardados</h3>
        <p class="sub">Favoritos, historial y recientes viven solo en este navegador.</p>
        <div class="row">
          <button class="btn sm danger" id="clearHist"><span data-icon="trash"></span> Historial</button>
          <button class="btn sm danger" id="clearRecs"><span data-icon="trash"></span> Recientes</button>
          <button class="btn sm danger" id="clearFavs"><span data-icon="trash"></span> Favoritos</button>
        </div>
      </section>

      <section>
        <h3><span data-icon="info"></span> Acerca de</h3>
        <p class="sub">Visuales Web App es un buscador no oficial para ${esc(SITE_NAME)}. No aloja contenido ni usa intermediarios: al descargar, tu navegador abre el enlace directo del archivo en el servidor original. Si el enlace ya no existe, el sitio lo dira; usa la vista de la carpeta para encontrarlo.</p>
        <p class="sub">Datos: estructura de carpetas generada por el propio sitio (<code>listado.html</code>) y archivos indexados de <a href="https://github.com/brayanbc22/VEMP" target="_blank" rel="noopener">VEMP</a> y <a href="https://github.com/ManuelAlex18/Buscador-Visuales" target="_blank" rel="noopener">Buscador-Visuales</a>.</p>
        <div class="row">
          <a class="btn sm" href="${esc(SITE)}" target="_blank" rel="noopener"><span data-icon="external"></span> Sitio original</a>
          <a class="btn sm" href="${esc(REPO_URL)}" target="_blank" rel="noopener"><span data-icon="code"></span> Repositorio</a>
        </div>
      </section>
    </div>`;
  hydrateStaticIcons(view);

  document.getElementById('themeSel').onchange = (ev) => {
    setSetting('theme', ev.target.value);
    applyTheme();
  };
  document.getElementById('zoneSel').onchange = (ev) => {
    setSetting('zoneOverride', ev.target.value);
    updateZoneChip();
    toast(ev.target.value === 'auto' ? 'Deteccion automatica de zona' : 'Zona actualizada', 'ok');
  };

  const upzone = document.getElementById('upzone');
  const fileInput = document.getElementById('fileInput');
  upzone.addEventListener('click', () => fileInput.click());
  upzone.addEventListener('dragover', (ev) => { ev.preventDefault(); upzone.classList.add('drag'); });
  upzone.addEventListener('dragleave', () => upzone.classList.remove('drag'));
  upzone.addEventListener('drop', (ev) => {
    ev.preventDefault();
    upzone.classList.remove('drag');
    if (ev.dataTransfer.files && ev.dataTransfer.files[0]) handleUpload(ev.dataTransfer.files[0]);
  });
  fileInput.onchange = () => { if (fileInput.files[0]) handleUpload(fileInput.files[0]); };

  const useBuiltin = document.getElementById('useBuiltin');
  if (useBuiltin) useBuiltin.onclick = async () => {
    toast('Restaurando el indice incluido...');
    await data.useBuiltinIndex();
    toast('Indice incluido restaurado', 'ok');
    route();
  };

  document.getElementById('clearHist').onclick = () => { clearHistory(); toast('Historial borrado', 'ok'); };
  document.getElementById('clearRecs').onclick = () => { clearRecents(); toast('Recientes borrado', 'ok'); };
  document.getElementById('clearFavs').onclick = () => {
    if (confirm('Borrar todos los favoritos?')) { setSetting('favorites', []); toast('Favoritos borrados', 'ok'); route(); }
  };
}

async function handleUpload(file) {
  toast(`Leyendo ${file.name}...`);
  let text = '';
  try { text = await file.text(); } catch { return toast('No se pudo leer el archivo', 'err'); }
  const parsed = parseAnyListado(text);
  if (!parsed.entries.length) {
    return toast('No se encontraron entradas. Guarda la pagina listado.html completa.', 'err');
  }
  const st = data.setCustomIndex(parsed.entries, `${file.name} (${new Date().toISOString().slice(0, 10)})`);
  toast(`Indice actualizado: ${st.entries.toLocaleString('es')} entradas`, 'ok');
  route();
}

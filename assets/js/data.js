/* Capa de datos: indice estatico incluido en la app (partes TSV) + busqueda local.
   La app NUNCA consulta el sitio para buscar o navegar: todo sale de este indice.
   Solo las descargas tocan el sitio, y siempre via enlace directo. */

import { TSV_TO_TYPE, HIDDEN_ROOT } from './config.js';
import { idbGet, idbSet, idbDel } from './db.js';

let meta = null;           // meta.json del indice incluido
let lines = [];            // lineas TSV ordenadas: "ruta<TAB>tipo(1 char)"
let lowerLines = null;     // version minuscula para buscar (se crea al primer uso)
let rootIdx = [];          // indices de lineas de primer nivel (sin '/')
let topCounts = new Map(); // categoria raiz -> entradas totales (recursivas)
let stats = { entries: 0, dirs: 0, files: 0, byType: {} };
let custom = null;         // {label, dirsDate} cuando hay indice subido por el usuario
let ready = false;
let loadPromise = null;

/* ---------- utilidades ---------- */

function entryFromLine(line) {
  const t = line.slice(-1);
  const path = line.slice(0, -2);
  return { path, name: path.slice(path.lastIndexOf('/') + 1), t, type: TSV_TO_TYPE[t] || 'file' };
}

function lowerBound(arr, key) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < key) lo = m + 1; else hi = m; }
  return lo;
}

function buildStats() {
  const byType = { d: 0, v: 0, a: 0, b: 0, z: 0, o: 0 };
  rootIdx = [];
  topCounts = new Map();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    byType[line.slice(-1)]++;
    const path = line.slice(0, -2);
    const slash = path.indexOf('/');
    if (slash === -1) { rootIdx.push(i); continue; }
    const top = path.slice(0, slash);
    topCounts.set(top, (topCounts.get(top) || 0) + 1);
  }
  stats = {
    entries: lines.length,
    dirs: byType.d,
    files: lines.length - byType.d,
    byType,
  };
}

/* Plegado: minusculas + sin tildes (í->i, ñ->n) para que buscar
   "peliculas" encuentre "Películas". En rutas latinas normales
   conserva la longitud, de modo que los offsets del resaltado
   siguen siendo validos. */
export function fold(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function ensureLower() {
  if (!lowerLines) lowerLines = lines.map(fold);
}

/* ---------- carga ---------- */

function adoptText(text, label) {
  lines = text.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  // garantiza orden lexicografico JS para la busqueda binaria
  let sorted = true;
  for (let i = 1; i < lines.length; i++) if (lines[i - 1] > lines[i]) { sorted = false; break; }
  if (!sorted) lines.sort();
  lowerLines = null;
  buildStats();
  ready = true;
  if (label !== undefined) custom = label;
}

export function loadData({ onStatus } = {}) {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    // 1) indice personalizado guardado en IndexedDB
    let saved = null;
    try { saved = await idbGet('customIndex'); } catch { /* sin IDB */ }
    if (saved && saved.text) {
      adoptText(saved.text, { label: saved.label || 'personalizado', ts: saved.ts || '' });
      onStatus && onStatus({ done: 1, total: 1, custom: true });
      return;
    }
    // 2) indice incluido en la app
    meta = await (await fetch('assets/data/meta.json')).json();
    const total = meta.chunks;
    const parts = new Array(total);
    for (let i = 0; i < total; i++) {
      onStatus && onStatus({ done: i, total, custom: false });
      const name = `assets/data/vx-index-${String(i).padStart(2, '0')}.txt`;
      parts[i] = await (await fetch(name)).text();
    }
    onStatus && onStatus({ done: total, total, custom: false });
    adoptText(parts.join(''), undefined);
    parts.length = 0;
  })();
  return loadPromise;
}

export function state() { return { ready, custom, meta, stats, topCounts, rootCount: rootIdx.length }; }

export function hasCustom() { return !!custom; }

/* ---------- navegacion ---------- */

export function listChildren(dirPath) {
  if (!ready) return [];
  const clean = (dirPath || '').replace(/^\/+|\/+$/g, '');
  if (!clean) return rootIdx.map((i) => entryFromLine(lines[i]));
  const prefix = clean + '/';
  const upper = prefix.slice(0, -1) + '0';   // '/' + 1 == '0'
  let i = lowerBound(lines, prefix);
  const out = [];
  const plen = prefix.length;
  while (i < lines.length) {
    const line = lines[i];
    if (line >= upper || !line.startsWith(prefix)) break;
    const path = line.slice(0, -2);
    if (path.indexOf('/', plen) === -1) out.push(entryFromLine(line));
    i++;
  }
  return out;
}

export function hasPath(path) {
  const clean = (path || '').replace(/^\/+|\/+$/g, '');
  if (!clean) return ready;
  const i = lowerBound(lines, clean + '\t');
  return i < lines.length && lines[i].slice(0, -2) === clean;
}

/* ---------- busqueda ---------- */

const CAP_NAME = 4000, CAP_PATH = 80;

export function search(query, { type = 'all' } = {}) {
  if (!ready) return { dirs: [], files: [], pathMatches: [], total: 0 };
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return { dirs: [], files: [], pathMatches: [], total: 0 };
  ensureLower();

  const dirs = [], files = [], pathMatches = [];
  let extraName = 0, extraPath = 0;
  const matched = new Set();
  const onlyFiles = type !== 'all';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.slice(-1);
    const isDir = t === 'd';
    if (onlyFiles) { if (isDir || t !== type) continue; }
    const low = lowerLines[i];
    const pathEnd = line.length - 2;
    const nameStart = low.lastIndexOf('/', pathEnd - 1) + 1;
    const nameLow = low.slice(nameStart, pathEnd);
    let pos = nameLow.indexOf(words[0]);
    if (pos === -1 || (words.length > 1 && !words.every((w) => nameLow.includes(w)))) continue;
    matched.add(i);
    const e = entryFromLine(line);
    e.score = pos + e.path.length * 0.02 + (isDir ? 0 : 40);
    if (isDir) { if (dirs.length < CAP_NAME) dirs.push(e); else extraName++; }
    else if (files.length < CAP_NAME) files.push(e); else extraName++;
  }

  // segunda pasada: coincidencias en la ruta completa (solo si pocas por nombre)
  if (!onlyFiles && dirs.length + files.length < 25) {
    for (let i = 0; i < lines.length && pathMatches.length < CAP_PATH; i++) {
      if (matched.has(i)) continue;
      const low = lowerLines[i];
      if (!words.every((w) => low.includes(w))) continue;
      const e = entryFromLine(lines[i]);
      e.score = 5000 + e.path.length * 0.02;
      pathMatches.push(e);
    }
    extraPath = Math.max(0, extraPath);
  }

  const byScore = (a, b) => a.score - b.score || a.path.localeCompare(b.path);
  dirs.sort(byScore); files.sort(byScore); pathMatches.sort(byScore);
  return {
    dirs: dirs.slice(0, 14),
    files: files.slice(0, 400),
    pathMatches: pathMatches.slice(0, 20),
    total: dirs.length + files.length + extraName + pathMatches.length,
  };
}

/* ---------- indice personalizado (listado subido por el usuario) ---------- */

export function setCustomIndex(entries, label) {
  const dirPaths = [];
  const fileEntries = [];
  for (const e of entries) {
    if (!e.path) continue;
    if (e.t === 'd') dirPaths.push(e.path); else fileEntries.push(e);
  }
  const freshSet = new Set(dirPaths);
  let newLines;
  if (fileEntries.length) {
    // el listado trae archivos: reemplaza todo
    newLines = [...dirPaths.map((p) => p + '\td'), ...fileEntries.map((e) => e.path + '\t' + e.t)];
  } else {
    // listado de solo carpetas: conserva los archivos del indice incluido
    // cuya carpeta contenedora sigue existiendo
    const kept = [];
    for (const line of lines) {
      if (line.slice(-1) === 'd') continue;
      const p = line.slice(0, -2);
      const slash = p.lastIndexOf('/');
      if (slash === -1) continue;
      if (freshSet.has(p.slice(0, slash))) kept.push(line);
    }
    newLines = [...dirPaths.map((p) => p + '\td'), ...kept];
  }
  newLines.sort();
  const text = newLines.join('\n');
  adoptText(text, { label: label || 'personalizado', ts: Date.now() });
  idbSet('customIndex', { text, label: label || 'personalizado', ts: Date.now() }).catch(() => {});
  return stats;
}

export async function useBuiltinIndex() {
  await idbDel('customIndex').catch(() => {});
  custom = null; loadPromise = null; ready = false; meta = null;
  return loadData();
}

export function metaSummary() {
  if (custom) return { kind: 'custom', label: custom.label, ts: custom.ts, stats };
  return {
    kind: 'builtin',
    structureDate: meta ? meta.generated : '',
    filesDate: meta && meta.filesDate ? meta.filesDate : {},
    stats,
  };
}

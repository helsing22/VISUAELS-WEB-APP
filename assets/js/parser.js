/* Parseo de paginas: indice de directorios (autoindex) y arbol listado.html */

import { typeOf, extOf } from './config.js';

const JUNK = new Set(['Parent Directory', '..', '.']);

export function cleanName(raw) {
  let n = (raw || '').replace(/\/+$/, '').trim();
  return n;
}

/* ---------- Autoindex (tabla Apache/nginx o <pre> nginx) ---------- */

export function parseAutoindex(html, baseUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let entries = parseTable(doc, baseUrl);
  if (!entries.length) entries = parsePre(doc, baseUrl);
  if (!entries.length) entries = parseAnchors(doc, baseUrl);

  // deduplicar por nombre conservando el primero
  const seen = new Set();
  return entries.filter((e) => {
    if (JUNK.has(e.name) || !e.name) return false;
    const key = e.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mkEntry(href, name, date, size, baseUrl) {
  let url;
  try { url = new URL(href, baseUrl).href; } catch { return null; }
  if (!url.startsWith('http')) return null;
  const isDir = href.endsWith('/') || name.endsWith('/');
  const clean = cleanName(name);
  if (!clean) return null;
  return {
    name: clean,
    isDir,
    url,
    path: safeDecode(urlPath(url)),
    size: (size || '').trim(),
    date: (date || '').trim(),
    ext: extOf(clean),
    type: typeOf(clean, isDir),
  };
}

function urlPath(u) {
  try { return new URL(u).pathname.replace(/^\//, ''); } catch { return ''; }
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function parseTable(doc, baseUrl) {
  const out = [];
  for (const tr of doc.querySelectorAll('tr')) {
    const a = tr.querySelector('a');
    if (!a) continue;
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('?') || href.startsWith('#') || href.startsWith('javascript')) continue;

    // formato Apache: [icono] nombre fecha tamano descripcion
    // formatos reducidos: [nombre fecha tamano]
    const cellsArr = [...tr.querySelectorAll('td')].map((c) => c.textContent.trim());
    const dateIdx = cellsArr.findIndex((t) => /\d{4}-\d{2}-\d{2}/.test(t));
    let date = '', size = '';
    if (dateIdx >= 0) {
      date = cellsArr[dateIdx];
      for (let j = dateIdx + 1; j < cellsArr.length; j++) {
        const t = cellsArr[j];
        if (t && t !== '-') { size = t; break; }
      }
    } else {
      const sm = cellsArr.find((t) => /^\d[\d.]*\s?[KMG]?B?$/i.test(t));
      size = sm || '';
    }
    const e = mkEntry(href, a.textContent, date, size, baseUrl);
    if (e) out.push(e);
  }
  return out;
}

function parsePre(doc, baseUrl) {
  const out = [];
  for (const pre of doc.querySelectorAll('pre')) {
    for (const a of pre.querySelectorAll('a')) {
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('?') || href.startsWith('#')) continue;
      // fecha/tamano van en el texto de la misma linea
      const lineText = findLineText(pre, a);
      const dm = lineText.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/);
      const rest = lineText.replace(dm ? dm[0] : '', '');
      const sm = rest.match(/\b\d[\d.]*\s?[KMG]?B?\b/i);
      const e = mkEntry(href, a.textContent, dm ? dm[0] : '', sm ? sm[0] : '', baseUrl);
      if (e) out.push(e);
    }
  }
  return out;
}

function findLineText(pre, a) {
  // reconstruir la linea buscando el texto del enlace y lo que le sigue
  const full = pre.textContent || '';
  const idx = full.indexOf(a.textContent);
  if (idx === -1) return full.slice(0, 200);
  return full.slice(idx, idx + 120);
}

function parseAnchors(doc, baseUrl) {
  const out = [];
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('?') || href.startsWith('#') || href.startsWith('javascript')) continue;
    const e = mkEntry(href, a.textContent, '', '', baseUrl);
    if (e) out.push(e);
  }
  return out;
}

/* ---------- listado.html (arbol tipo "tree") ----------

   Lineas como:
     ├── Carpeta
     │   ├── sub
     │   └── archivo.mp4
     (espacios)  ├── otro
   La profundidad se calcula con la posicion del marcador (4 chars por nivel). */

const HAS_EXT = /\.[a-z0-9]{1,5}$/i;

export function parseListado(text, { onProgress } = {}) {
  // si vino envuelto en HTML, extraer el texto plano
  if (/^\s*<(!doctype|html)/i.test(text)) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    text = doc.body ? doc.body.textContent : text;
  }

  const lines = text.split('\n');
  const stack = [];
  const rows = [];
  let parsed = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (!line.trim()) continue;

    const marker = line.search(/├── |└── /);
    let name, depth;
    if (marker === -1) {
      name = line.trim();
      depth = 0;
      if (i === 0 || /^https?:\/\//.test(name)) continue; // linea raiz
    } else {
      depth = Math.floor(marker / 4) + 1;
      name = line.slice(marker + 4).trim();
    }
    name = name.replace(/\/+$/, '').trim();
    if (!name || JUNK.has(name)) continue;

    stack.length = depth; // truncar al nivel actual
    stack[depth - 1] = name;
    const path = stack.slice(0, depth).filter(Boolean).join('/');
    if (path) rows.push(path);

    if (onProgress && (parsed++ % 20000 === 0)) onProgress({ lines: i, total: lines.length });
  }
  return rows;
}

/* ---------- metadatos inferidos del nombre ---------- */

export function guessMeta(name) {
  const withoutExt = name.replace(/\.[a-z0-9]{1,5}$/i, '');
  const yearM = withoutExt.match(/(?:^|[\s.\-_])(19\d{2}|20\d{2})(?=$|[\s.\-_])/);
  const year = yearM ? yearM[1] : '';
  const qM = withoutExt.match(/(2160p|1080p|720p|480p|360p|BluRay|WEB-?DL|WEBRip|HDRip|HEVC|x265|x264|10bit|4K)/i);
  const quality = qM ? qM[1].toUpperCase() : '';
  const epM = withoutExt.match(/S\d{1,2}\s?E\d{1,2}/i);
  const episode = epM ? epM[0].toUpperCase().replace(/\s/g, '') : '';

  let title = withoutExt
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/(S\d{1,2}\s?E\d{1,2})/gi, ' $1 ')
    .replace(yearM ? yearM[0] : '@@@', ' ')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) title = name;

  return { title, year, quality, episode };
}

export { HAS_EXT };

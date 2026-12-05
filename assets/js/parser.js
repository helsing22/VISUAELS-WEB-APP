/* Parser de listados del sitio (para actualizar el indice desde Ajustes).
   Acepta tres formatos:
   - pagina guardada de listado.html (enlaces <a href> con ruta codificada)
   - archivo .mhtml (pagina guardada "sitio completo" desde Chrome/Edge)
   - arbol en texto plano tipo "tree" (listado.txt)          */

import { TSV_TYPES } from './config.js';

function typeOfTsv(name, isDir) {
  if (isDir) return 'd';
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  if (!m) return 'd';                       // sin extension conocida -> carpeta
  return null;                              // el llamador decide si conserva archivos
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function cleanPath(p) {
  p = p.replace(/\\/g, '/');
  p = p.replace(/\/+/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!p || p === '.') return null;
  if (/[\t\r\n\x00]/.test(p)) return null;
  for (const seg of p.split('/')) {
    if (!seg || seg === '.' || seg === '..') return null;
  }
  return p;
}

/* --- HTML de listado.html: cada entrada es un <a href="http://..."> --- */
function parseHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const seen = new Set();
  const out = [];
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/^https?:\/\/[^/]+\/(.*)$/i);
    if (!m) continue;
    const isDir = href.endsWith('/') || href.endsWith('//');
    const p = cleanPath(safeDecode(m[1]));
    if (!p) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (isDir) out.push({ path: p, t: 'd' });
    else {
      const name = p.slice(p.lastIndexOf('/') + 1);
      const t = typeOfTsv(name, false);
      if (t) out.push({ path: p, t });
    }
  }
  return out;
}

/* --- MHTML: extrae la parte HTML de listado.html y la parsea --- */
function parseMhtml(text) {
  const re = /Content-Location:[^\r\n]*listado\.html[^\r\n]*/ig;
  let m;
  while ((m = re.exec(text)) !== null) {
    const after = text.slice(m.index);
    const blank = after.match(/\r?\n\r?\n/);
    if (!blank) continue;
    const start = m.index + blank.index + blank[0].length;
    const bIdx = text.indexOf('------MultipartBoundary', start);
    const chunk = text.slice(start, bIdx === -1 ? start + 20_000_000 : bIdx);
    if (/<\s*a\s/i.test(chunk) && /href\s*=/i.test(chunk)) {
      const entries = parseHtml(chunk);
      if (entries.length) return entries;
    }
  }
  return [];
}

/* --- arbol tipo tree (con guiones de rama y sangria de 4 caracteres,
       usando espacios normales o &nbsp;) --- */
function parseTree(text) {
  const lines = text.split('\n');
  const stack = [];
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed === '.' || /^\d+ director(y|ies)/.test(trimmed) || /^\d+ files?/.test(trimmed)) continue;
    const mk = line.search(/[├└]── ?/);
    if (mk === -1) continue;
    const depth = Math.floor(mk / 4) + 1;
    const name = line.slice(line.indexOf('──', mk) + 3).replace(/\/+$/, '');
    if (!name || name === '.') continue;
    stack.length = depth - 1;
    stack[depth - 1] = name;
    const p = cleanPath(stack.slice(0, depth).join('/'));
    if (!p) continue;
    const t = typeOfTsv(name, false);
    out.push({ path: p, t: t || 'd' });
  }
  return out;
}

/* Detecta el formato y devuelve [{path, t}] */
export function parseAnyListado(text) {
  const head = text.slice(0, 3000);
  if (/multipart\/related/i.test(head) || /Saved by Blink/i.test(head) || /Content-Location:/i.test(head)) {
    const r = parseMhtml(text);
    if (r.length) return { kind: 'mhtml', entries: r };
  }
  if (/<[a-z!]/i.test(head) && /href\s*=/i.test(text)) {
    const r = parseHtml(text);
    if (r.length) return { kind: 'html', entries: r };
  }
  const r = parseTree(text);
  return { kind: 'tree', entries: r };
}

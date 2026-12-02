/* Persistencia ligera en localStorage: ajustes, favoritos e historial */

const LS_KEY = 'vxwa_v1';

const DEFAULTS = {
  theme: 'dark',            // dark | light
  proxyMode: 'auto',        // auto | direct | <id de proxy>
  customProxy: '',          // plantilla con {url}
  baseUrl: '',              // URL base alternativa del sitio (vacio = oficial)
  zoneOverride: 'auto',     // auto | cuba | world (anula la deteccion por zona horaria)
  history: [],              // ultimas busquedas
  favorites: [],            // [{url, name, path, type, size, date}]
};

function read() {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) || '{}')) };
  } catch {
    return { ...DEFAULTS };
  }
}

function write(state) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch { /* almacenamiento lleno o no disponible */ }
}

export function getSettings() { return read(); }

export function setSetting(key, value) {
  const s = read();
  s[key] = value;
  write(s);
}

/* ----- Tema ----- */
export function applyTheme() {
  const t = read().theme;
  document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
}

/* ----- Favoritos ----- */
export function getFavorites() { return read().favorites; }

export function isFavorite(url) { return read().favorites.some((f) => f.url === url); }

export function toggleFavorite(entry) {
  const s = read();
  const i = s.favorites.findIndex((f) => f.url === entry.url);
  if (i >= 0) {
    s.favorites.splice(i, 1);
    write(s);
    return false;
  }
  s.favorites.unshift({
    url: entry.url,
    name: entry.name,
    path: entry.path || '',
    type: entry.type || 'file',
    size: entry.size || '',
    date: entry.date || '',
  });
  write(s);
  return true;
}

/* ----- Historial de busquedas ----- */
export function getHistory() { return read().history; }

export function pushHistory(q) {
  const query = q.trim();
  if (!query) return;
  const s = read();
  s.history = [query, ...s.history.filter((h) => h.toLowerCase() !== query.toLowerCase())].slice(0, 10);
  write(s);
}

export function clearHistory() { setSetting('history', []); }

/* Persistencia ligera en localStorage: tema, favoritos, historial y recientes */

const LS_KEY = 'vxwa_v2';

const DEFAULTS = {
  theme: 'dark',             // dark | light
  zoneOverride: 'auto',      // auto | cuba | world
  history: [],               // ultimas busquedas
  favorites: [],             // [{path, name, t, ts}]
  recents: [],               // [{path, name, t, ts}]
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

export function isFavorite(path) { return read().favorites.some((f) => f.path === path); }

export function toggleFavorite(entry) {
  const s = read();
  const i = s.favorites.findIndex((f) => f.path === entry.path);
  if (i >= 0) {
    s.favorites.splice(i, 1);
    write(s);
    return false;
  }
  s.favorites.unshift({ path: entry.path, name: entry.name, t: entry.t || 'o', ts: Date.now() });
  if (s.favorites.length > 300) s.favorites.length = 300;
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

/* ----- Recientes (carpetas visitadas y archivos abiertos) ----- */
export function getRecents() { return read().recents; }

export function pushRecent(entry) {
  const s = read();
  s.recents = [
    { path: entry.path, name: entry.name || entry.path.slice(entry.path.lastIndexOf('/') + 1), t: entry.t || 'o', ts: Date.now() },
    ...s.recents.filter((r) => r.path !== entry.path),
  ].slice(0, 100);
  write(s);
}

export function clearRecents() { setSetting('recents', []); }

/* IndexedDB: guarda el indice global del sitio para busqueda instantanea */

const DB_NAME = 'vxwa_db';
const DB_VERSION = 1;
const STORE = 'kv';

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      if (db.objectStoreNames.contains(STORE)) { resolve(db); return; }
      // Base creada antes sin el store: reabrir con version mayor y crearlo
      db.close();
      const req2 = indexedDB.open(DB_NAME, db.version + 1);
      req2.onupgradeneeded = () => {
        if (!req2.result.objectStoreNames.contains(STORE)) req2.result.createObjectStore(STORE);
      };
      req2.onsuccess = () => resolve(req2.result);
      req2.onerror = () => reject(req2.error);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function kvGet(key) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function kvSet(key, value) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function kvDel(key) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ----- Indice global en memoria -----

   rows: array de rutas relativas decodificadas, p. ej.
     "Peliculas/Extranjeras/Foo.2026.720p.mp4"
   La URL absoluta se reconstruye al vuelo (codificando cada segmento),
   asi el indice pesa menos. */

export const INDEX_KEY = 'indexData';

const state = { rows: null, lower: null, ts: 0, loading: null };

export function indexLoaded() { return !!state.rows; }

export function indexStats() {
  if (!state.rows) return null;
  return { count: state.rows.length, ts: state.ts };
}

export async function loadIndexFromDb() {
  if (state.rows) return state.rows;
  if (!state.loading) {
    state.loading = kvGet(INDEX_KEY).then((rec) => {
      if (rec && Array.isArray(rec.rows)) {
        state.rows = rec.rows;
        state.ts = rec.ts || 0;
        state.lower = rec.rows.map((r) => r.toLowerCase());
      }
      return state.rows;
    }).finally(() => { state.loading = null; });
  }
  return state.loading;
}

export async function saveIndex(rows, ts) {
  await kvSet(INDEX_KEY, { rows, ts });
  state.rows = rows;
  state.ts = ts;
  state.lower = rows.map((r) => r.toLowerCase());
}

export async function clearIndex() {
  await kvDel(INDEX_KEY);
  state.rows = null;
  state.lower = null;
  state.ts = 0;
}

/* Resultados ordenados por relevancia simple:
   coincidencia mas corta primero, luego alfabeticamente. */
export function searchIndex(query, { limit = 300, typeFilter = null } = {}) {
  if (!state.rows || !query) return [];
  const q = query.toLowerCase().trim();
  const out = [];
  for (let i = 0; i < state.rows.length; i++) {
    const pos = state.lower[i].indexOf(q);
    if (pos !== -1) {
      const row = state.rows[i];
      if (typeFilter) {
        const seg = row.toLowerCase();
        const ok = typeFilter.some((t) => seg.endsWith('.' + t) || seg.includes('.' + t + '.'));
        if (!ok) continue;
      }
      out.push({ row, pos });
      if (out.length >= limit * 2) break; // enough candidates to sort
    }
  }
  out.sort((a, b) => (a.pos - b.pos) || (a.row.length - b.row.length));
  return out.slice(0, limit).map((x) => x.row);
}

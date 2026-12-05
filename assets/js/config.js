/* Configuracion central de Visuales Web App (v2: indice estatico + enlaces directos) */

export const SITE = 'https://visuales.uclv.cu/';
export const SITE_NAME = 'visuales.uclv.cu';
export const REPO_URL = 'https://github.com/helsing22/VISUAELS-WEB-APP';

/* URL directa de una ruta del sitio (codificada por segmento).
   Esta es la unica "red" que la app toca: al descargar, el navegador
   abre el enlace original sin intermediarios. */
export function directUrl(path) {
  const clean = (path || '').replace(/^\/+|\/+$/g, '');
  if (!clean) return SITE;
  return SITE + clean.split('/').map(encodeURIComponent).join('/');
}

/* ---------- Clasificacion por extension ---------- */
const TYPE_MAP = {
  video: ['mp4', 'mkv', 'avi', 'mpg', 'mpeg', 'wmv', 'mov', 'flv', 'webm', 'm4v', 'ts', 'vob', '3gp', 'rmvb'],
  audio: ['mp3', 'wma', 'flac', 'wav', 'm4a', 'ogg', 'aac', 'opus', 'mid'],
  book: ['pdf', 'epub', 'mobi', 'azw3', 'djvu', 'doc', 'docx', 'odt', 'rtf', 'txt'],
  zip: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'iso'],
};

const EXT_ICON = {
  video: 'film', audio: 'music', book: 'book',
  zip: 'archive', dir: 'folder', file: 'file',
};

export function extOf(name) {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : '';
}

export function typeOf(name, isDir) {
  if (isDir) return 'dir';
  const e = extOf(name);
  for (const [t, exts] of Object.entries(TYPE_MAP)) {
    if (exts.includes(e)) return t;
  }
  return 'file';
}

export function iconOfType(type) { return EXT_ICON[type] || 'file'; }

export const TYPE_LABELS = {
  dir: 'Carpeta', video: 'Video', audio: 'Audio', book: 'Documento',
  zip: 'Comprimido', file: 'Archivo',
};

/* Tipos de una letra usados en el indice TSV (d/v/a/b/z/o) */
export const TSV_TYPES = ['d', 'v', 'a', 'b', 'z', 'o'];

export const TSV_TO_TYPE = { d: 'dir', v: 'video', a: 'audio', b: 'book', z: 'zip', o: 'file' };

/* Filtros por tipo para buscar (clave = tipo TSV de archivos) */
export const FILTERS = [
  { key: 'all', label: 'Todo' },
  { key: 'v', label: 'Video' },
  { key: 'a', label: 'Audio' },
  { key: 'b', label: 'Libros y textos' },
  { key: 'z', label: 'Comprimidos' },
];

/* Iconos/etiquetas para las categorias de primer nivel */
const KNOWN_CATS = {
  'Peliculas': { label: 'Peliculas', icon: 'film' },
  'Series': { label: 'Series', icon: 'tv' },
  'Documentales': { label: 'Documentales', icon: 'film' },
  'Infantiles': { label: 'Infantiles', icon: 'smile' },
  'MP3s': { label: 'Musica', icon: 'music' },
  'Libros': { label: 'Libros', icon: 'book' },
  'MegaLibros': { label: 'MegaLibros', icon: 'book' },
  'Cursos': { label: 'Cursos', icon: 'book' },
  'Reality Shows': { label: 'Reality Shows', icon: 'tv' },
  'Festivales y Premios de cine': { label: 'Festivales y premios', icon: 'star' },
  'LaMochila': { label: 'La Mochila', icon: 'folder' },
  'PaQueTeDuqes': { label: 'PaQueTeDuqes', icon: 'smile' },
  'ProgramacionCompetitiva': { label: 'Programacion', icon: 'code' },
  'Peticiones': { label: 'Peticiones', icon: 'file' },
};
export function categoryLook(name) {
  return KNOWN_CATS[name] || { label: name, icon: 'folder' };
}

/* Carpetas tecnicas del sitio que no se muestran */
export const HIDDEN_ROOT = new Set(['icons', 'nginxy', 'Recientes']);

/* ---------- Deteccion de zona (solo zona horaria, sin red) ---------- */
export function zoneInfo() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* sin soporte */ }
  const isCuba = tz === 'America/Havana';
  return { tz, isCuba, label: isCuba ? 'Cuba' : (tz ? 'Fuera de Cuba' : 'Zona desconocida') };
}

export const PAGE_SIZE = 80;

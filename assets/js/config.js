/* Configuracion central de Visuales Web App */

export const SITE = 'https://visuales.uclv.cu/';
export const SITE_NAME = 'visuales.uclv.cu';
export const LISTADO_URL = SITE + 'listado.html';
export const REPO_URL = 'https://github.com/helsing22/VISUAELS-WEB-APP';

/* Categorias de primer nivel que se muestran en el inicio.
   "Recientes" tiene vista propia; icons/ y nginxy/ son tecnicos. */
export const CATEGORIES = [
  { path: 'Peliculas/', label: 'Peliculas', icon: 'film' },
  { path: 'Series/', label: 'Series', icon: 'tv' },
  { path: 'Documentales/', label: 'Documentales', icon: 'film' },
  { path: 'Infantiles/', label: 'Infantiles', icon: 'smile' },
  { path: 'MP3s/', label: 'Musica', icon: 'music' },
  { path: 'Libros/', label: 'Libros', icon: 'book' },
  { path: 'Reality Shows/', label: 'Reality Shows', icon: 'tv' },
  { path: 'Festivales y Premios de cine/', label: 'Festivales y premios', icon: 'star' },
  { path: 'LaMochila/', label: 'La Mochila', icon: 'folder' },
  { path: 'PaQueTeDuqes/', label: 'PaQueTeDuqes', icon: 'smile' },
  { path: 'ProgramacionCompetitiva/', label: 'Programacion', icon: 'code' },
  { path: 'Peticiones/', label: 'Peticiones', icon: 'file' },
];

/* Archivos y carpetas tecnicas del listado raiz que no se muestran */
export const HIDDEN_ROOT = new Set([
  'icons', 'nginxy', 'master.zip', 'REDES_SOCIALES.txt', 'listado.html',
]);

/* Extension -> tipo visual */
const TYPE_MAP = {
  video: ['mp4', 'mkv', 'avi', 'mpg', 'mpeg', 'wmv', 'mov', 'flv', 'webm', 'm4v', 'ts', 'vob', '3gp'],
  audio: ['mp3', 'wma', 'flac', 'wav', 'm4a', 'ogg', 'aac', 'opus'],
  book: ['pdf', 'epub', 'mobi', 'azw3', 'djvu', 'doc', 'docx', 'odt', 'rtf'],
  sub: ['srt', 'ssa', 'ass', 'sub', 'vtt'],
  zip: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'],
};

const EXT_ICON = {
  video: 'film', audio: 'music', book: 'book', sub: 'file',
  zip: 'archive', image: 'image', dir: 'folder', file: 'file',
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
  sub: 'Subtitulo', zip: 'Comprimido', image: 'Imagen', file: 'Archivo',
};

/* Filtros de tipo para la barra de chips (sin "dir" ni "image") */
export const FILTER_TYPES = ['video', 'audio', 'book', 'sub', 'zip', 'file'];

/* Proxies CORS publicos (se prueban en orden cuando no hay modo local ni acceso directo) */
export const PROXIES = [
  { id: 'allorigins', label: 'AllOrigins', build: (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u) },
  { id: 'corsproxy', label: 'corsproxy.io', build: (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u) },
  { id: 'codetabs', label: 'CodeTabs', build: (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u) },
  { id: 'workers', label: 'cors.workers.dev', build: (u) => 'https://test.cors.workers.dev/?' + u },
];

export const PAGE_SIZE = 60;

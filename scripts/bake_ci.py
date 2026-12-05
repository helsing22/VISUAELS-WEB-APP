#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bake_ci.py — Genera el índice estático de Visuales Web App en GitHub Actions.

Descarga las fuentes públicas (pinneadas por SHA), aplica el delta de carpetas
frescas del listado oficial del sitio y escribe assets/data/ (partes TSV + meta.json).

Fuentes (committer SHA fijado; los tamaños coinciden con las copias verificadas):
  brayanbc22/VEMP            mapa_base.json.gz            (árbol completo 2025-11-27)
  ManuelAlex18/Buscador-...  Peliculas_6-3-26_index.json  (2026-03-06)
  ManuelAlex18/Buscador-...  Series_3-3-26_index.json     (2026-03-03)

Delta de carpetas (scripts/data/*.gz.b64): diferencia entre el listado.html oficial
guardado el 2026-12-05 (29.977 carpetas válidas) y el árbol de VEMP (29.109 sin
carpetas técnicas). ADD = nuevas carpetas, DEL = carpetas eliminadas.

Uso:  python3 scripts/bake_ci.py
      VWA_LOCAL_SRC=/ruta/con/los/json python3 scripts/bake_ci.py   (sin descargar)
"""
import base64, gzip, io, json, os, re, sys, urllib.request

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO_ROOT, 'assets', 'data')
LOCAL_SRC = os.environ.get('VWA_LOCAL_SRC')  # p.ej. /tmp/idx para pruebas sin red

CHUNK_RAW = 2_000_000
FRESH_DATE = '2026-12-05'

SOURCES = {
    'mapa': ('https://raw.githubusercontent.com/brayanbc22/VEMP/'
             '6b64628b16178c87be3067f4661b7ae0cb1a42e2/mapa_base.json.gz', 'mapa_base.json.gz'),
    'pelis': ('https://raw.githubusercontent.com/ManuelAlex18/Buscador-Visuales/'
              '971de84d2a256416a18cdfb4fa0332fade53b594/Peliculas_6-3-26_index.json', 'Peliculas_6-3-26_index.json'),
    'series': ('https://raw.githubusercontent.com/ManuelAlex18/Buscador-Visuales/'
               '971de84d2a256416a18cdfb4fa0332fade53b594/Series_3-3-26_index.json', 'Series_3-3-26_index.json'),
}

DELTA_DIR = os.path.join(REPO_ROOT, 'scripts', 'data')

EXT_VIDEO = {'mp4','mkv','avi','mpg','mpeg','wmv','mov','flv','webm','m4v','ts','vob','3gp','rmvb'}
EXT_AUDIO = {'mp3','wma','flac','wav','m4a','ogg','aac','opus','mid'}
EXT_BOOK  = {'pdf','epub','mobi','azw3','djvu','doc','docx','odt','rtf','txt'}
EXT_ZIP   = {'zip','rar','7z','tar','gz','bz2','iso'}
EXT_OTHER = {'m3u','url'}
TOP_JUNK  = {'icons','nginxy','Recientes'}

def type_of_file(path):
    base = path.rsplit('/', 1)[-1]
    dot = base.rfind('.')
    ext = base[dot+1:].lower() if dot > 0 and 1 <= len(base)-dot-1 <= 6 else ''
    if ext in EXT_VIDEO: return 'v'
    if ext in EXT_AUDIO: return 'a'
    if ext in EXT_BOOK:  return 'b'
    if ext in EXT_ZIP:   return 'z'
    if ext in EXT_OTHER: return 'o'
    return None

def norm(p):
    p = urllib.parse.unquote(p or '')
    p = p.replace('\\', '/')
    p = re.sub(r'/+', '/', p).strip('/')
    if not p: return None
    for s in p.split('/'):
        if not s or s in ('.', '..') or '\t' in s or '\n' in s or '\r' in s or '\x00' in s:
            return None
    return p

def fetch(url, name):
    if LOCAL_SRC:
        aliases = {
            'mapa_base.json.gz': ['mapa_base.json.gz'],
            'Peliculas_6-3-26_index.json': ['Peliculas_6-3-26_index.json', 'pelis_2026.json'],
            'Series_3-3-26_index.json': ['Series_3-3-26_index.json', 'series_2026.json'],
        }
        for cand in aliases.get(name, [name]):
            local = os.path.join(LOCAL_SRC, cand)
            if os.path.exists(local):
                print(f'[local] {cand}')
                with open(local, 'rb') as f:
                    return f.read()
        raise FileNotFoundError(f'{name} no esta en {LOCAL_SRC}')
    print(f'[descarga] {url}')
    req = urllib.request.Request(url, headers={'User-Agent': 'visuales-web-app-ci'})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()

def load_delta(fname):
    """Lee scripts/data/<fname>.b64 (base64 de un .gz con un JSON array de rutas)."""
    with open(os.path.join(DELTA_DIR, fname + '.b64'), 'r') as f:
        raw = base64.b64decode(f.read().strip())
    return json.loads(gzip.decompress(raw).decode('utf-8'))

def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.startswith('vx-index-'):
            os.remove(os.path.join(OUT, f))

    # 1) fuentes
    mapa_raw = fetch(*SOURCES['mapa'])
    vemp = json.loads(gzip.decompress(mapa_raw).decode('utf-8'))
    mapa_raw = None
    pelis = json.loads(fetch(*SOURCES['pelis']).decode('utf-8'))
    series = json.loads(fetch(*SOURCES['series']).decode('utf-8'))

    # 2) carpetas: VEMP sin carpetas tecnicas + delta del listado oficial
    vdirs = set()
    for e in vemp['entries']:
        if e.get('isDirectory'):
            p = norm(e['path'])
            if p and p.split('/', 1)[0] not in TOP_JUNK:
                vdirs.add(p)
    add = set(load_delta('fresh_add.json.gz'))
    dele = set(load_delta('fresh_del.json.gz'))
    fresh = (vdirs - dele) | add
    print(f'Carpetas: VEMP {len(vdirs)} + delta (+{len(add)} / -{len(dele)}) = {len(fresh)}')

    # 3) archivos: VEMP + 2026, solo con carpeta contenedora actual y extension util
    files = {}
    n_v = 0
    for e in vemp['entries']:
        if e.get('isDirectory'):
            continue
        p = norm(e['path'])
        if not p or p in fresh: continue
        if '/' not in p or p.split('/', 1)[0] in TOP_JUNK: continue
        if p.rsplit('/', 1)[0] not in fresh: continue
        t = type_of_file(p)
        if not t: continue
        files[p] = t; n_v += 1
    print('Archivos VEMP validos:', n_v)

    for bv, root in ((pelis, 'Peliculas'), (series, 'Series')):
        n = 0
        for it in bv.get('items', []):
            rel = it.get('path', '')
            if not rel or it.get('type') == 'folder':
                continue
            p = norm(f'{root}/{rel}')
            if not p or p in fresh: continue
            if p.rsplit('/', 1)[0] not in fresh: continue
            t = type_of_file(p)
            if not t: continue
            files[p] = t; n += 1
        print(f'Archivos {root} 2026 validos: {n}')

    # 4) TSV ordenado y troceado
    lines = [f'{p}\td' for p in sorted(fresh)] + [f'{p}\t{t}' for p, t in sorted(files.items())]
    lines.sort()
    import collections
    cnt = collections.Counter(l.rsplit('\t', 1)[1] for l in lines)
    print('Total lineas:', len(lines), dict(cnt))

    nch = 0; chunk = []; size = 0
    for ln in lines:
        chunk.append(ln); size += len(ln) + 1
        if size >= CHUNK_RAW:
            open(f'{OUT}/vx-index-{nch:02d}.txt', 'w').write('\n'.join(chunk) + '\n')
            nch += 1; chunk = []; size = 0
    if chunk:
        open(f'{OUT}/vx-index-{nch:02d}.txt', 'w').write('\n'.join(chunk) + '\n')
        nch += 1
    total = sum(os.path.getsize(f'{OUT}/vx-index-{i:02d}.txt') for i in range(nch))

    cat = collections.Counter(l.rsplit('\t', 1)[0].split('/', 1)[0] for l in lines)
    meta = {
        'generated': FRESH_DATE,
        'dirsDate': FRESH_DATE,
        'filesDate': {'vemp': '2025-11-27', 'peliculasSeries': '2026-03-06'},
        'chunks': nch, 'entries': len(lines),
        'types': dict(cnt), 'bytes': total,
        'topCategories': dict(cat.most_common(30)),
    }
    with open(os.path.join(OUT, 'meta.json'), 'w') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)

    print(f'Partes: {nch} · {total/1e6:.1f} MB')
    if len(fresh) != 29977 or len(lines) != 261924:
        print(f'AVISO: conteo esperado era dirs=29977 entries=261924; obtenido dirs={len(fresh)} entries={len(lines)}')
    else:
        print('Conteo OK (coincide con la verificacion local)')
    print('Listo.')

if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bake_index.py — Genera el índice estático de visuales.uclv.cu para Visuales Web App.

Entradas (en /tmp/idx):
  fresh_dirs.json  — carpetas actuales del sitio (29.994, extraídas del listado.html
                     que el usuario guardó hoy, 2026-12-05, con nombres exactos)
  mapa_base.json   — archivos del árbol completo (brayanbc22/VEMP, 2025-11-27)
  pelis_2026.json  — archivos de Peliculas (ManuelAlex18/Buscador-Visuales, 2026-03-06)
  series_2026.json — archivos de Series  (ManuelAlex18/Buscador-Visuales, 2026-03-03)

Reglas:
  · Carpetas: SOLO las del árbol fresco (fuente de verdad de la estructura actual).
  · Archivos: unión VEMP + 2026, filtrados por extensión útil y conservando solo
    aquellos cuya carpeta contenedora existe hoy. Los archivos de carpetas nuevas
    (creadas después de esas fechas) no están en el índice; la app enlaza igual a
    la carpeta en el sitio original.

Salida en assets/data/: vx-index-NN.txt (TSV ruta<TAB>tipo) + meta.json
Tipo: d=carpeta v=video a=audio b=documento z=comprimido o=otro-útil
"""
import json, os, re, collections, urllib.parse

IDX = '/tmp/idx'
OUT = '/home/z/my-project/download/VISUALES-WEB-APP/assets/data'
CHUNK_RAW = 2_000_000
FRESH_DATE = '2026-12-05'

EXT_VIDEO = {'mp4','mkv','avi','mpg','mpeg','wmv','mov','flv','webm','m4v','ts','vob','3gp','rmvb'}
EXT_AUDIO = {'mp3','wma','flac','wav','m4a','ogg','aac','opus','mid'}
EXT_BOOK  = {'pdf','epub','mobi','azw3','djvu','doc','docx','odt','rtf','txt'}
EXT_ZIP   = {'zip','rar','7z','tar','gz','bz2','iso'}
EXT_OTHER = {'m3u','url'}
TOP_JUNK  = {'icons','nginxy','Recientes'}
ROOT_JUNK = {'listado.html','listado.txt','master.zip','REDES_SOCIALES.txt','Index of _'}

def type_of_file(path):
    base = path.rsplit('/',1)[-1]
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
    p = p.replace('\\','/')
    p = re.sub(r'/+','/',p).strip('/')
    if not p: return None
    for s in p.split('/'):
        if not s or s in ('.','..') or '\t' in s or '\n' in s or '\r' in s or '\x00' in s:
            return None
    return p

def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.startswith('vx-index-'): os.remove(os.path.join(OUT, f))

    fresh = set()
    for p in json.load(open(f'{IDX}/fresh_dirs.json')):
        p = norm(p)
        if p and p.split('/',1)[0] not in TOP_JUNK:
            fresh.add(p)
    print('Carpetas frescas (sin tecnicas):', len(fresh))

    files = {}   # path -> type ; el 2026 pisa al VEMP
    added_v = added_b = 0
    with open(f'{IDX}/mapa_base.json') as f:
        vemp = json.load(f)
    for e in vemp['entries']:
        if e.get('isDirectory'): continue
        p = norm(e['path'])
        if not p or p in fresh: continue
        if '/' not in p or p.split('/',1)[0] in TOP_JUNK: continue
        parent = p.rsplit('/',1)[0]
        if parent not in fresh: continue
        t = type_of_file(p)
        if not t: continue
        files[p] = t; added_v += 1
    print('Archivos VEMP validos:', added_v)

    for fname, root in (('pelis_2026.json','Peliculas'), ('series_2026.json','Series')):
        bv = json.load(open(f'{IDX}/{fname}'))
        n = 0
        for it in bv.get('items', []):
            rel = it.get('path','')
            if not rel or it.get('type') == 'folder': continue
            p = norm(f'{root}/{rel}')
            if not p or p in fresh: continue
            parent = p.rsplit('/',1)[0]
            if parent not in fresh: continue
            t = type_of_file(p)
            if not t: continue
            files[p] = t; n += 1
        print(f'Archivos {root} 2026 validos: {n}')

    lines = [f'{p}\td' for p in sorted(fresh)] + [f'{p}\t{t}' for p, t in sorted(files.items())]
    lines.sort()
    cnt = collections.Counter(l.rsplit('\t',1)[1] for l in lines)
    print('Total lineas:', len(lines), dict(cnt))

    nch = 0; chunk = []; size = 0
    for ln in lines:
        chunk.append(ln); size += len(ln)+1
        if size >= CHUNK_RAW:
            open(f'{OUT}/vx-index-{nch:02d}.txt','w').write('\n'.join(chunk)+'\n')
            nch += 1; chunk=[]; size=0
    if chunk:
        open(f'{OUT}/vx-index-{nch:02d}.txt','w').write('\n'.join(chunk)+'\n')
        nch += 1
    total = sum(os.path.getsize(f'{OUT}/vx-index-{i:02d}.txt') for i in range(nch))
    cat = collections.Counter(l.rsplit('\t',1)[0].split('/',1)[0] for l in lines)
    meta = {
        'generated': FRESH_DATE,
        'dirsDate': FRESH_DATE,
        'filesDate': {'vemp': '2025-11-27', 'peliculasSeries': '2026-03-06'},
        'chunks': nch, 'entries': len(lines),
        'types': dict(cnt), 'bytes': total,
        'topCategories': dict(cat.most_common(30)),
    }
    json.dump(meta, open(f'{OUT}/meta.json','w'), ensure_ascii=False, indent=1)
    print(f'Partes: {nch} · {total/1e6:.1f} MB')
    print(json.dumps(meta['topCategories'], ensure_ascii=False, indent=0))

if __name__ == '__main__':
    main()

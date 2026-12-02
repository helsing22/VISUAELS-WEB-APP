/* Motor de peticiones: busca el contenido del sitio usando la primera
   estrategia que funcione.

   1. Modo local     -> /vx/... servido por server.py (mismo origen, sin CORS)
   2. Directo        -> fetch directo (solo si el sitio envia cabeceras CORS)
   3. Proxies publicos -> AllOrigins, corsproxy.io, CodeTabs, workers
   4. Proxy personalizado -> plantilla definida en Ajustes (con {url})

   Detecta y clasifica errores: CORS/red, geo-bloqueo (oops.uclv.edu.cu),
   respuestas truncadas de proxies, etc. */

import { SITE, PROXIES } from './config.js';
import { getSettings } from './store.js';

export const ERR = {
  NETWORK: 'network',
  GEOBLOCK: 'geoblock',
  BADRESPONSE: 'badresponse',
  TIMEOUT: 'timeout',
  ALLFAILED: 'allfailed',
};

const UA_HINT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125 Safari/537.36';

/* ---------- deteccion de contenido invalido ---------- */

function isOops(text, finalUrl) {
  if (finalUrl && finalUrl.includes('oops.uclv')) return true;
  if (!text) return false;
  return text.includes('url-not-available') || /Index of \/.*oops/.test(text.slice(0, 400));
}

function isProxyError(text) {
  if (!text) return false;
  const head = text.slice(0, 2000);
  return /Error code (520|522|1027)/.test(head)
    || head.includes('Web server is returning an unknown error')
    || head.includes('Html Convert Error')
    || head.includes('error check your api query')
    || /temporarily rate limited/.test(head);
}

function validBody(text) {
  return text && text.length > 120 && (text.includes('<a') || text.includes('<table') || text.includes('Index of'));
}

/* ---------- estrategias ---------- */

let localOk = null; // null = desconocido

export async function detectLocalMode(signal) {
  if (localOk !== null) return localOk;
  try {
    const res = await fetch('/vx/', { signal, headers: { 'X-Requested-With': 'vxwa' } });
    if (!res.ok) { localOk = false; return localOk; }
    const text = await res.text();
    localOk = text.includes('Index of') && !isOops(text, res.url);
  } catch {
    localOk = false;
  }
  return localOk;
}

export function localModeActive() { return localOk === true; }

function buildTarget(path, settings) {
  const base = settings.baseUrl ? settings.baseUrl.replace(/\/?$/, '/') : SITE;
  return base + path;
}

async function attempt(url, { timeout = 25000, signal } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), timeout);
  const onOuter = () => ctl.abort('cancelled');
  if (signal) signal.addEventListener('abort', onOuter);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: { 'Accept': 'text/html,*/*' },
    });
    const finalUrl = res.url || '';
    if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { kind: ERR.NETWORK });
    const text = await res.text();
    if (isOops(text, finalUrl)) throw Object.assign(new Error('Geo-bloqueo'), { kind: ERR.GEOBLOCK });
    if (isProxyError(text)) throw Object.assign(new Error('Error del proxy'), { kind: ERR.BADRESPONSE });
    if (!validBody(text)) throw Object.assign(new Error('Respuesta invalida'), { kind: ERR.BADRESPONSE });
    return { text, finalUrl };
  } catch (e) {
    if (e.kind) throw e;
    if (e.name === 'AbortError') throw Object.assign(new Error('Timeout'), { kind: ERR.TIMEOUT });
    throw Object.assign(new Error(e.message || 'Fallo de red/CORS'), { kind: ERR.NETWORK });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuter);
  }
}

function strategyList() {
  const s = getSettings();
  const strategies = [];

  if (localOk) {
    strategies.push({ id: 'local', label: 'Servidor local (/vx/)', build: (u) => '/vx/' + u.replace(/^https?:\/\/[^/]+\//, '') });
  }

  if (s.proxyMode === 'direct') return [{ id: 'direct', label: 'Directo', build: (u) => u }];

  if (s.proxyMode === 'auto' || s.proxyMode === 'direct') {
    strategies.push({ id: 'direct', label: 'Directo (sin proxy)', build: (u) => u });
    strategies.push(...PROXIES);
  } else {
    const chosen = PROXIES.find((p) => p.id === s.proxyMode);
    if (chosen) strategies.push(chosen);
  }

  if (s.customProxy && s.customProxy.includes('{url}')) {
    strategies.push({ id: 'custom', label: 'Proxy personalizado', build: (u) => s.customProxy.replace('{url}', encodeURIComponent(u)) });
  }

  return strategies;
}

/* Peticion principal de paginas HTML del sitio */
export async function fetchPage(path, { signal, timeout = 25000 } = {}) {
  await detectLocalMode(signal);
  const target = buildTarget(path, getSettings());
  const strategies = strategyList();
  const attempts = [];

  for (const st of strategies) {
    const url = st.build(target);
    try {
      const { text } = await attempt(url, { timeout, signal });
      return { text, via: st.label };
    } catch (e) {
      attempts.push(st.label + ': ' + e.message);
      // Si el usuario cancelo (cambio de vista), abortar todo
      if (signal && signal.aborted) throw Object.assign(new Error('Cancelado'), { kind: 'cancelled' });
    }
  }

  const err = new Error('No se pudo obtener el contenido del sitio');
  err.kind = ERR.ALLFAILED;
  err.attempts = attempts;
  throw err;
}

/* Descarga con progreso (para el listado.html completo) */
export async function fetchWithProgress(path, onProgress, { signal, timeout = 150000 } = {}) {
  await detectLocalMode(signal);
  const target = buildTarget(path, getSettings());
  const strategies = strategyList();
  const attempts = [];

  for (const st of strategies) {
    const url = st.build(target);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort('timeout'), timeout);
    try {
      const res = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const finalUrl = res.url || '';

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let loaded = 0;
        const total = parseInt(res.headers.get('content-length') || '0', 10);
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          loaded += value.length;
          if (onProgress) onProgress(total ? { loaded, total, pct: Math.min(100, loaded / total * 100) } : { loaded, total: 0, pct: 0 });
        }
        const text = dec.decode(concat(chunks));
        if (isOops(text, finalUrl)) throw Object.assign(new Error('Geo-bloqueo'), { kind: ERR.GEOBLOCK });
        if (isProxyError(text)) throw Object.assign(new Error('Error del proxy'), { kind: ERR.BADRESPONSE });
        if (text.length < 500) throw Object.assign(new Error('Respuesta incompleta'), { kind: ERR.BADRESPONSE });
        return { text, via: st.label };
      }

      const text = await res.text();
      if (isOops(text, finalUrl)) throw Object.assign(new Error('Geo-bloqueo'), { kind: ERR.GEOBLOCK });
      if (isProxyError(text)) throw Object.assign(new Error('Error del proxy'), { kind: ERR.BADRESPONSE });
      return { text, via: st.label };
    } catch (e) {
      attempts.push(st.label + ': ' + e.message);
      if (signal && signal.aborted) throw Object.assign(new Error('Cancelado'), { kind: 'cancelled' });
    } finally {
      clearTimeout(timer);
    }
  }

  const err = new Error('No se pudo descargar el listado');
  err.kind = ERR.ALLFAILED;
  err.attempts = attempts;
  throw err;
}

function concat(chunks) {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

/* URL de descarga que abre una peticion via proxy elegido (fallback para descargas) */
export function proxiedFileUrl(fileUrl, proxyId) {
  const p = PROXIES.find((x) => x.id === proxyId);
  return p ? p.build(fileUrl) : fileUrl;
}

/* Diagnostico: prueba cada via disponible contra una ruta pequena */
export async function testStrategies(path = 'Recientes/') {
  await detectLocalMode();
  const target = buildTarget(path, getSettings());
  const results = [];
  for (const st of strategyList()) {
    const t0 = performance.now();
    try {
      await attempt(st.build(target), { timeout: 15000 });
      results.push({ label: st.label, ok: true, ms: Math.round(performance.now() - t0), msg: 'Contenido recibido correctamente' });
    } catch (e) {
      results.push({ label: st.label, ok: false, ms: Math.round(performance.now() - t0), msg: e.message });
    }
  }
  return results;
}

export { UA_HINT };

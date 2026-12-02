/* Motor de peticiones: busca el contenido del sitio usando la primera
   estrategia que funcione.

   0. Deteccion de zona -> America/Havana = Cuba: ordena las vias segun donde
      este el usuario y prueba la red (probe) para explicar los errores.
   1. Modo local      -> /vx/... servido por server.py (mismo origen, sin CORS)
   2. Directo         -> fetch directo (solo si el sitio envia cabeceras CORS)
   3. Proxies publicos -> AllOrigins, corsproxy.io, CodeTabs, workers
   4. Proxy personalizado -> plantilla definida en Ajustes (con {url})

   En Cuba el directo va primero: las IPs cubanas no sufren geo-bloqueo y los
   proxies publicos (que viven fuera de la isla) casi siempre quedan
   bloqueados. Desde fuera, los proxies van primero porque el directo recibe
   el geo-bloqueo (redirige a oops.uclv.edu.cu). */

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

/* ---------- deteccion de zona (Cuba / exterior) ----------

   Cuba usa la zona horaria America/Havana, asi que el reloj del equipo delata
   si el usuario esta en la isla. Con eso se ordenan las vias de conexion y se
   explican mejor los errores. Se puede anular con el ajuste "zoneOverride"
   (Ajustes) o con parametros en la URL: ?zone=cuba | ?zone=world | ?tz=... */

let zoneCache = null;

export function getZoneInfo() {
  if (zoneCache) return zoneCache;
  const s = getSettings();

  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { tz = ''; }
  let offsetMin = 0;
  try { offsetMin = -new Date().getTimezoneOffset(); } catch { offsetMin = 0; }

  let paramZone = '';
  let paramTz = '';
  try {
    const q = new URLSearchParams(location.search);
    paramZone = (q.get('zone') || '').toLowerCase();
    paramTz = q.get('tz') || '';
  } catch { /* sin URLSearchParams */ }
  if (paramTz) tz = paramTz;

  let zone;
  let source;
  if (s.zoneOverride === 'cuba' || paramZone === 'cuba') { zone = 'cuba'; source = 'seleccion manual'; }
  else if (s.zoneOverride === 'world' || paramZone === 'world') { zone = 'world'; source = 'seleccion manual'; }
  else if (tz === 'America/Havana') { zone = 'cuba'; source = 'zona horaria America/Havana'; }
  else if (!tz || /^(UTC|Etc\/UTC|Etc\/GMT)$/i.test(tz)) { zone = 'unknown'; source = 'el equipo no reporta una zona horaria fiable'; }
  else { zone = 'world'; source = 'zona horaria ' + tz; }

  zoneCache = { zone, tz, offsetMin, source, override: s.zoneOverride || 'auto' };
  return zoneCache;
}

export function resetZoneCache() { zoneCache = null; }

export function zoneLabel(zone) {
  return { cuba: 'Cuba', world: 'Fuera de Cuba', unknown: 'Sin determinar' }[zone] || zone;
}

export function utcLabel(offsetMin) {
  const h = offsetMin / 60;
  return 'UTC' + (h >= 0 ? '+' : '') + h;
}

/* ---------- prueba de red (probe) ----------

   1. Lectura directa valida                                -> direct_ok
   2. Respuesta legible con geo-bloqueo                     -> geoblock
   3. La red alcanza el sitio pero el navegador no puede
      leerla (sin CORS; respuesta opaca en modo no-cors)    -> net_only
   4. La red no llega al sitio                              -> unreachable

   Se guarda en localStorage unos 10 minutos para no gastar datos. */

const PROBE_KEY = 'vxwa_probe_v1';
const PROBE_TTL = 10 * 60 * 1000;
let probeResult = null;
let probeInFlight = null;

export function probeStatus() { return probeResult ? probeResult.status : 'unknown'; }
export function probeDetailText() { return probeResult ? probeResult.detail : 'sin probar todavia'; }

function persistProbe(res) {
  try { localStorage.setItem(PROBE_KEY, JSON.stringify(res)); } catch { /* noop */ }
}

function restoreProbe() {
  try {
    const raw = localStorage.getItem(PROBE_KEY);
    if (!raw) return;
    const res = JSON.parse(raw);
    if (res && res.status && res.ts && Date.now() - res.ts < PROBE_TTL) probeResult = res;
  } catch { /* noop */ }
}

/* Respuesta opaca: no se puede leer, pero saber si llego dice si la red
   alcanza el sitio aunque el navegador no pueda mostrar el contenido. */
async function noCorsProbe(timeout = 9000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), timeout);
  try {
    await fetch(buildTarget('Recientes/', getSettings()), {
      mode: 'no-cors', cache: 'no-store', redirect: 'follow', signal: ctl.signal,
    });
    return true;
  } catch { return false; }
  finally { clearTimeout(timer); }
}

export async function probeNetwork({ fresh = false } = {}) {
  if (!fresh && probeResult && Date.now() - probeResult.ts < PROBE_TTL) return probeResult;
  if (probeInFlight) return probeInFlight;

  probeInFlight = (async () => {
    const t0 = performance.now();
    let res;
    try {
      await attempt(buildTarget('Recientes/', getSettings()), { timeout: 12000 });
      res = { status: 'direct_ok', detail: 'el navegador lee el sitio directamente, sin barreras' };
    } catch (e) {
      if (e.kind === ERR.GEOBLOCK) {
        res = { status: 'geoblock', detail: 'el sitio respondio con geo-bloqueo (IP exterior)' };
      } else if (e.kind === ERR.BADRESPONSE) {
        res = { status: 'net_only', detail: 'la red llega al sitio, pero la respuesta llega corrupta o filtrada' };
      } else {
        const net = await noCorsProbe();
        res = net
          ? { status: 'net_only', detail: 'la red SI alcanza el sitio, pero el navegador bloquea la lectura directa (CORS)' }
          : { status: 'unreachable', detail: 'la red no llega al sitio (servidor caido, congestion o bloqueo de la red)' };
      }
    }
    res.ms = Math.round(performance.now() - t0);
    res.ts = Date.now();
    probeResult = res;
    persistProbe(res);
    return res;
  })();

  const out = await probeInFlight;
  probeInFlight = null;
  return out;
}

restoreProbe();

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
  const z = getZoneInfo();
  const strategies = [];

  const custom = (s.customProxy && s.customProxy.includes('{url}'))
    ? { id: 'custom', label: 'Proxy personalizado', build: (u) => s.customProxy.replace('{url}', encodeURIComponent(u)), timeout: 20000 }
    : null;

  if (localOk) {
    strategies.push({ id: 'local', label: 'Servidor local (/vx/)', build: (u) => '/vx/' + u.replace(/^https?:\/\/[^/]+\//, ''), timeout: 60000 });
  }

  if (s.proxyMode === 'direct') {
    return [{ id: 'direct', label: 'Directo (sin proxy)', build: (u) => u }];
  }

  const direct = { id: 'direct', label: 'Directo (sin proxy)', build: (u) => u, timeout: z.zone === 'cuba' ? 40000 : 25000 };
  const corto = (p) => ({ ...p, timeout: 15000 });

  if (s.proxyMode === 'auto') {
    if (z.zone === 'cuba' || z.zone === 'unknown') {
      // Cuba (o reloj sin zona fiable): el directo es la via natural y la unica
      // que funciona de verdad en la isla. Los proxies publicos estan fuera de
      // Cuba y el geo-bloqueo los derriba: si la prueba de red ya lo demostro,
      // ni se intentan (ahorra tiempo y datos).
      strategies.push(direct);
      if (custom) strategies.push(custom);
      const probeContraProxies = probeStatus() === 'net_only' || probeStatus() === 'unreachable';
      if (!(probeContraProxies && !s.baseUrl)) {
        strategies.push(...PROXIES.map(corto));
      }
    } else {
      // Exterior: el directo casi seguro recibe el geo-bloqueo, proxies primero.
      strategies.push(...PROXIES.map(corto));
      if (custom) strategies.push(custom);
      strategies.push(direct);
    }
  } else {
    const chosen = PROXIES.find((p) => p.id === s.proxyMode);
    if (chosen) strategies.push(corto(chosen));
    if (custom) strategies.push(custom);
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
      const { text } = await attempt(url, { timeout: st.timeout || timeout, signal });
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
    const timer = setTimeout(() => ctl.abort('timeout'), st.timeout || timeout);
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
      await attempt(st.build(target), { timeout: st.timeout || 15000 });
      results.push({ label: st.label, ok: true, ms: Math.round(performance.now() - t0), msg: 'Contenido recibido correctamente' });
    } catch (e) {
      results.push({ label: st.label, ok: false, ms: Math.round(performance.now() - t0), msg: e.message });
    }
  }
  return results;
}

export { UA_HINT };

/**
 * Frontend render telemetry. The renderer hands over one stats object per frame; this module
 * aggregates ~5 s windows, keeps the last records in memory (window.__ttPerf), and POSTs each
 * window to the host (`/telemetry`), which appends it to .host/telemetry.ndjson.
 * Overdraw = device pixels written by cached chunk draws / screen pixels (per frame).
 * Painted = opaque pixels among those writes (the exact-paint cost).
 */
const ENDPOINT = '/telemetry';
const FLUSH_MS = 5000;
const RING = 120;
const MAX_GAP_MS = 1000;
const MAX_BACKOFF_MS = 300000;
let backoffMs = 0;
let backoffUntil = 0;

const ring = [];
let win = null;
/** name -> () => object; extra data merged into every record (e.g. the simulation worker pool). */
const sources = new Map();
let sessionSent = false;

function fresh(now) {
  return { since: now, frames: 0, frameMs: 0, maxFrameMs: 0, screenPx: 0, zoom: 0,
    gN: 0, gPx: 0, gOp: 0, gBuilt: 0, gMs: 0, oN: 0, oPx: 0, oOp: 0, oBuilt: 0, oMs: 0, oBuildMs: 0, oTilesMs: 0, gPending: 0, oBandsMs: 0, oMissing: 0,
    ph: {}, lc: {}, gapMs: 0, lastEnd: 0 };
}

function summarise(w, now) {
  const f = Math.max(1, w.frames);
  const sp = Math.max(1, w.screenPx) * f;
  return {
    t: new Date().toISOString(), windowS: +((now - w.since) / 1000).toFixed(2),
    frames: w.frames, fps: +(w.frames / Math.max(0.001, (now - w.since) / 1000)).toFixed(1),
    frameMsAvg: +(w.frameMs / f).toFixed(2), frameMsMax: +w.maxFrameMs.toFixed(1),
    zoom: +w.zoom.toFixed(2), screenPx: w.screenPx,
    renderScale: w.renderScale ?? null, renderDpr: w.renderDpr != null ? +w.renderDpr.toFixed(2) : null,
    groundDrawsAvg: +(w.gN / f).toFixed(1), objDrawsAvg: +(w.oN / f).toFixed(1),
    overdrawGround: +(w.gPx / sp).toFixed(2), overdrawObj: +(w.oPx / sp).toFixed(2),
    overdrawTotal: +((w.gPx + w.oPx) / sp).toFixed(2),
    paintedTotal: +((w.gOp + w.oOp) / f / Math.max(1, w.screenPx)).toFixed(2),
    chunkBuilds: w.gBuilt + w.oBuilt, groundBuildMsAvg: +(w.gMs / f).toFixed(2),
    objBuildMs: +w.oBuildMs.toFixed(1), objBuilds: w.oBuilt, objBuildTilesMs: +w.oTilesMs.toFixed(1), objBuildBandsMs: +w.oBandsMs.toFixed(1),
    groundPendingAvg: +(w.gPending / f).toFixed(1),
    objMissingChunksAvg: +(w.oMissing / f).toFixed(1), objDrawMsAvg: +(w.oMs / f).toFixed(2),
    // average ms per render phase, and main-thread time outside render (sim, UI, GC, workers' replies)
    phasesMsAvg: Object.fromEntries(Object.entries(w.ph).map(([k, v]) => [k, +(v / f).toFixed(1)])),
    loopCountsAvg: Object.fromEntries(Object.entries(w.lc).map(([k, v]) => [k, +(v / f).toFixed(1)])),
    outsideRenderMsAvg: +(w.gapMs / f).toFixed(1),
    ua: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : null,
    dpr: typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1,
  };
}

/** Collect extra data from each registered source; a failing source is reported, never thrown. */
function sourceData() {
  const out = {};
  for (const [name, fn] of sources) {
    try { out[name] = fn(); } catch (e) { out[name] = { error: String(e && e.message || e) }; }
  }
  return out;
}

function noteSendFailure() {
  backoffMs = backoffMs ? Math.min(MAX_BACKOFF_MS, backoffMs * 2) : 10000;
  backoffUntil = Date.now() + backoffMs;
}
function noteSendSuccess() {
  backoffMs = 0;
  backoffUntil = 0;
}

/** Send one record. sendBeacon survives page hide and works in Firefox; fetch is the fallback. */
function send(rec) {
  try {
    if (Date.now() < backoffUntil) return;
    const body = JSON.stringify(rec);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) {
        noteSendSuccess();
        return;
      }
    }
    if (typeof fetch === 'function') {
      fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
        .then((res) => { if (res && res.ok === false) noteSendFailure(); else noteSendSuccess(); })
        .catch(() => { noteSendFailure(); });
    } else {
      noteSendFailure();
    }
  } catch {
    noteSendFailure();
  }
}

function flush(now) {
  if (!win || win.frames === 0) return;
  const rec = { ...summarise(win, now), ...sourceData() };
  ring.push(rec); if (ring.length > RING) ring.shift();
  win = fresh(now);
  send(rec);
}

/** One record per page load, sent without waiting for frames: proves the browser reached the host. */
/** What draws the canvas here: WebGL renderer string (llvmpipe / SwiftShader / softpipe = no GPU) and a
 *  measured full-screen 2D fill time at the device resolution. */
function graphicsProbe() {
  const out = { webglRenderer: null, webglVendor: null, fillMsPerFrame: null, fillPx: null };
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      out.webglRenderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      out.webglVendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
    }
  } catch { /* no WebGL */ }
  try {
    const dpr = window.devicePixelRatio || 1;
    const c = document.createElement('canvas');
    c.width = Math.round(window.innerWidth * dpr); c.height = Math.round(window.innerHeight * dpr);
    const g = c.getContext('2d');
    const src = document.createElement('canvas'); src.width = 512; src.height = 512;
    const sg = src.getContext('2d'); sg.fillStyle = 'rgba(80,140,60,0.7)'; sg.fillRect(0, 0, 512, 512);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) { g.fillStyle = i & 1 ? '#123' : '#321'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); }
    g.getImageData(0, 0, 1, 1); // flush
    out.fillMsPerFrame = +((performance.now() - t0) / 5).toFixed(1);
    out.fillPx = c.width * c.height;
    c.width = 0; src.width = 0;
  } catch { /* ignore */ }
  return out;
}

function sendSession() {
  if (sessionSent) return;
  sessionSent = true;
  send({ event: 'session', graphics: graphicsProbe(), t: new Date().toISOString(), ua: navigator.userAgent.slice(0, 160),
    viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio || 1, ...sourceData() });
}

/**
 * Register extra data for every record, e.g. addTelemetrySource('simPool', () => pool.getStats()).
 * @param {string} name
 * @param {() => any} fn
 */
export function addTelemetrySource(name, fn) { sources.set(name, fn); }

/**
 * Record one rendered frame.
 * @param {object} s renderer.perfFrame: {screenPx, zoom, ground:{n,px,op,built,ms}, obj:{n,px,op,built,ms,buildMs}}
 * @param {number} frameMs wall time of renderer.render()
 */
export function recordFrame(s, frameMs) {
  const now = performance.now();
  if (!win) win = fresh(now);
  win.frames++; win.frameMs += frameMs; win.maxFrameMs = Math.max(win.maxFrameMs, frameMs);
  if (s.phases) for (const k in s.phases) win.ph[k] = (win.ph[k] || 0) + s.phases[k];
  if (s.loopCounts) for (const k in s.loopCounts) win.lc[k] = (win.lc[k] || 0) + s.loopCounts[k];
  const start = now - frameMs; if (win.lastEnd) win.gapMs += Math.min(MAX_GAP_MS, Math.max(0, start - win.lastEnd)); win.lastEnd = now;
  win.screenPx = s.screenPx; win.zoom = s.zoom;
  if (s.renderScale !== undefined) { win.renderScale = s.renderScale; win.renderDpr = s.dpr; }
  const g = s.ground || {}, o = s.obj || {};
  win.gPending += g.pending || 0;
  win.gN += g.n || 0; win.gPx += g.px || 0; win.gOp += g.op || 0; win.gBuilt += g.built || 0; win.gMs += g.ms || 0;
  win.oN += o.n || 0; win.oPx += o.px || 0; win.oOp += o.op || 0; win.oBuilt += o.built || 0; win.oMs += o.ms || 0;
  win.oBuildMs += o.buildMs || 0; win.oTilesMs += o.tilesMs || 0; win.oBandsMs += o.bandsMs || 0; win.oMissing += o.missing || 0;
  if (now - win.since >= FLUSH_MS) flush(now);
}

/** Report an error to the host right away (render errors, uncaught exceptions). */
export function reportError(err, where = 'frame') {
  send({ event: 'error', where, t: new Date().toISOString(), message: String(err && err.message || err).slice(0, 300),
    stack: String(err && err.stack || '').split('\n').slice(0, 6).join('\n') });
}

/** Force-send the current window (used by tests and the console). */
export function flushNow() { flush(performance.now()); }

if (typeof window !== 'undefined') {
  window.__ttPerf = {
    last: () => ring[ring.length - 1] || null,
    records: () => ring.slice(),
    flush: flushNow,
    enabled: true,
  };
  window.addEventListener('pagehide', () => flushNow());
  window.addEventListener('error', (e) => reportError(e.error || e.message, 'window'));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'));
  window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
  // Telemetry starts by itself on page load: a session record now, then one window per ~5 s of rendering.
  if (document.readyState === 'complete') sendSession();
  else window.addEventListener('load', sendSession, { once: true });
}

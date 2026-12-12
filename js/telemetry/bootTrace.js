/**
 * TEMPORARY boot tracer for diagnosing the Firefox blank-screen (rAF never fires) issue.
 * Posts stage marks + a setInterval heartbeat (which keeps running even when rAF is stalled)
 * to the server's /telemetry sink as { event: 'trace' } records.
 * URL flag `?diag=<mode>` selects a WebGPU bisection mode (read by webgpuBackend.js / Gpu2DRenderer.js).
 */
const T0 = performance.now();
const params = new URLSearchParams(location.search);
export const DIAG = params.get('diag') || '';
const sid = Math.random().toString(36).slice(2, 8);
const marks = [];
let rafCount = 0;
let renderCalls = 0;
let beats = 0;

function post(rec) {
  try {
    const body = JSON.stringify({ event: 'trace', sid, diag: DIAG, ...rec });
    if (!navigator.sendBeacon?.('/telemetry', new Blob([body], { type: 'application/json' }))) {
      fetch('/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }
  } catch { /* ignore */ }
}

/** Record a boot stage (also logged to the console). */
export function trace(stage, data) {
  const ms = Math.round(performance.now() - T0);
  marks.push(`${ms}:${stage}`);
  console.info(`[trace +${ms}ms] ${stage}`, data ?? '');
  post({ kind: 'mark', stage, ms, data: data ?? null });
}

export function traceRender() { renderCalls++; }

globalThis.__ttTrace = trace;
globalThis.__ttTraceRender = traceRender;
globalThis.__ttDiag = DIAG;

const rafTick = () => { rafCount++; requestAnimationFrame(rafTick); };
requestAnimationFrame(rafTick);

window.addEventListener('error', (e) => trace('window.error', String(e?.message || e)));
window.addEventListener('unhandledrejection', (e) => trace('unhandledrejection', String(e?.reason?.message || e?.reason)));

const iv = setInterval(() => {
  beats++;
  post({
    kind: 'beat', beat: beats, ms: Math.round(performance.now() - T0), rafCount, renderCalls,
    visibility: document.visibilityState, hasFocus: document.hasFocus(), lastMark: marks[marks.length - 1] || null,
    gpuTimes: globalThis.__renderer?.gpuTimes || null,
  });
  if (beats >= 12) clearInterval(iv);
}, 1000);

trace('bootTrace loaded', { ua: navigator.userAgent.slice(0, 120), dpr: devicePixelRatio, vw: innerWidth, vh: innerHeight });

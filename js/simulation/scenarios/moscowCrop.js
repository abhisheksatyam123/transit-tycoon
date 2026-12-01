/**
 * Moscow scenario, core crop: cuts the baked Moscow map to a square around the Kremlin while the
 * project flag `moscowFullMap` is off (js/config/features.js). Pure: the input baked object is never
 * mutated; cropBakedMap returns a new object with the same shape (RLE layers, point lists) and a
 * `crop: {x0,y0,w,h}` record in baked tile coordinates.
 */
import { decodeRLE, encodeRLE } from '../../config/maps/rle.js';

/** Core square (baked tile coordinates, 100 m tiles): 160 x 160 tiles = 16 x 16 km around the Kremlin (249,263). */
export const MOSCOW_CORE = Object.freeze({ x0: 169, y0: 183, w: 160, h: 160 });

/** Baked string layers are RLE of one char per tile; a key counts as a layer when its total length is width*height. */
function rleTotal(s) {
  let n = 0;
  for (const tok of s.split('.')) {
    const count = parseInt(tok.slice(1), 36);
    if (!tok || Number.isNaN(count)) return -1;
    n += count;
  }
  return n;
}

/** @returns {boolean} the RLE string decodes to exactly n chars */
function isLayer(v, n) {
  return typeof v === 'string' && v.length > 0 && rleTotal(v) === n;
}

/** Crop one per-tile string (already decoded) to rect: row-major, `W` tiles per row. */
export function cropTileString(s, W, rect) {
  let out = '';
  for (let y = 0; y < rect.h; y++) {
    const start = (rect.y0 + y) * W + rect.x0;
    out += s.slice(start, start + rect.w);
  }
  return out;
}

const inside = (p, rect) => p.x >= 0 && p.y >= 0 && p.x < rect.w && p.y < rect.h;
const shift = (p, rect) => ({ ...p, x: p.x - rect.x0, y: p.y - rect.y0 });
const deepCopy = (v) => JSON.parse(JSON.stringify(v));

/**
 * Crop a baked map to rect (must lie inside the map).
 * @param {object} baked baked MOSCOW object (or a fixture with the same shape)
 * @param {{x0:number,y0:number,w:number,h:number}} rect
 * @returns {object} new baked object: width/height = rect.w/h, crop = rect
 */
export function cropBakedMap(baked, rect) {
  const W = baked.width, H = baked.height, n = W * H;
  if (!Number.isInteger(rect.x0) || !Number.isInteger(rect.y0) || rect.w < 1 || rect.h < 1
    || rect.x0 < 0 || rect.y0 < 0 || rect.x0 + rect.w > W || rect.y0 + rect.h > H) {
    throw new Error(`cropBakedMap: rect ${JSON.stringify(rect)} outside ${W}x${H} map`);
  }
  const r = { x0: rect.x0, y0: rect.y0, w: rect.w, h: rect.h };
  const out = {};
  for (const [k, v] of Object.entries(baked)) {
    if (isLayer(v, n)) out[k] = encodeRLE(cropTileString(decodeRLE(v), W, r));
    else if (Array.isArray(v) || (v && typeof v === 'object')) out[k] = deepCopy(v);
    else out[k] = v;
  }
  out.width = r.w;
  out.height = r.h;
  // bbox (lat/lon, linear in x and y on the baked grid): approximate crop bounds
  if (baked.bbox) {
    const { s, w, n: north, e } = baked.bbox;
    const lon = (e - w) / W, lat = (north - s) / H;
    out.bbox = {
      s: +(north - (r.y0 + r.h) * lat).toFixed(5),
      w: +(w + r.x0 * lon).toFixed(5),
      n: +(north - r.y0 * lat).toFixed(5),
      e: +(w + (r.x0 + r.w) * lon).toFixed(5),
    };
  }
  // point lists: keep what lies inside, shifted into crop coordinates
  if (Array.isArray(baked.districts)) out.districts = baked.districts.filter((p) => inside(shift(p, r), r)).map((p) => shift(p, r));
  if (Array.isArray(baked.landmarks)) out.landmarks = baked.landmarks.filter((p) => inside(shift(p, r), r)).map((p) => shift(p, r));
  if (Array.isArray(baked.railStations)) out.railStations = baked.railStations.filter((p) => inside(shift(p, r), r)).map((p) => shift(p, r));
  if (Array.isArray(baked.airports)) {
    out.airports = baked.airports
      .filter((a) => inside(shift(a, r), r) && a.x - r.x0 + (a.w || 0) <= r.w && a.y - r.y0 + (a.h || 0) <= r.h)
      .map((a) => ({
        ...shift(a, r),
        runways: (a.runways || []).map((q) => ({ ...q, x1: q.x1 - r.x0, y1: q.y1 - r.y0, x2: q.x2 - r.x0, y2: q.y2 - r.y0 })),
      }));
  }
  if (Array.isArray(baked.metroLines)) {
    out.metroLines = baked.metroLines
      .map((line) => ({ ...deepCopy(line), stations: (line.stations || []).filter((s) => inside(shift(s, r), r)).map((s) => shift(s, r)) }))
      .filter((line) => line.stations.length >= 2);
  }
  out.crop = { ...r };
  return out;
}

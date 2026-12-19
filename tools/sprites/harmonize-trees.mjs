#!/usr/bin/env bun
/**
 * harmonize-trees.mjs - Deterministic palette harmonizer for baked GLB tree atlases.
 *
 * Raw AI/GLB tree textures often ship with neon greens (sat 0.90-1.00) and electric yellows
 * that clash with the muted earthy painterly meadow (#688d3a / #81a447 / #597a36).
 * This script grades foliage and overly bright orange dirt pads into one cohesive atmospheric
 * daylight palette while preserving crisp dark sepia ink outlines, white birch bark, and fruit accents.
 *
 * Usage:
 *   bun tools/sprites/harmonize-trees.mjs [--source-dir <dir>] [--out-dir <dir>] [--sheet <path>] [--dry-run]
 *
 * Always pass raw ungraded PNGs (e.g. from bake-static or git HEAD) via --source-dir when re-tuning
 * so color grading never compounds twice.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';

function parseArgs(argv) {
  const opts = { sourceDir: null, outDir: 'assets/glb/trees', sheet: null, dryRun: false, fromGit: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source-dir') opts.sourceDir = argv[++i];
    else if (a === '--out-dir') opts.outDir = argv[++i];
    else if (a === '--sheet') opts.sheet = argv[++i];
    else if (a === '--from-git') opts.fromGit = true;
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const s = max === 0 ? 0 : d / max;
  const v = max;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, v];
}

function hsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) { r = c; g = x; }
  else if (hh < 120) { r = x; g = c; }
  else if (hh < 180) { g = c; b = x; }
  else if (hh < 240) { g = x; b = c; }
  else if (hh < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [r + m, g + m, b + m];
}

function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Per-species foliage/soil profiles tuned against groundSvg CAMPAIGN_GROUND_COLORS & civTreeArt PAL. */
const DEFAULT_LEAF = { hueShift: -10, huePull: [98, 0.24], satScale: 0.54, satCap: 0.50, valScale: 0.64, valPow: 1.18, valCap: 0.50, tint: [0.18, 0.26, 0.11], tintAmt: 0.22 };
const PROFILES = {
  oak:             { leaf: { hueShift: -12, huePull: [98, 0.28], satScale: 0.54, satCap: 0.48, valScale: 0.62, valPow: 1.20, valCap: 0.48, tint: [0.17, 0.25, 0.11], tintAmt: 0.24 }, barkSat: 0.62, barkVal: 0.66, darkPad: true },
  wild_fruit_tree: { leaf: { hueShift: -12, huePull: [96, 0.28], satScale: 0.52, satCap: 0.48, valScale: 0.60, valPow: 1.20, valCap: 0.47, tint: [0.17, 0.24, 0.10], tintAmt: 0.24 }, barkSat: 0.64, barkVal: 0.68, keepRed: true },
  wild_fig:        { leaf: { hueShift: -4,  huePull: [96, 0.18], satScale: 0.68, satCap: 0.52, valScale: 0.66, valPow: 1.16, valCap: 0.49, tint: [0.18, 0.25, 0.11], tintAmt: 0.20 }, barkSat: 0.70, barkVal: 0.72, keepRed: true },
  pine:            { leaf: { hueShift: 6,   huePull: [126, 0.30], satScale: 0.52, satCap: 0.46, valScale: 0.64, valPow: 1.16, valCap: 0.46, tint: [0.12, 0.21, 0.12], tintAmt: 0.22 }, barkSat: 0.58, barkVal: 0.64, darkPad: true },
  giant_redwood:   { leaf: { hueShift: 10,  huePull: [116, 0.28], satScale: 0.50, satCap: 0.48, valScale: 0.66, valPow: 1.16, valCap: 0.48, tint: [0.15, 0.24, 0.12], tintAmt: 0.20 }, barkSat: 0.58, barkVal: 0.64 },
  birch:           { leaf: { hueShift: 14,  huePull: [84, 0.38], satScale: 0.58, satCap: 0.46, valScale: 0.54, valPow: 1.26, valCap: 0.47, tint: [0.24, 0.30, 0.13], tintAmt: 0.26 }, barkSat: 0.72, barkVal: 0.78 },
  golden_ginkgo:   { gold: { hueTarget: 37, hueMix: 0.88, satScale: 0.62, satCap: 0.56, valScale: 0.54, valPow: 1.26, valCap: 0.50, tint: [0.36, 0.25, 0.08], tintAmt: 0.24 }, barkSat: 0.62, barkVal: 0.68 },
  palm:            { leaf: { hueShift: -4,  huePull: [98, 0.18], satScale: 0.62, satCap: 0.50, valScale: 0.68, valPow: 1.14, valCap: 0.49, tint: [0.16, 0.24, 0.11], tintAmt: 0.20 }, barkSat: 0.68, barkVal: 0.70 },
  baobab:          { leaf: { hueShift: -12, huePull: [94, 0.28], satScale: 0.54, satCap: 0.48, valScale: 0.62, valPow: 1.20, valCap: 0.48, tint: [0.18, 0.25, 0.11], tintAmt: 0.24 }, barkSat: 0.58, barkVal: 0.64, darkPad: true },
  fern_tree:       { leaf: { hueShift: -6,  huePull: [98, 0.22], satScale: 0.56, satCap: 0.50, valScale: 0.66, valPow: 1.16, valCap: 0.48, tint: [0.16, 0.24, 0.11], tintAmt: 0.20 }, barkSat: 0.64, barkVal: 0.68 },
  savanna_acacia:  { leaf: { hueShift: -12, huePull: [90, 0.30], satScale: 0.52, satCap: 0.48, valScale: 0.58, valPow: 1.22, valCap: 0.48, tint: [0.20, 0.26, 0.11], tintAmt: 0.26 }, barkSat: 0.64, barkVal: 0.68 },
  wild_papaya:     { leaf: { hueShift: -6,  huePull: [98, 0.20], satScale: 0.60, satCap: 0.48, valScale: 0.62, valPow: 1.18, valCap: 0.49, tint: [0.16, 0.24, 0.11], tintAmt: 0.22 }, barkSat: 0.66, barkVal: 0.70, keepGoldFruit: true },
  hollow_dry_tree: { leaf: DEFAULT_LEAF, barkSat: 0.72, barkVal: 0.78 },
};

function compressSat(s, scale, cap) {
  // Smooth knee compression so midtones retain variation while s=1.0 lands cleanly below cap
  const scaled = s * scale;
  if (scaled <= cap * 0.75) return scaled;
  const excess = scaled - cap * 0.75;
  return cap * 0.75 + Math.tanh(excess / Math.max(0.05, cap * 0.45)) * (cap * 0.28);
}

function gradePixel(r8, g8, b8, a8, profile) {
  if (a8 < 8) return [r8, g8, b8, a8];
  let r = r8 / 255, g = g8 / 255, b = b8 / 255;
  let [h, s, v] = rgbToHsv(r, g, b);

  // Preserve crisp dark sepia outlines & neutral white/grey birch bark
  const darkMask = smoothstep(0.14, 0.28, v);
  if (darkMask <= 0.01) return [r8, g8, b8, a8];

  // Golden ginkgo yellow foliage (hue 36..72, saturated)
  if (profile.gold) {
    const gm = smoothstep(0.20, 0.44, s) * smoothstep(30, 40, h) * (1 - smoothstep(68, 86, h)) * darkMask;
    if (gm > 0.01) {
      const p = profile.gold;
      const nh = lerp(h, p.hueTarget, p.hueMix * gm);
      const ns = lerp(s, clamp(compressSat(s, p.satScale, p.satCap), 0, 1), gm);
      const nv = lerp(v, clamp(Math.pow(v, p.valPow) * p.valScale, 0, p.valCap), gm);
      [r, g, b] = hsvToRgb(nh, ns, nv);
      r = lerp(r, p.tint[0], p.tintAmt * gm);
      g = lerp(g, p.tint[1], p.tintAmt * gm);
      b = lerp(b, p.tint[2], p.tintAmt * gm);
      return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255), a8];
    }
  }

  // Green / yellow-green foliage (hue 52..165, saturated)
  const leafCfg = profile.leaf || DEFAULT_LEAF;
  const isRed = profile.keepRed && (h < 18 || h > 325);
  const isGoldFruit = profile.keepGoldFruit && h >= 28 && h <= 56 && s > 0.65 && v > 0.45;
  if (!isRed && !isGoldFruit) {
    const leafMask = smoothstep(0.16, 0.36, s)
      * smoothstep(46, 56, h)
      * (1 - smoothstep(155, 175, h))
      * darkMask;
    if (leafMask > 0.01) {
      let nh = h + leafCfg.hueShift;
      if (leafCfg.huePull) nh = lerp(nh, leafCfg.huePull[0], leafCfg.huePull[1]);
      const ns = clamp(compressSat(s, leafCfg.satScale, leafCfg.satCap), 0, 1);
      const nv = clamp(Math.pow(v, leafCfg.valPow) * leafCfg.valScale, 0, leafCfg.valCap);
      let [nr, ng, nb] = hsvToRgb(nh, ns, nv);
      nr = lerp(nr, leafCfg.tint[0], leafCfg.tintAmt);
      ng = lerp(ng, leafCfg.tint[1], leafCfg.tintAmt);
      nb = lerp(nb, leafCfg.tint[2], leafCfg.tintAmt);
      r = lerp(r, nr, leafMask);
      g = lerp(g, ng, leafMask);
      b = lerp(b, nb, leafMask);
      if (leafMask > 0.55) {
        return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255), a8];
      }
      [h, s, v] = rgbToHsv(r, g, b);
    }
  }

  // Warm orange/brown bark & baked circular dirt pads (hue 16..52, saturated) — soften toward earthy umber/moss
  if (!isRed && !isGoldFruit) {
    const barkMask = smoothstep(0.18, 0.42, s) * smoothstep(12, 22, h) * (1 - smoothstep(54, 64, h)) * darkMask;
    if (barkMask > 0.01) {
      // Strong grounding for bright yellowish-orange soil pads and highlights
      const padBoost = profile.darkPad ? smoothstep(0.42, 0.68, v) : smoothstep(0.54, 0.78, v);
      const ns = clamp(s * lerp(profile.barkSat ?? 0.64, 0.38, padBoost), 0, 1);
      const nv = clamp(v * lerp(profile.barkVal ?? 0.68, profile.darkPad ? 0.48 : 0.56, padBoost), 0, profile.darkPad ? 0.46 : 0.54);
      let [nr, ng, nb] = hsvToRgb(lerp(h, 44, padBoost * 0.42), ns, nv);
      // Tint bright soil pads toward muted mossy forest-floor loam
      nr = lerp(nr, 0.25, padBoost * 0.45);
      ng = lerp(ng, 0.28, padBoost * 0.45);
      nb = lerp(nb, 0.15, padBoost * 0.45);
      r = lerp(r, nr, barkMask);
      g = lerp(g, ng, barkMask);
      b = lerp(b, nb, barkMask);
      return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255), a8];
    }
  }

  // Gentle desaturation & grounding on bright red fruit so they feel painterly rather than plastic neon
  if (isRed && s > 0.65) {
    const ns = s * 0.68;
    const nv = Math.min(v * 0.74, 0.62);
    [r, g, b] = hsvToRgb(h, ns, nv);
    return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255), a8];
  }

  // Clamp bright warm cream/yellow flecks on non-white-bark tree bases (oak/pine/fig soil pads)
  if (!isGoldFruit && profile.darkPad && v > 0.56 && s > 0.08 && h < 70) {
    const ns = s * 0.5;
    const nv = 0.42 + (v - 0.56) * 0.2;
    [r, g, b] = hsvToRgb(h, ns, nv);
    r = lerp(r, 0.26, 0.35);
    g = lerp(g, 0.27, 0.35);
    b = lerp(b, 0.17, 0.35);
    return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255), a8];
  }

  return [r8, g8, b8, a8];
}

function readSourcePng(id, opts) {
  if (opts.fromGit) {
    const buf = execFileSync('git', ['show', 'HEAD:assets/glb/trees/' + id + '/atlas.png'], { maxBuffer: 20 * 1024 * 1024 });
    return PNG.sync.read(buf);
  }
  const dir = opts.sourceDir || opts.outDir;
  return PNG.sync.read(fs.readFileSync(path.join(dir, id, 'atlas.png')));
}

function stats(png) {
  let ss = 0, sv = 0, n = 0, sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < png.data.length; i += 16) {
    if (png.data[i + 3] < 200) continue;
    const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
    const [, s, v] = rgbToHsv(r / 255, g / 255, b / 255);
    sr += r; sg += g; sb += b; ss += s; sv += v; n++;
  }
  if (!n) return { rgb: '0,0,0', s: '0', v: '0' };
  return { rgb: Math.round(sr / n) + ',' + Math.round(sg / n) + ',' + Math.round(sb / n), s: (ss / n).toFixed(2), v: (sv / n).toFixed(2) };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ids = Object.keys(PROFILES).filter((id) => fs.existsSync(path.join(opts.outDir, id, 'atlas.json')));
  const previews = [];

  console.log('tree'.padEnd(18), 'before(RGB / S / V)'.padEnd(28), 'after(RGB / S / V)');
  for (const id of ids) {
    const src = readSourcePng(id, opts);
    const bStat = stats(src);
    const dst = new PNG({ width: src.width, height: src.height });
    const prof = PROFILES[id];
    for (let i = 0; i < src.data.length; i += 4) {
      const [r, g, b, a] = gradePixel(src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3], prof);
      dst.data[i] = r; dst.data[i + 1] = g; dst.data[i + 2] = b; dst.data[i + 3] = a;
    }
    const aStat = stats(dst);
    console.log(
      id.padEnd(18),
      (bStat.rgb + ' / ' + bStat.s + ' / ' + bStat.v).padEnd(28),
      (aStat.rgb + ' / ' + aStat.s + ' / ' + aStat.v),
    );
    if (!opts.dryRun) {
      const outFile = path.join(opts.outDir, id, 'atlas.png');
      fs.writeFileSync(outFile, PNG.sync.write(dst));
    }
    if (opts.sheet) {
      const meta = JSON.parse(fs.readFileSync(path.join(opts.outDir, id, 'atlas.json'), 'utf8'));
      const f = meta.frames[0];
      previews.push({ id, png: dst, f });
    }
  }

  if (opts.sheet && previews.length) {
    // Render a single contact sheet on campaign olive meadow (#779841) to judge cohesion directly
    const cols = 5, rows = Math.ceil(previews.length / cols), cell = 210;
    const sheet = new PNG({ width: cols * cell, height: rows * cell });
    for (let y = 0; y < sheet.height; y++) {
      for (let x = 0; x < sheet.width; x++) {
        const i = (y * sheet.width + x) * 4;
        // Subtle olive checkerboard matching terrain meadow (#779841 / #6e8f3c)
        const even = ((Math.floor(x / 35) + Math.floor(y / 35)) & 1) === 0;
        sheet.data[i] = even ? 119 : 110;
        sheet.data[i + 1] = even ? 152 : 143;
        sheet.data[i + 2] = even ? 65 : 60;
        sheet.data[i + 3] = 255;
      }
    }
    previews.forEach(({ png, f }, idx) => {
      const col = idx % cols, row = Math.floor(idx / cols);
      const scale = Math.min(1, (cell - 20) / f.w, (cell - 20) / f.h);
      const dw = Math.round(f.w * scale), dh = Math.round(f.h * scale);
      const ox = col * cell + Math.round((cell - dw) / 2);
      const oy = row * cell + cell - 10 - dh;
      for (let dy = 0; dy < dh; dy++) {
        const sy = Math.min(png.height - 1, f.y + Math.floor(dy / scale));
        for (let dx = 0; dx < dw; dx++) {
          const sx = Math.min(png.width - 1, f.x + Math.floor(dx / scale));
          const si = (sy * png.width + sx) * 4;
          const a = png.data[si + 3] / 255;
          if (a <= 0) continue;
          const di = ((oy + dy) * sheet.width + (ox + dx)) * 4;
          sheet.data[di] = Math.round(sheet.data[di] * (1 - a) + png.data[si] * a);
          sheet.data[di + 1] = Math.round(sheet.data[di + 1] * (1 - a) + png.data[si + 1] * a);
          sheet.data[di + 2] = Math.round(sheet.data[di + 2] * (1 - a) + png.data[si + 2] * a);
        }
      }
    });
    fs.mkdirSync(path.dirname(opts.sheet), { recursive: true });
    fs.writeFileSync(opts.sheet, PNG.sync.write(sheet));
    console.log('Wrote contact sheet:', opts.sheet);
  }
}

main();

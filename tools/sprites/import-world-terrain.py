#!/usr/bin/env python3
"""Turn the painted isometric terrain tiles into square, seamless, repeatable ground textures.

Usage (needs Pillow + numpy):
  uv run --with numpy --with pillow python tools/sprites/import-world-terrain.py SOURCE_DIR [--out DIR] [--sheets DIR]

SOURCE_DIR holds the two terrain sheets (0649... and 2A4F...). Each tile's top face (a 2:1 diamond) is un-projected
to a square (u = game tile +x, v = game tile +y), inset to drop the block rim, made toroidal with minimum-error-cut
overlaps (no blur, no mirroring), flattened (periodic high-pass, so repeats do not show) and re-graded.
Writes <out>/<id>.png + manifest.json (read by js/gpu2d/terrainTextures.js). --sheets writes 4x4 repeat previews.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image

SIZE = 256      # output texels per side
OVERLAP = 40    # min-cut overlap used to wrap the texture
SHEET_A = '06494715-043A-48A7-A751-24A58D67FA86.png'
SHEET_B = '2A4F47AD-CD2D-49A6-B531-B1A9C67CB563.png'

# top-face corners (top, right, left) from the sheet catalogue; region = (u0, v0, u1, v1) inside the face.
FULL = (0.07, 0.07, 0.93, 0.93)
TILES = [
    # id, sheet, tile, top, right, left, region, flatten, contrast, target mean (None = keep the art's)
    ('grass', SHEET_A, 'lush_green_grass', (256.0, 221), (407, 296.8), (105, 296.8), FULL, 0.95, 0.85, (117, 151, 57)),
    ('meadow', SHEET_A, 'wild_meadow_turf', (619.5, 218), (771, 294.0), (468, 294.0), FULL, 0.9, 0.70, None),
    ('forest', SHEET_A, 'mossy_forest_floor', (1343.5, 221), (1495, 297.0), (1192, 297.0), FULL, 0.85, 0.75, None),
    ('rock', SHEET_A, 'stony_gravel_ground', (2430.5, 525), (2582, 601.0), (2279, 601.0), FULL, 0.95, 0.8, (134, 127, 114)),
    # sand half of the shoreline tile only (u < 0.42; the rest is foam and water)
    ('sand', SHEET_B, 'golden_beach_shoreline', (980.5, 821.0), (1131, 896.5), (830, 896.5), (0.06, 0.07, 0.41, 0.93), 0.95, 0.75, (204, 178, 118)),
    ('snow', SHEET_B, 'snow_covered_tundra', (617.0, 820.5), (768, 896.2), (466, 896.2), FULL, 0.7, 0.6, None),
    ('dirt', SHEET_A, 'packed_earth_dirt', (256.0, 525), (408, 601.2), (104, 601.2), FULL, 0.9, 0.9, None),
    # village yards / paths / building aprons (js/renderer/core/packedEarth.js)
    ('camp', SHEET_A, 'trampled_camp_ground', (619.0, 526), (770, 601.8), (468, 601.8), FULL, 0.9, 0.7, (154, 132, 88)),
    ('grass_patchy', SHEET_A, 'patchy_grass_dirt', (2068.5, 221), (2220, 297.0), (1917, 297.0), FULL, 0.7, 0.75, None),
    ('grass_dry', SHEET_A, 'dry_steppe_turf', (981.5, 216), (1133, 292.0), (830, 292.0), FULL, 0.9, 0.75, (164, 150, 80)),
]


# id -> (flatten scale in texels, soft-clip limit (0 = off), saturation)
FINISH = {
    'grass': (SIZE / 18, 12, 1.06), 'meadow': (SIZE / 16, 26, 1.05), 'forest': (SIZE / 14, 22, 1.0),
    'rock': (SIZE / 26, 11, 0.35), 'sand': (SIZE / 40, 5, 1.0), 'snow': (SIZE / 9, 0, 1.0),
    'dirt': (SIZE / 10, 14, 1.0), 'camp': (SIZE / 12, 24, 1.0), 'grass_patchy': (SIZE / 14, 20, 1.02), 'grass_dry': (SIZE / 14, 16, 1.0),
}


def unproject(img, top, right, left, region, w, h):
    """Sample the face region into a w x h rectangle (bicubic, affine = exact inverse of the iso projection)."""
    t, r, l = (np.array(p, float) for p in (top, right, left))
    eu, ev = r - t, l - t
    u0, v0, u1, v1 = region
    a, b = eu * (u1 - u0) / w, ev * (v1 - v0) / h
    c = t + eu * u0 + ev * v0
    out = img.transform((w, h), Image.AFFINE, (a[0], b[0], c[0], a[1], b[1], c[1]), Image.BICUBIC)
    return np.asarray(out, np.float64)


def cut_path(err, periodic):
    """Minimum-error path through err[rows, overlap] (one column per row, steps of -1/0/+1)."""
    rows, o = err.shape

    def solve(start):
        cost = err[0].copy()
        if start is not None:
            cost[np.arange(o) != start] = np.inf
        back = np.zeros((rows, o), int)
        for y in range(1, rows):
            cand = np.stack([np.r_[np.inf, cost[:-1]], cost, np.r_[cost[1:], np.inf]])
            k = np.argmin(cand, axis=0)
            back[y] = np.arange(o) + k - 1
            cost = err[y] + cand[k, np.arange(o)]
        if start is None:
            end = int(np.argmin(cost))
        else:
            allowed = [e for e in (start - 1, start, start + 1) if 0 <= e < o]
            end = min(allowed, key=lambda e: cost[e])
        total = cost[end]
        path = np.zeros(rows, int)
        path[-1] = end
        for y in range(rows - 1, 0, -1):
            path[y - 1] = back[y, path[y]]
        return total, path

    if not periodic:
        return solve(None)[1]
    return min((solve(s) for s in range(2, o - 2)), key=lambda r: r[0])[1]


def join(far, near, periodic=False):
    """Overlap strip [rows, o, 3]: `far` left of the min-error cut, `near` right of it (1px feather)."""
    o = far.shape[1]
    err = ((far - near) ** 2).sum(axis=2)
    # keep the cut away from the strip borders
    x = np.arange(o)
    err = err + np.where((x < 3) | (x > o - 4), 1e7, 0.0)
    path = cut_path(err, periodic)
    alpha = np.clip((x[None, :] - path[:, None]) / 2.0 + 0.5, 0, 1)[:, :, None]
    return far * (1 - alpha) + near * alpha


def wrap_x(src, n, periodic=False):
    o = src.shape[1] - n
    out = src[:, :n].copy()
    out[:, :o] = join(src[:, n:], src[:, :o], periodic)
    return out


def make_tileable(src):
    """(n+o) x (n+o) source -> n x n torus."""
    a = wrap_x(src, SIZE)                                             # rows: n+o, x-periodic
    b = wrap_x(a.transpose(1, 0, 2), SIZE, periodic=True)             # cut path must itself wrap in x
    return b.transpose(1, 0, 2)


def strips_to_square(img, spec_tile, side, ov):
    """Narrow source region (sand half): lay several offset copies of the strip side by side with min-cuts."""
    top, right, left, region = spec_tile
    u0, v0, u1, v1 = region
    sw = int(round(side * (u1 - u0) / (v1 - v0)))
    strip = unproject(img, top, right, left, region, sw, side)
    canvas = strip.copy()
    k = 1
    while canvas.shape[1] < side:
        piece = np.roll(strip, (k * side) // 3 + 17, axis=0)
        mixed = join(canvas[:, -ov:], piece[:, :ov])
        canvas = np.concatenate([canvas[:, :-ov], mixed, piece[:, ov:]], axis=1)
        k += 1
    return canvas[:, :side]


def lowpass_periodic(ch, sigma):
    fy = np.fft.fftfreq(ch.shape[0])[:, None]
    fx = np.fft.fftfreq(ch.shape[1])[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(ch) * g))


def grade(tex, flatten, contrast, target, scale, limit, saturation):
    """Flatten features larger than ~`scale` texels, soft-clip stand-out marks (they make repeats visible),
    re-grade, and sharpen a little (the source face is upsampled). All filters are periodic, so it stays seamless."""
    mean = tex.reshape(-1, 3).mean(axis=0)
    out = np.empty_like(tex)
    for c in range(3):
        low = lowpass_periodic(tex[:, :, c], scale)
        out[:, :, c] = tex[:, :, c] - flatten * (low - mean[c])
    dev = out - mean
    if limit:
        dev = limit * np.tanh(dev / limit)
    for c in range(3):
        dev[:, :, c] += 0.6 * (dev[:, :, c] - lowpass_periodic(dev[:, :, c], 1.0))
    lum = dev @ np.array([0.3, 0.59, 0.11])
    dev = lum[:, :, None] + (dev - lum[:, :, None]) * saturation
    want = np.array(target, float) if target else mean
    grey = want @ np.array([0.3, 0.59, 0.11])
    want = grey + (want - grey) * saturation
    return np.clip(want + dev * contrast, 0, 255)


def seam_stats(t):
    """Mean |difference| across the wrap edge vs between neighbouring interior columns/rows."""
    ix = np.abs(np.diff(t, axis=1)).mean(axis=(0, 2))
    iy = np.abs(np.diff(t, axis=0)).mean(axis=(1, 2))
    ex = np.abs(t[:, 0] - t[:, -1]).mean()
    ey = np.abs(t[0] - t[-1]).mean()
    return {'edgeX': round(float(ex), 2), 'interiorX': round(float(ix.mean()), 2), 'interiorX_p95': round(float(np.percentile(ix, 95)), 2),
            'edgeY': round(float(ey), 2), 'interiorY': round(float(iy.mean()), 2), 'interiorY_p95': round(float(np.percentile(iy, 95)), 2)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('source')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'sprites', 'terrain'))
    ap.add_argument('--sheets', help='directory for 4x4 repeat previews and seam.json')
    args = ap.parse_args()
    out_dir = os.path.abspath(args.out)
    os.makedirs(out_dir, exist_ok=True)
    if args.sheets:
        os.makedirs(args.sheets, exist_ok=True)
    sheets, layers, stats = {}, [], {}
    for tid, sheet, name, top, right, left, region, flatten, contrast, target in TILES:
        if sheet not in sheets:
            sheets[sheet] = Image.open(os.path.join(args.source, sheet)).convert('RGB')
        img = sheets[sheet]
        side = SIZE + OVERLAP
        if (region[2] - region[0]) < (region[3] - region[1]) * 0.9:
            src = strips_to_square(img, (top, right, left, region), side, OVERLAP)
        else:
            src = unproject(img, top, right, left, region, side, side)
        tex = grade(make_tileable(src), flatten, contrast, target, *FINISH[tid])
        final = np.round(tex).astype(np.uint8)
        Image.fromarray(final).save(os.path.join(out_dir, tid + '.png'), optimize=True)
        stats[tid] = seam_stats(final.astype(float))
        mean = [int(round(v)) for v in final.reshape(-1, 3).mean(axis=0)]
        layers.append({'id': tid, 'file': tid + '.png', 'sheet': sheet[:4], 'tile': name, 'mean': mean})
        print(f'{tid:13s} {name:24s} mean={mean} std={final.reshape(-1, 3).std(axis=0).round(1).tolist()} {stats[tid]}')
        if args.sheets:
            Image.fromarray(np.tile(final, (4, 4, 1))).save(os.path.join(args.sheets, f'repeat4x4_{tid}.png'), optimize=True)
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
        json.dump({'schema': 'terrain-textures/1', 'size': SIZE, 'layers': layers}, f, indent=2)
        f.write('\n')
    if args.sheets:
        with open(os.path.join(args.sheets, 'seam.json'), 'w') as f:
            json.dump(stats, f, indent=2)


if __name__ == '__main__':
    main()

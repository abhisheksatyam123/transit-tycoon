#!/usr/bin/env python3
"""Cut the Era I forager walk spec sheet into a clean game sprite sheet.

Usage (from the repository root, or anywhere -- paths are resolved
relative to the repository root, i.e. the parent of this file's folder):

    python3 tools/cut-sprite-sheet.py [--src PATH] [--sheet PATH]
                                      [--json PATH] [--preview PATH]
                                      [--no-preview]

Defaults:
    --src     assets/source/sprites/era1_stone_age/units/forager_walk_8dir_8f_source.png
    --sheet   assets/source/samples/villager_walk.png  (scratch; never a shipped/unit path under buildings/)
    --json    assets/source/samples/villager_walk.json
    --preview tasks/sprites/preview.png   (2x preview, not committed)

Input is the annotated spec sheet (cream grid paper, title block, a
table with WALK_S/SE/E/NE/N/NW/W/SW rows and F00..F07 columns, a left
label column and a right info panel).  Output is a transparent RGBA
sprite sheet, 8 rows x 8 columns of 96x96 cells.  Row order is the API
direction index: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW.  Every
figure is aligned so its feet pivot sits at (48, 81) in its cell, using
one common scale for all figures (the largest scale at which the tallest
figure still fits above the pivot with a 4 px top margin, and every
figure fits the cell width with 4 px margins).  A report is printed:
per-cell source bbox height, pre-alignment pivot, and counts of
annotation-coloured / cream pixels left in the opaque output area.

Method (PIL only, no numpy):
  1. Detect the table grid lines from dark-pixel projections
     (longest equally spaced run of vertical / horizontal lines).
  2. For each data cell (inset a few px past the grid lines):
       * background = strict neutral-light paper pixels anywhere, plus
         loose light pixels reachable by a flood fill from the cell
         border (the flood may cross annotation-coloured pixels, so
         paper enclosed by a bounding-box loop is still background,
         while light pixels enclosed inside the figure are not);
       * annotation pixels = green box lines (including translucent
         blends over the figure, where G >= R-8), blue markers/callout,
         and orange box lines (only in cells that really have an orange
         box, detected as a large elongated orange cluster; the blended
         segment of a straight orange edge between two long runs in the
         same row/column is filled in too);
       * keep the figure by seeding on erosions of the non-background,
         non-annotation candidate mask (thin lines/text have no chunky
         erosion seed), merging seed fragments separated only by an
         annotation band, and regrowing candidate pixels near the seeds;
       * repaint annotation bands / pale fringes inside the figure by
         neighbour-fill inpainting, then trim paper-like boundary glow.
  3. Pivot per figure = bottom of the figure (feet contact) and the
     centre x of the lowest ~8% of rows (ground-contact band).
     Figures are scaled (transparent RGB extended by diffusion first, so
     resampling cannot blend in cream/black) and pasted pivot-aligned.
  4. A final pass repaints any remaining pixels matching the annotation
     colour tests from neighbouring figure pixels.

Requires Pillow (PIL).  Python 3.8+.
"""

import argparse
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

try:
    RESAMPLE_LANCZOS = Image.Resampling.LANCZOS
    RESAMPLE_NEAREST = Image.Resampling.NEAREST
except AttributeError:  # very old Pillow
    RESAMPLE_LANCZOS = Image.LANCZOS
    RESAMPLE_NEAREST = Image.NEAREST

CELL = 96
PIVOT_X = CELL // 2                    # 48
PIVOT_Y = round(CELL * 54 / 64)        # 81, from the sheet's [32, 54] spec
MARGIN = 4
PAPER = (250, 246, 234)

# Source table rows, top to bottom (as labelled on the sheet).
SRC_ROWS = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"]
# Output rows: API direction index order.
API_ROWS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
SRC_ROW_OF_API = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


# --------------------------------------------------------------------------
# small mask helpers (masks are lists of lists of bool)

def mask_to_img(mask, w, h):
    img = Image.new("L", (w, h), 0)
    px = img.load()
    for y in range(h):
        row = mask[y]
        for x in range(w):
            if row[x]:
                px[x, y] = 255
    return img


def img_to_mask(img):
    w, h = img.size
    px = img.load()
    return [[px[x, y] > 0 for x in range(w)] for y in range(h)]


def dilate(mask, w, h, rad):
    if rad <= 0:
        return [row[:] for row in mask]
    return img_to_mask(mask_to_img(mask, w, h).filter(
        ImageFilter.MaxFilter(2 * rad + 1)))


def erode(mask, w, h, rad):
    if rad <= 0:
        return [row[:] for row in mask]
    return img_to_mask(mask_to_img(mask, w, h).filter(
        ImageFilter.MinFilter(2 * rad + 1)))


def flood_reach(passable, w, h):
    """Cells reachable from the border through passable cells (4-conn)."""
    reach = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if passable[y][x] and not reach[y][x]:
                reach[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if passable[y][x] and not reach[y][x]:
                reach[y][x] = True
                q.append((x, y))
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if (0 <= nx < w and 0 <= ny < h and not reach[ny][nx]
                    and passable[ny][nx]):
                reach[ny][nx] = True
                q.append((nx, ny))
    return reach


def components(mask, w, h, diag=False):
    """Connected components (largest first) as lists of (x, y)."""
    neigh = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1),
             (-1, 1), (-1, -1)) if diag else ((1, 0), (-1, 0), (0, 1), (0, -1))
    seen = bytearray(w * h)
    comps = []
    for y in range(h):
        for x in range(w):
            if mask[y][x] and not seen[y * w + x]:
                q = deque([(x, y)])
                seen[y * w + x] = 1
                pts = []
                while q:
                    cx, cy = q.popleft()
                    pts.append((cx, cy))
                    for dx, dy in neigh:
                        nx, ny = cx + dx, cy + dy
                        if (0 <= nx < w and 0 <= ny < h and mask[ny][nx]
                                and not seen[ny * w + nx]):
                            seen[ny * w + nx] = 1
                            q.append((nx, ny))
                comps.append(pts)
    comps.sort(key=len, reverse=True)
    return comps


def dist_to(mask, w, h):
    """Manhattan distance to the nearest True cell of mask."""
    inf = 10 ** 9
    dist = [[inf] * w for _ in range(h)]
    q = deque()
    for y in range(h):
        for x in range(w):
            if mask[y][x]:
                dist[y][x] = 0
                q.append((x, y))
    while q:
        cx, cy = q.popleft()
        d = dist[cy][cx] + 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and dist[ny][nx] > d:
                dist[ny][nx] = d
                q.append((nx, ny))
    return dist


# --------------------------------------------------------------------------
# pixel classification

def is_bg_strict(p):
    """Paper / graph-paper lines / soft shadow: light and near-neutral."""
    r, g, b = p
    return min(r, g, b) >= 165 and (max(r, g, b) - min(r, g, b)) < 28 and (r - b) < 30


def is_bg_loose(p):
    """Strict paper plus pale glow around lines (still very light)."""
    r, g, b = p
    return (r >= 185 and min(r, g, b) >= 175
            and (max(r, g, b) - min(r, g, b)) < 75 and (r - b) < 75)


def ann_kinds(p):
    """(green, blue, orange) annotation-colour tests for one pixel."""
    r, g, b = p
    # Green box lines are translucent over the figure: blended over skin
    # G is close to R (figure browns always have G well below R), so a
    # loose green test is used.  It has ~no false positives in unboxed
    # cells (verified against the source sheet).
    green = g >= r - 8 and g > b + 18
    blue = b > r + 25 and b > g + 8
    orange = r > 170 and g > 100 and b < 130 and r - g >= 55 and g - b >= 40
    return green, blue, orange


# Colour tests used for the final report / cleanup pass.
def is_strong_green(p):
    r, g, b = p
    return g > r + 40 and g > b + 40


def is_strong_blue(p):
    r, g, b = p
    return b > r + 50 and b > g + 20


def is_orange_box(p):
    r, g, b = p
    return r > 170 and g > 100 and b < 130 and r - g >= 55 and g - b >= 40


def is_cream(p):
    r, g, b = p
    return ((r - PAPER[0]) ** 2 + (g - PAPER[1]) ** 2
            + (b - PAPER[2]) ** 2) ** 0.5 < 35


# --------------------------------------------------------------------------
# grid detection

def detect_grid(gray):
    """Return (col_lines, row_lines): 9 (start, end) line spans each.

    Grid lines are the long runs of dark pixels in the row/column
    projections.  Among those, take the longest run of equally spaced
    lines (the 8 data columns / 8 data rows); this ignores the wider
    label column, the header row and the right-hand info panel.
    """
    w, h = gray.size
    data = gray.tobytes()
    col_count = [0] * w
    row_count = [0] * h
    for i, v in enumerate(data):
        if v < 180:
            y, x = divmod(i, w)
            col_count[x] += 1
            row_count[y] += 1

    def groups(counts, threshold):
        out = []
        i = 0
        n = len(counts)
        while i < n:
            if counts[i] > threshold:
                start = i
                while i < n and counts[i] > threshold:
                    i += 1
                out.append((start, i - 1))
            else:
                i += 1
        return out

    def longest_equal_run(lines):
        starts = [s for s, _ in lines]
        best = []
        for i in range(len(starts) - 1):
            gap = starts[i + 1] - starts[i]
            run = [lines[i], lines[i + 1]]
            j = i + 1
            while j + 1 < len(starts) and abs(
                    (starts[j + 1] - starts[j]) - gap) <= 3:
                run.append(lines[j + 1])
                j += 1
            if len(run) > len(best):
                best = run
        return best

    col_lines = longest_equal_run(groups(col_count, int(h * 0.65)))
    row_lines = longest_equal_run(groups(row_count, int(w * 0.55)))
    if len(col_lines) != 9 or len(row_lines) != 9:
        raise RuntimeError(
            f"grid detection failed: {len(col_lines)} column lines, "
            f"{len(row_lines)} row lines (expected 9 each)")
    return col_lines, row_lines


# --------------------------------------------------------------------------
# per-cell segmentation

def segment_cell(src, box):
    """Extract one figure from a cell.

    box is the inset crop box (left, upper, right, lower) in source
    pixels.  Returns an RGBA crop of the same size with the figure
    opaque and everything else transparent.
    """
    crop = src.crop(box)
    w, h = crop.size
    px = crop.load()
    pix = [[px[x, y] for x in range(w)] for y in range(h)]
    bg = [[is_bg_strict(p) for p in row] for row in pix]
    bg_loose = [[is_bg_loose(p) for p in row] for row in pix]

    green_m = [[False] * w for _ in range(h)]
    blue_m = [[False] * w for _ in range(h)]
    orange_m = [[False] * w for _ in range(h)]
    blue_blend = [[False] * w for _ in range(h)]
    orange_blend = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            r, g, b = pix[y][x]
            gr, bl, orng = ann_kinds(pix[y][x])
            green_m[y][x] = gr and not bg[y][x]
            blue_m[y][x] = bl
            orange_m[y][x] = orng
            blue_blend[y][x] = (b >= g - 5 and b > r - 5 and b < 210
                                and not bg[y][x])
            orange_blend[y][x] = (r > 150 and r - g >= 38 and g - b >= 28
                                  and b < 170 and not bg[y][x])

    # Orange box lines: skin/basket tones also match the orange test in
    # small compact patches, so only treat orange as annotation in cells
    # whose largest orange cluster is a large elongated line cluster.
    orange_ann = [[False] * w for _ in range(h)]
    ocomps = components(orange_m, w, h, diag=True)
    orange_trigger = False
    if ocomps:
        top = ocomps[0]
        xs = [p[0] for p in top]
        ys = [p[1] for p in top]
        bw = max(xs) - min(xs) + 1
        bh = max(ys) - min(ys) + 1
        fillr = len(top) / (bw * bh)
        if (len(top) >= 90 or max(bw, bh) >= 28
                or (len(top) >= 35 and fillr <= 0.20 and max(bw, bh) >= 18)):
            orange_trigger = True
    if orange_trigger:
        for comp in ocomps:
            if len(comp) >= 8:
                for (x, y) in comp:
                    orange_ann[y][x] = True
        # Extend straight orange edges across the figure: a horizontal /
        # vertical edge is detected in long runs outside the figure but
        # may miss the blended segment over it.  Fill row/column gaps
        # between two long runs (>=8px) where gap pixels look blended.
        base = [row[:] for row in orange_ann]

        def long_runs(idxs):
            runs = []
            start = prev = None
            for idx in idxs:
                if start is None:
                    start = prev = idx
                elif idx - prev <= 3:
                    prev = idx
                else:
                    runs.append((start, prev))
                    start = prev = idx
            if start is not None:
                runs.append((start, prev))
            return [(a, b) for a, b in runs if b - a + 1 >= 8]

        for y in range(h):
            runs = long_runs([x for x in range(w) if base[y][x]])
            for (a1, b1), (a2, b2) in zip(runs, runs[1:]):
                if a2 - b1 - 1 <= 60:
                    for x in range(b1 + 1, a2):
                        if orange_blend[y][x]:
                            orange_ann[y][x] = True
        for x in range(w):
            runs = long_runs([y for y in range(h) if base[y][x]])
            for (a1, b1), (a2, b2) in zip(runs, runs[1:]):
                if a2 - b1 - 1 <= 60:
                    for y in range(b1 + 1, a2):
                        if orange_blend[y][x]:
                            orange_ann[y][x] = True

    ann = [[green_m[y][x] or blue_m[y][x] or orange_ann[y][x]
            for x in range(w)] for y in range(h)]
    ann_d = dilate(ann, w, h, 1)
    ann_wide = dilate(ann, w, h, 3)

    # Background: flood from the border over loose-bg and annotation
    # pixels; strict paper is background anywhere.  Candidate pixels are
    # everything else (figure, text, line remnants).
    passable = [[bg_loose[y][x] or ann_d[y][x] for x in range(w)]
                for y in range(h)]
    reach = flood_reach(passable, w, h)
    cand = [[not (reach[y][x] or bg[y][x] or ann_d[y][x])
             for x in range(w)] for y in range(h)]

    # Seeds: erosion-by-2 components.  Thin lines/text (<=4px wide) have
    # no erosion-2 seed; solid figure parts (torso, basket, limbs, stick)
    # do.  Merge seed fragments separated only by an annotation band.
    seed = erode(cand, w, h, 2)
    seed_comps = components(seed, w, h)
    if not seed_comps:
        seed = cand
        seed_comps = components(seed, w, h)
    seed2 = erode(seed, w, h, 1)  # erosion-3 mask: solidity test
    kept_core = [[False] * w for _ in range(h)]
    kept_core_comps = [seed_comps[0]]
    for (x, y) in seed_comps[0]:
        kept_core[y][x] = True

    def ann_dist_to_kept():
        inf = 10 ** 9
        dist = [[inf] * w for _ in range(h)]
        q = deque()
        for y in range(h):
            for x in range(w):
                if kept_core[y][x]:
                    dist[y][x] = 0
                    q.append((x, y))
        while q:
            cx, cy = q.popleft()
            d = dist[cy][cx] + 1
            if d > 20:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if (0 <= nx < w and 0 <= ny < h and dist[ny][nx] > d
                        and ann_wide[ny][nx]):
                    dist[ny][nx] = d
                    q.append((nx, ny))
        return dist

    for _ in range(6):
        dist = dist_to(kept_core, w, h)
        adist = ann_dist_to_kept()
        added = False
        for comp in seed_comps[1:]:
            if len(comp) < 8 or kept_core[comp[0][1]][comp[0][0]]:
                continue
            if sum(1 for (x, y) in comp if seed2[y][x]) < 3:
                continue  # not chunky (line/text fragment)
            dmin = min(dist[y][x] for x, y in comp)
            amin = 10 ** 9
            for (x, y) in comp:
                amin = min(amin, adist[y][x])
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        amin = min(amin, adist[ny][nx] + 1)
            if not (amin <= 18 or dmin <= 6):
                continue
            kept_core_comps.append(comp)
            added = True
            for (x, y) in comp:
                kept_core[y][x] = True
        if not added:
            break

    # Erosion-1 seeds: square erosion-2 fragments on diagonal thin parts
    # (the stick), so also keep erosion-1 components that intersect a kept
    # erosion-2 component, plus chunky erosion-1 components (containing
    # erosion-2 pixels) within 12px -- severed stick/leg/hand fragments.
    seed1 = erode(cand, w, h, 1)
    seed1_comps = components(seed1, w, h)
    kept_seed1 = [[False] * w for _ in range(h)]
    for comp in seed1_comps:
        if any(kept_core[y][x] for x, y in comp):
            for (x, y) in comp:
                kept_seed1[y][x] = True
    for _ in range(6):
        dist1 = dist_to(kept_seed1, w, h)
        added = False
        for comp in seed1_comps:
            if any(kept_seed1[y][x] for x, y in comp):
                continue
            if len(comp) < 15:
                continue
            if sum(1 for (x, y) in comp if seed[y][x]) < 3:
                continue
            if min(dist1[y][x] for x, y in comp) > 12:
                continue
            added = True
            for (x, y) in comp:
                kept_seed1[y][x] = True
        if not added:
            break
    dist_seed1 = dist_to(kept_seed1, w, h)
    kept = [[cand[y][x] and dist_seed1[y][x] <= 2 for x in range(w)]
            for y in range(h)]

    closed3 = erode(dilate(kept, w, h, 3), w, h, 3)
    notkept = [[not kept[y][x] for x in range(w)] for y in range(h)]
    reach_notkept = flood_reach(notkept, w, h)
    enclosed = [[notkept[y][x] and not reach_notkept[y][x]
                 for x in range(w)] for y in range(h)]

    # Pale line fringes on kept pixels near an annotation line are
    # repainted rather than kept (they were figure pixels, so always
    # included in the fill set).
    ann_d3 = dilate(ann, w, h, 3)
    suspect = [[bool(kept[y][x] and ann_d3[y][x] and (
        green_m[y][x] or blue_blend[y][x]
        or (orange_trigger and orange_blend[y][x])))
        for x in range(w)] for y in range(h)]
    kept_clean = [[kept[y][x] and not suspect[y][x] for x in range(w)]
                  for y in range(h)]

    def two_sided(x, y):
        """Kept figure within 8px on both opposite sides (H or V)."""
        left = right = up = down = False
        for d in range(1, 9):
            if x - d >= 0 and kept_clean[y][x - d]:
                left = True
            if x + d < w and kept_clean[y][x + d]:
                right = True
            if y - d >= 0 and kept_clean[y - d][x]:
                up = True
            if y + d < h and kept_clean[y + d][x]:
                down = True
            if (left and right) or (up and down):
                return True
        return (left and right) or (up and down)

    closed6 = erode(dilate(kept_clean, w, h, 6), w, h, 6)
    fill = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if suspect[y][x]:
                fill[y][x] = True
            elif kept[y][x]:
                continue
            elif ann_d[y][x] and (closed3[y][x] or enclosed[y][x]
                                  or closed6[y][x] or two_sided(x, y)):
                fill[y][x] = True
            elif enclosed[y][x] and not bg[y][x]:
                fill[y][x] = True

    # Neighbour-fill inpainting of the fill set from clean figure pixels.
    out = [[pix[y][x] if kept_clean[y][x] else None for x in range(w)]
           for y in range(h)]
    q = deque()
    inq = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if fill[y][x]:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if (0 <= nx < w and 0 <= ny < h
                            and kept_clean[ny][nx]):
                        q.append((x, y))
                        inq[y][x] = True
                        break
    while q:
        cx, cy = q.popleft()
        cols = [out[cy + dy][cx + dx]
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                if 0 <= cx + dx < w and 0 <= cy + dy < h
                and out[cy + dy][cx + dx] is not None]
        if cols:
            out[cy][cx] = tuple(sum(c[i] for c in cols) // len(cols)
                                 for i in range(3))
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if (0 <= nx < w and 0 <= ny < h and fill[ny][nx]
                        and out[ny][nx] is None and not inq[ny][nx]):
                    inq[ny][nx] = True
                    q.append((nx, ny))

    final_mask = [[kept_clean[y][x]
                   or (fill[y][x] and out[y][x] is not None)
                   for x in range(w)] for y in range(h)]

    # Trim paper-like glow pixels from the silhouette boundary (the
    # figure's dark outline stops this), avoiding a cream halo.
    for _ in range(4):
        trim = [[False] * w for _ in range(h)]
        changed = False
        for y in range(h):
            for x in range(w):
                if final_mask[y][x] and bg_loose[y][x]:
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = x + dx, y + dy
                        if not (0 <= nx < w and 0 <= ny < h
                                and final_mask[ny][nx]):
                            trim[y][x] = True
                            changed = True
                            break
        if not changed:
            break
        for y in range(h):
            for x in range(w):
                if trim[y][x]:
                    final_mask[y][x] = False

    rgba = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    rp = rgba.load()
    for y in range(h):
        for x in range(w):
            if final_mask[y][x]:
                col = out[y][x] if out[y][x] is not None else pix[y][x]
                rp[x, y] = (col[0], col[1], col[2], 255)
    return rgba, final_mask


# --------------------------------------------------------------------------
# pivot, scaling, rendering

def figure_bbox(mask):
    pts_x = []
    minx = miny = 10 ** 9
    maxx = maxy = -1
    for y, row in enumerate(mask):
        for x, v in enumerate(row):
            if v:
                if x < minx:
                    minx = x
                if x > maxx:
                    maxx = x
                if y < miny:
                    miny = y
                if y > maxy:
                    maxy = y
    return minx, miny, maxx, maxy


def pivot_of(mask):
    """Feet pivot of a figure mask.

    y is the lowest opaque pixel (feet/stick ground contact); x is the
    centre of the ground-contact band (lowest ~8% of rows, min 5).
    Returns (pivot_x, pivot_y, (minx, miny, maxx, maxy)).
    """
    minx, miny, maxx, maxy = figure_bbox(mask)
    height = maxy - miny + 1
    band = max(5, int(round(height * 0.08)))
    xs = [x for y in range(maxy - band + 1, maxy + 1)
          for x in range(minx, maxx + 1) if mask[y][x]]
    pivot_x = (min(xs) + max(xs)) / 2.0
    return pivot_x, float(maxy), (minx, miny, maxx, maxy)


def extend_rgb(rgba, mask, bbox):
    """Fill transparent RGB inside bbox by diffusion from figure pixels.

    Prevents resampling from blending cream/black into figure edges.
    Returns the cropped RGBA image and its mask.
    """
    minx, miny, maxx, maxy = bbox
    sub = rgba.crop((minx, miny, maxx + 1, maxy + 1))
    w, h = sub.size
    px = sub.load()
    filled = [[None] * w for _ in range(h)]
    q = deque()
    inq = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > 0:
                filled[y][x] = px[x, y][:3]
    for y in range(h):
        for x in range(w):
            if filled[y][x] is None:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and filled[ny][nx] is not None:
                        q.append((x, y))
                        inq[y][x] = True
                        break
    while q:
        cx, cy = q.popleft()
        cols = [filled[cy + dy][cx + dx]
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                if 0 <= cx + dx < w and 0 <= cy + dy < h
                and filled[cy + dy][cx + dx] is not None]
        if cols:
            filled[cy][cx] = tuple(sum(c[i] for c in cols) // len(cols)
                                    for i in range(3))
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if (0 <= nx < w and 0 <= ny < h and filled[ny][nx] is None
                        and not inq[ny][nx]):
                    inq[ny][nx] = True
                    q.append((nx, ny))
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    for y in range(h):
        for x in range(w):
            a = px[x, y][3]
            col = filled[y][x] if filled[y][x] is not None else (0, 0, 0)
            op[x, y] = (col[0], col[1], col[2], a)
    submask = [[mask[miny + y][minx + x] for x in range(w)]
               for y in range(h)]
    return out, submask


def fade_edge(img):
    """1px alpha fade: fully opaque boundary pixels become alpha 128."""
    w, h = img.size
    px = img.load()
    out = img.copy()
    op = out.load()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 255:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if not (0 <= nx < w and 0 <= ny < h) or px[nx, ny][3] < 255:
                        op[x, y] = (px[x, y][0], px[x, y][1], px[x, y][2], 128)
                        break
    return out


def cell_mask(cell_img):
    w, h = cell_img.size
    px = cell_img.load()
    return [[px[x, y][3] >= 128 for x in range(w)] for y in range(h)]


def render_cell(fig_bbox_img, pivot_rel, scale):
    """Scale a bbox-cropped figure and paste it pivot-aligned in a cell.

    Returns (cell_image, offset_x, offset_y).  A second pass measures
    the rendered pivot and shifts by the residual integer offset, so
    the measured pivot lands on (PIVOT_X, PIVOT_Y).
    """
    w, h = fig_bbox_img.size
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    resized = fig_bbox_img.resize((nw, nh), RESAMPLE_LANCZOS)
    resized = fade_edge(resized)
    fx = nw / w
    fy = nh / h
    off_x = int(round(PIVOT_X - pivot_rel[0] * fx))
    off_y = int(round(PIVOT_Y - pivot_rel[1] * fy))

    def paste_at(ox, oy):
        cell = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
        # Proper alpha compositing (paste-with-mask would blend the RGBA
        # channels against transparent black and halve edge alpha/RGB).
        cell.alpha_composite(resized, dest=(ox, oy))
        return cell

    cell = paste_at(off_x, off_y)
    meas_x, meas_y, _ = pivot_of(cell_mask(cell))
    shift_x = int(round(PIVOT_X - meas_x))
    shift_y = int(round(PIVOT_Y - meas_y))
    if shift_x or shift_y:
        off_x += shift_x
        off_y += shift_y
        cell = paste_at(off_x, off_y)
    return cell, off_x, off_y


def repaint_annotation_colours(cell_img):
    """Repaint opaque pixels matching annotation colour tests.

    Strongly green / strongly blue / bright-orange-matching pixels are
    repainted by neighbour fill from other opaque pixels in the cell.
    (The orange test also matches some skin tones; repainting those
    small highlight patches is the cost of a zero count.)
    """
    img = cell_img.copy()
    for _ in range(3):
        w, h = img.size
        px = img.load()
        bad = [[False] * w for _ in range(h)]
        nbad = 0
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a >= 128 and (is_strong_green((r, g, b))
                                 or is_strong_blue((r, g, b))
                                 or is_orange_box((r, g, b))):
                    bad[y][x] = True
                    nbad += 1
        if nbad == 0:
            break
        out = [[px[x, y][:3]
                if (px[x, y][3] >= 128 and not bad[y][x]) else None
                for x in range(w)] for y in range(h)]
        alpha = [[px[x, y][3] for x in range(w)] for y in range(h)]
        q = deque()
        inq = [[False] * w for _ in range(h)]
        for y in range(h):
            for x in range(w):
                if bad[y][x]:
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = x + dx, y + dy
                        if (0 <= nx < w and 0 <= ny < h
                                and out[ny][nx] is not None):
                            q.append((x, y))
                            inq[y][x] = True
                            break
        while q:
            cx, cy = q.popleft()
            cols = [out[cy + dy][cx + dx]
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                    if 0 <= cx + dx < w and 0 <= cy + dy < h
                    and out[cy + dy][cx + dx] is not None]
            if cols:
                out[cy][cx] = tuple(sum(c[i] for c in cols) // len(cols)
                                     for i in range(3))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if (0 <= nx < w and 0 <= ny < h and bad[ny][nx]
                            and out[ny][nx] is None and not inq[ny][nx]):
                        inq[ny][nx] = True
                        q.append((nx, ny))
        for y in range(h):
            for x in range(w):
                if bad[y][x] and out[y][x] is not None:
                    a = alpha[y][x]
                    px[x, y] = (out[y][x][0], out[y][x][1], out[y][x][2], a)
                elif bad[y][x]:
                    px[x, y] = (px[x, y][0], px[x, y][1], px[x, y][2], 0)
    return img


def count_colours(cell_img):
    """(green, blue, orange, cream) counts in the opaque (a>=128) area."""
    w, h = cell_img.size
    px = cell_img.load()
    counts = [0, 0, 0, 0]
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            if is_strong_green((r, g, b)):
                counts[0] += 1
            if is_strong_blue((r, g, b)):
                counts[1] += 1
            if is_orange_box((r, g, b)):
                counts[2] += 1
            if is_cream((r, g, b)):
                counts[3] += 1
    return counts


# --------------------------------------------------------------------------
# preview

def make_preview(sheet, path):
    scale = 2
    big = sheet.resize((sheet.width * scale, sheet.height * scale),
                       RESAMPLE_NEAREST)
    # mid-green checker
    sq = 16
    checker = Image.new("RGB", big.size)
    cp = checker.load()
    for y in range(big.height):
        for x in range(big.width):
            cp[x, y] = ((96, 146, 84) if ((x // sq) + (y // sq)) % 2 == 0
                        else (70, 118, 62))
    checker.paste(big, (0, 0), big)

    label_w = 110
    preview = Image.new("RGB", (label_w + checker.width, checker.height),
                        (52, 66, 48))
    preview.paste(checker, (label_w, 0))
    draw = ImageDraw.Draw(preview)
    try:
        font = ImageFont.load_default(size=30)
    except TypeError:
        font = ImageFont.load_default()
    row_h = checker.height // 8
    for i, name in enumerate(API_ROWS):
        ty = i * row_h + row_h // 2
        try:
            bbox = draw.textbbox((0, 0), name, font=font)
            th = bbox[3] - bbox[1]
            tw = bbox[2] - bbox[0]
        except Exception:
            th, tw = 20, 60
        draw.text(((label_w - tw) // 2, ty - th // 2), name,
                  fill=(240, 244, 230), font=font)
        draw.line([(0, i * row_h), (label_w + checker.width, i * row_h)],
                  fill=(40, 52, 38), width=1)
    preview.save(path)


# --------------------------------------------------------------------------

def main(argv=None):
    root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser(
        description="Cut the forager walk spec sheet into a sprite sheet.")
    ap.add_argument("--src", default=str(
        root / "assets/source/sprites/era1_stone_age/units/"
        "forager_walk_8dir_8f_source.png"))
    ap.add_argument("--sheet", default=str(
        root / "assets/source/samples/villager_walk.png"))
    ap.add_argument("--json", default=str(
        root / "assets/source/samples/villager_walk.json"))
    ap.add_argument("--preview", default=str(
        root / "tasks/sprites/preview.png"))
    ap.add_argument("--no-preview", action="store_true")
    args = ap.parse_args(argv)

    src_path = Path(args.src)
    src = Image.open(src_path).convert("RGB")
    print(f"source: {src_path} {src.width}x{src.height}")

    col_lines, row_lines = detect_grid(src.convert("L"))
    print("column grid lines (x spans):",
          [f"{a}-{b}" for a, b in col_lines])
    print("row grid lines (y spans):   ",
          [f"{a}-{b}" for a, b in row_lines])

    inset = 3
    # Segment every source cell; figures[src_row][frame]
    figures = {}
    info = {}
    for sr, sname in enumerate(SRC_ROWS):
        for frame in range(8):
            left = col_lines[frame][1] + 1 + inset
            right = col_lines[frame + 1][0] - inset
            top = row_lines[sr][1] + 1 + inset
            bottom = row_lines[sr + 1][0] - inset
            rgba, mask = segment_cell(src, (left, top, right, bottom))
            pivot_x, pivot_y, bbox = pivot_of(mask)
            figures[(sr, frame)] = (rgba, mask)
            info[(sr, frame)] = {
                "bbox": bbox, "pivot": (pivot_x, pivot_y),
                "height": bbox[3] - bbox[1] + 1,
                "width": bbox[2] - bbox[0] + 1,
                "pivot_to_top": pivot_y - bbox[1],
            }
        print(f"segmented source row WALK_{sname}", flush=True)

    max_ptt = max(v["pivot_to_top"] for v in info.values())
    max_w = max(v["width"] for v in info.values())
    scale = min((PIVOT_Y - MARGIN) / max_ptt, (CELL - 2 * MARGIN) / max_w)
    print(f"common scale: {scale:.4f} "
          f"(max pivot-to-top {max_ptt:.0f}px -> top margin {MARGIN}px; "
          f"max width {max_w}px)")

    sheet = Image.new("RGBA", (CELL * 8, CELL * 8), (0, 0, 0, 0))
    report = []
    spreads = {}
    for api_row, dname in enumerate(API_ROWS):
        sr = SRC_ROWS.index(dname)
        pivots_out = []
        for frame in range(8):
            rgba, mask = figures[(sr, frame)]
            v = info[(sr, frame)]
            bbox = v["bbox"]
            fig_img, _submask = extend_rgb(rgba, mask, bbox)
            pivot_rel = (v["pivot"][0] - bbox[0], v["pivot"][1] - bbox[1])
            cell, _ox, _oy = render_cell(fig_img, pivot_rel, scale)
            cell = repaint_annotation_colours(cell)
            sheet.paste(cell, (frame * CELL, api_row * CELL))
            counts = count_colours(cell)
            meas_x, meas_y, _ = pivot_of(cell_mask(cell))
            pivots_out.append((int(round(meas_x)), int(round(meas_y))))
            report.append({
                "dir": dname, "frame": frame, "src_row": sr,
                "height": v["height"], "pivot_before": v["pivot"],
                "counts": counts,
            })
        spreads[dname] = (
            max(p[0] for p in pivots_out) - min(p[0] for p in pivots_out),
            max(p[1] for p in pivots_out) - min(p[1] for p in pivots_out),
        )

    sheet_path = Path(args.sheet)
    sheet_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(sheet_path)
    print(f"wrote {sheet_path} {sheet.width}x{sheet.height}")

    try:
        src_rel = str(src_path.resolve().relative_to(root))
    except ValueError:
        src_rel = str(src_path)
    meta = {
        "cellW": CELL, "cellH": CELL,
        "pivotX": PIVOT_X, "pivotY": PIVOT_Y,
        "directions": 8, "frames": 8, "fps": 16,
        "rowOrder": API_ROWS, "source": src_rel,
    }
    json_path = Path(args.json)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(meta, indent=2) + "\n")
    print(f"wrote {json_path}")

    if not args.no_preview:
        preview_path = Path(args.preview)
        preview_path.parent.mkdir(parents=True, exist_ok=True)
        make_preview(sheet, preview_path)
        print(f"wrote {preview_path}")

    print("\nper-cell report (output order; pivot_before in source cell "
          "crop coords; counts are G/B/O/C in opaque output pixels):")
    print("dir frame src      h  pivot_before      G  B  O  C")
    for r in report:
        g, b, o, c = r["counts"]
        px, py = r["pivot_before"]
        print(f"{r['dir']:<3} {r['frame']:<5} "
              f"r{r['src_row']}c{r['frame']:<3} {r['height']:<4} "
              f"({px:6.1f},{py:5.0f})   {g:<3}{b:<3}{o:<3}{c:<3}")
    print("\nper-direction pivot spread after alignment (px, rounded):")
    for dname in API_ROWS:
        dx, dy = spreads[dname]
        print(f"  {dname:<3} dx={dx} dy={dy}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

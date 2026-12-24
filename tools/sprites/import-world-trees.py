#!/usr/bin/env python3
"""Import the new world-tree sprite sheets into cut-out static atlases.

Usage:
  python3 tools/sprites/import-world-trees.py <source-dir> [--preview-dir DIR] [--no-write]

<source-dir> holds the two supplied sheets (RGB, flat dark navy background with faint
isometric gridlines, baked grass/soil diamond pads under every tree):
  51B26D5B-341C-4358-BF09-7607945CF2EB.png -> ancient_oak_tree, tall_pine_conifer, birch_tree,
                                              primeval_cycad_palm, dead_gnarled_tree
  9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png -> lush_emerald_oak, golden_autumn_oak, crimson_red_maple,
                                              pink_cherry_blossom, deep_green_pine, frosted_snow_pine,
                                              pale_silver_birch, drooping_willow, tropical_palm,
                                              twisted_dead_tree

For each tree the script:
  * keys the navy background by connectivity from the crop border (so dark bark/foliage survives);
  * removes the baked ground pad (grass / soil / snow diamond + rim + edge tufts) by connectivity
    from the pad edge/ring, keeping trunk and roots;
  * un-blends navy fringe pixels on the silhouette;
  * writes assets/sprites/trees/<id>/atlas.png + atlas.json (compact-atlas/1, clip "static", dir "SW",
    one frame, rect top = crown top, pivotInRect = trunk base) and a matching entry in
    assets/sprites/index.json;
  * optionally writes enlarged previews on mid-green and magenta for visual QA.

Needs only Pillow (no numpy) so it runs with the stock python3.
"""
import argparse
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / 'assets/sprites/index.json'
OUT_DIR = ROOT / 'assets/sprites/trees'
PAD_MARGIN = 3  # px of source beyond the catalogue box kept around the sprite
BG = (27, 34, 44)  # sheet navy (measured median; gridlines are only slightly lighter)
DEBUG_MASK = None

# box = (x, y, w, h) of the item cell in the sheet; center/dw/dh = baked pad diamond (top face);
# base = approximate trunk/root ground-contact point (from tasks/.../artifacts/t1/sheets.json).
TREES = {
    'ancient_oak_tree': dict(sheet='51B26D5B-341C-4358-BF09-7607945CF2EB.png', box=(106, 240, 324, 365), center=(268, 534), dw=282, dh=141, base=(268, 556)),
    'tall_pine_conifer': dict(sheet='51B26D5B-341C-4358-BF09-7607945CF2EB.png', box=(489, 234, 282, 371), center=(630, 534), dw=282, dh=141, base=(630, 556)),
    'birch_tree': dict(sheet='51B26D5B-341C-4358-BF09-7607945CF2EB.png', box=(843, 237, 284, 369), center=(985, 534), dw=282, dh=141, base=(985, 557)),
    'primeval_cycad_palm': dict(sheet='51B26D5B-341C-4358-BF09-7607945CF2EB.png', box=(1198, 274, 289, 331), center=(1342, 534), dw=282, dh=141, base=(1342, 556)),
    'dead_gnarled_tree': dict(sheet='51B26D5B-341C-4358-BF09-7607945CF2EB.png', box=(1558, 290, 286, 316), center=(1701, 534), dw=282, dh=141, base=(1701, 557)),
    'lush_emerald_oak': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(159, 213, 197, 208), center=(258, 377), dw=172, dh=86, base=(258, 391)),
    'golden_autumn_oak': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(590, 211, 199, 210), center=(690, 377), dw=172, dh=86, base=(690, 391)),
    'crimson_red_maple': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(1035, 211, 174, 210), center=(1122, 377), dw=172, dh=86, base=(1122, 391)),
    'pink_cherry_blossom': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(1467, 214, 189, 207), center=(1562, 377), dw=172, dh=86, base=(1562, 391)),
    'deep_green_pine': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(1910, 206, 173, 215), center=(1996, 377), dw=172, dh=86, base=(1996, 391)),
    'frosted_snow_pine': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(2343, 207, 170, 214), center=(2428, 377), dw=172, dh=86, base=(2428, 391)),
    'pale_silver_birch': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(176, 517, 170, 198), center=(261, 671), dw=172, dh=86, base=(261, 685)),
    'drooping_willow': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(605, 529, 175, 186), center=(692, 671), dw=172, dh=86, base=(692, 685)),
    'tropical_palm': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(1036, 520, 173, 195), center=(1122, 671), dw=172, dh=86, base=(1122, 685)),
    'twisted_dead_tree': dict(sheet='9E8E2BF8-4FC9-48C9-B6E1-7651D3E0418D.png', box=(1474, 530, 178, 185), center=(1563, 671), dw=172, dh=86, base=(1563, 685)),
}
ORDER = list(TREES)


def is_bg(p):
    r, g, b = p
    return b >= r + 5 and b >= g + 2 and max(r, g, b) < 100


def lum(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def median_color(cols):
    n = len(cols)
    if not n:
        return (128, 128, 128)
    return tuple(sorted(c[k] for c in cols)[n // 2] for k in range(3))


def pad_family(med):
    r, g, b = med
    if g >= r + 2 and g >= b + 8:
        return 'grass'
    if lum(med) > 130 and b >= r:
        return 'snow'
    return 'soil'



def kmeans_palette(cols, k, iters=10):
    """Small deterministic k-means over RGB samples -> list of centres."""
    if not cols:
        return [(0, 0, 0)]
    uniq = {}
    for c in cols:
        q = (c[0] >> 2, c[1] >> 2, c[2] >> 2)
        uniq[q] = uniq.get(q, 0) + 1
    pts = sorted(((q[0] * 4 + 2, q[1] * 4 + 2, q[2] * 4 + 2) for q in uniq.keys()), key=lambda c: (lum(c), c))
    step = max(1, len(pts) // k)
    cent = [tuple(pts[min(len(pts) - 1, i * step)]) for i in range(k)]
    for _ in range(iters):
        sums = [[0, 0, 0, 0] for _ in cent]
        for p in cols:
            bi, bd = 0, 1e18
            for i, c in enumerate(cent):
                d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
                if d < bd:
                    bd, bi = d, i
            s = sums[bi]
            s[0] += p[0]
            s[1] += p[1]
            s[2] += p[2]
            s[3] += 1
        for i, c in enumerate(cent):
            if sums[i][3]:
                cent[i] = (sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3])
    return cent


def nearest_dist(p, pal):
    r, g, b = p
    best = 1e18
    for c in pal:
        d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2
        if d < best:
            best = d
    return best

def cut_tree(sheet, meta):
    """Return (RGBA Image cropped to the sprite, pivot_x, pivot_y, pad_family, pad_median)."""
    x0, y0, w, h = meta['box']
    X0 = max(0, x0 - PAD_MARGIN)
    Y0 = max(0, y0 - PAD_MARGIN)
    X1 = min(sheet.width, x0 + w + PAD_MARGIN)
    Y1 = min(sheet.height, y0 + h + PAD_MARGIN)
    cw, ch = X1 - X0, Y1 - Y0
    crop = sheet.crop((X0, Y0, X1, Y1)).convert('RGB')
    px = list(crop.get_flattened_data()) if hasattr(crop, 'get_flattened_data') else list(crop.getdata())
    N = cw * ch

    # --- 1. key navy background by connectivity from the crop border --------------------------------
    bg = bytearray(N)
    dq = deque()

    def seed(i):
        if not bg[i] and is_bg(px[i]):
            bg[i] = 1
            dq.append(i)

    for x in range(cw):
        seed(x)
        seed((ch - 1) * cw + x)
    for y in range(ch):
        seed(y * cw)
        seed(y * cw + cw - 1)
    while dq:
        i = dq.popleft()
        x, y = i % cw, i // cw
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < cw and 0 <= ny < ch:
                j = ny * cw + nx
                if not bg[j] and is_bg(px[j]):
                    bg[j] = 1
                    dq.append(j)

    # --- 2. remove the baked ground pad (diamond + rim + grass tufts) ---------------------------------
    cx = meta['center'][0] - X0
    cy = meta['center'][1] - Y0
    hw0 = meta['dw'] / 2.0
    hh0 = meta['dh'] / 2.0
    MARGIN = 5.0

    def pad_dd(x, y):
        return abs(x - cx) / hw0 + abs(y - cy) / hh0

    def in_pad(x, y, grow=MARGIN):
        return abs(x - cx) / (hw0 + grow) + abs(y - cy) / (hh0 + grow) <= 1.0

    def outside_tree_area(x, y):
        # A padded rectangle around the pad diamond that still encloses its rim and grass tufts
        # (<= ~14 px) but not the crown / low branches of the tree.
        return x < cx - hw0 - 20 or x > cx + hw0 + 20 or y < cy - hh0 - 20 or y > cy + hh0 + 20

    # Pad colour samples come from the lower triangle of the diamond, which no canopy/bough overlaps.
    ring = []
    for y in range(max(0, int(cy + 0.35 * hh0)), min(ch, int(cy + hh0) + 1)):
        for x in range(max(0, int(cx - hw0)), min(cw, int(cx + hw0) + 1)):
            i = y * cw + x
            if bg[i]:
                continue
            if pad_dd(x, y) <= 0.98:
                ring.append(px[i])
    med = median_color(ring)
    fam = pad_family(med)
    med_lum = lum(med)
    removed = bytearray(N)
    pad_pal = tree_pal = None

    if fam == 'soil':
        # Dirt pads share brown hues with the bark, so remove the pad topologically: grow from the
        # pad ring through non-outline pixels, stopping at the dark outlines that enclose trunk/roots.
        def barrier(p):
            # Bark/root fills sit at lum <= ~76, dirt-pad shadows at >= ~80; outlines lower still.
            return lum(p) < 78.0

        dq.clear()
        for y in range(max(0, int(cy - hh0)), min(ch, int(cy + hh0) + 1)):
            for x in range(max(0, int(cx - hw0)), min(cw, int(cx + hw0) + 1)):
                if not in_pad(x, y):
                    continue
                i = y * cw + x
                if bg[i] or removed[i] or pad_dd(x, y) > 0.95:
                    continue
                p = px[i]
                if barrier(p):
                    continue
                d = ((p[0] - med[0]) ** 2 + (p[1] - med[1]) ** 2 + (p[2] - med[2]) ** 2) ** 0.5
                if d < 36.0:
                    removed[i] = 1
                    dq.append(i)
        while dq:
            i = dq.popleft()
            x, y = i % cw, i // cw
            ref = px[i]
            for dy in (-1, 0, 1):
                ny = y + dy
                if ny < 0 or ny >= ch:
                    continue
                for dx in (-1, 0, 1):
                    nx = x + dx
                    if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                        continue
                    j = ny * cw + nx
                    if bg[j] or removed[j] or not in_pad(nx, ny):
                        continue
                    q = px[j]
                    if barrier(q):
                        continue
                    d = ((q[0] - ref[0]) ** 2 + (q[1] - ref[1]) ** 2 + (q[2] - ref[2]) ** 2) ** 0.5
                    if d < 44.0:
                        removed[j] = 1
                        dq.append(j)
    else:
        # Grass / snow pads: pad colours never occur on trunk or roots, so key them by connectivity
        # from the pad edge, then also drop pad-coloured pockets completely enclosed by roots.
        # Palette model: pad colours (from the pad ring) versus tree colours (crown above the
        # diamond + trunk column). A pixel inside the diamond is pad when it is closer to the pad
        # palette than to the tree palette, which keeps dark needles / snow-laden boughs intact.
        crown = []
        for y in range(max(0, int(cy - hh0 - 160)), max(0, int(cy - hh0 - 4))):
            for x in range(max(0, int(cx - hw0 - 10)), min(cw, int(cx + hw0 + 10))):
                i = y * cw + x
                if not bg[i]:
                    crown.append(px[i])
        for y in range(max(0, int(cy - hh0 - 80)), max(0, int(cy - hh0))):
            for x in range(max(0, int(cx - 0.2 * hw0)), min(cw, int(cx + 0.2 * hw0))):
                i = y * cw + x
                if not bg[i]:
                    crown.append(px[i])
        # trunk / root bark and pale birch bark never come from the crown sample of pines
        bark = []
        pale = []
        for y in range(ch):
            for x in range(cw):
                i = y * cw + x
                if bg[i]:
                    continue
                p = px[i]
                r, g, b = p
                if r > g + 7 and g > b + 3 and 24 < lum(p) < 195:
                    bark.append(p)
                elif lum(p) > 150 and abs(r - g) <= 14 and abs(g - b) <= 16 and b <= g + 6:
                    pale.append(p)
        pad_pal = kmeans_palette(ring, 14)
        tree_pal = kmeans_palette(crown, 24)
        if bark:
            tree_pal = tree_pal + kmeans_palette(bark, 6)
        if pale:
            tree_pal = tree_pal + kmeans_palette(pale, 4)
        if fam == 'snow':
            pad_pal = pad_pal + [med]

        def pad_like(p, dirt=False):
            dp = nearest_dist(p, pad_pal)
            dt = nearest_dist(p, tree_pal)
            if dp < 26.0:
                return True
            return dp < 44.0 and dp < dt + 4.0

        dq.clear()
        for y in range(max(0, int(cy - hh0 - MARGIN)), min(ch, int(cy + hh0 + MARGIN) + 1)):
            for x in range(max(0, int(cx - hw0 - MARGIN)), min(cw, int(cx + hw0 + MARGIN) + 1)):
                i = y * cw + x
                if bg[i] or removed[i] or not in_pad(x, y) or not pad_like(px[i]):
                    continue
                edge = False
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= cw or ny >= ch:
                        edge = True
                    elif bg[ny * cw + nx] or not in_pad(nx, ny):
                        edge = True
                    if edge:
                        break
                if edge:
                    removed[i] = 1
                    dq.append(i)
        while dq:
            i = dq.popleft()
            x, y = i % cw, i // cw
            for dy in (-1, 0, 1):
                ny = y + dy
                if ny < 0 or ny >= ch:
                    continue
                for dx in (-1, 0, 1):
                    nx = x + dx
                    if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                        continue
                    j = ny * cw + nx
                    if bg[j] or removed[j] or not in_pad(nx, ny):
                        continue
                    if pad_like(px[j]):
                        removed[j] = 1
                        dq.append(j)

        # Birches have no foliage down on the pad (canopy is well above): any green inside the diamond
        # around the white trunk is pad grass / dirt island, not the tree.
        if meta.get('_name') in ('birch_tree', 'pale_silver_birch'):
            for y in range(max(0, int(cy - hh0)), min(ch, int(cy + hh0) + 1)):
                for x in range(max(0, int(cx - hw0)), min(cw, int(cx + hw0) + 1)):
                    if not in_pad(x, y) or pad_dd(x, y) > 1.02:
                        continue
                    i = y * cw + x
                    if bg[i]:
                        continue
                    p = px[i]
                    r, g, b = p
                    if g >= r + 1 and g - b >= 20 and b < 115 and not (r > g + 5 and g > b + 1):
                        removed[i] = 1

        seen = bytearray(N)
        for start in range(N):
            if seen[start] or bg[start] or not pad_like(px[start], True):
                continue
            keep_outside = False
            touches_pad = False
            cells = []
            seen[start] = 1
            q = [start]
            for i in q:
                x, y = i % cw, i // cw
                cells.append(i)
                if outside_tree_area(x, y):
                    keep_outside = True
                elif pad_dd(x, y) <= 0.96:
                    touches_pad = True
                for dy in (-1, 0, 1):
                    ny = y + dy
                    if ny < 0 or ny >= ch:
                        continue
                    for dx in (-1, 0, 1):
                        nx = x + dx
                        if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                            continue
                        j = ny * cw + nx
                        if seen[j] or bg[j]:
                            continue
                        if pad_like(px[j], True):
                            seen[j] = 1
                            q.append(j)
            if touches_pad and not keep_outside:
                for i in cells:
                    removed[i] = 1

        if fam == 'snow':
            # Refine the snow pad: grow only through bright bluish snow where colour changes
            # smoothly (local diff < 22), so snowy boughs separated by dark needles stay intact.
            def snow_bright(p):
                return lum(p) > 118 and p[2] >= p[0] - 8 and p[2] >= p[1] - 6

            changed = True
            while changed:
                changed = False
                for y in range(max(0, int(cy - hh0 - 4)), min(ch, int(cy + hh0 + 6) + 1)):
                    for x in range(max(0, int(cx - hw0 - 4)), min(cw, int(cx + hw0 + 6) + 1)):
                        i = y * cw + x
                        if bg[i] or removed[i] or not in_pad(x, y, 4.0):
                            continue
                        p = px[i]
                        if not snow_bright(p):
                            continue
                        near = False
                        for dy in (-1, 0, 1):
                            ny = y + dy
                            if ny < 0 or ny >= ch:
                                continue
                            for dx in (-1, 0, 1):
                                nx = x + dx
                                if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                                    continue
                                j = ny * cw + nx
                                if not removed[j]:
                                    continue
                                q = px[j]
                                d = ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) ** 0.5
                                if d < 22.0:
                                    near = True
                                    break
                            if near:
                                break
                        if near:
                            removed[i] = 1
                            changed = True

    # --- 3. alpha mask, drop specks, keep the tree component(s) ----------------------------------------
    keep = bytearray(N)
    for i in range(N):
        if not bg[i] and not removed[i]:
            keep[i] = 1

    def drop_small(threshold):
        comp = bytearray(N)
        for start in range(N):
            if not keep[start] or comp[start]:
                continue
            comp[start] = 1
            q = [start]
            cells = [start]
            for i in q:
                x, y = i % cw, i // cw
                for dy in (-1, 0, 1):
                    ny = y + dy
                    if ny < 0 or ny >= ch:
                        continue
                    for dx in (-1, 0, 1):
                        nx = x + dx
                        if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                            continue
                        j = ny * cw + nx
                        if keep[j] and not comp[j]:
                            comp[j] = 1
                            q.append(j)
                            cells.append(j)
            if len(cells) < threshold:
                for j in cells:
                    keep[j] = 0

    drop_small(10)

    parent = list(range(N))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if not keep[i]:
                continue
            for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < cw and 0 <= ny < ch:
                    j = ny * cw + nx
                    if keep[j]:
                        ra, rb = find(i), find(j)
                        if ra != rb:
                            parent[ra] = rb

    # Keep components that reach outside the pad rectangle (crown / low branches), and central
    # trunk/root blobs that lost their junction to the pad flood (rim lines and tufts never score).
    x_lo, x_hi = cx - 0.17 * hw0, cx + 0.17 * hw0
    y_lo, y_hi = cy - 0.75 * hh0, cy + 0.95 * hh0
    crown_root = set()
    cent = {}
    bark = {}
    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if not keep[i]:
                continue
            r = find(i)
            if outside_tree_area(x, y):
                crown_root.add(r)
            if x_lo <= x <= x_hi and y_lo <= y <= y_hi:
                cent[r] = cent.get(r, 0) + 1
                p = px[i]
                warm = p[0] > p[1] + 6 and p[1] > p[2] + 2 and 24 < lum(p) < 200
                pale = lum(p) > 150 and abs(p[0] - p[1]) <= 14 and abs(p[1] - p[2]) <= 16 and p[2] <= p[1] + 6
                if warm or pale:
                    bark[r] = bark.get(r, 0) + 1
    for r, n in cent.items():
        if n >= 14 and bark.get(r, 0) >= 8:
            crown_root.add(r)
    for i in range(N):
        if keep[i] and find(i) not in crown_root:
            keep[i] = 0

    # --- 4. remove everything pad-coloured in the rim / tuft band around the diamond ---------------
    # The pad is a stepped diamond with a dark rim line and grass tufts reaching ~15 px outside the
    # ideal edge. Keep only genuine tree pixels there: warm bark/root tips, saturated foliage, and
    # (for snow pads) dark needles. Anything neutral/olive/pad-coloured is rim or tuft.
    def warm_bark(p):
        return p[0] > p[1] + 5 and p[1] >= p[2] + 1 and lum(p) < 210

    def pale_bark(p):
        return lum(p) > 150 and abs(p[0] - p[1]) <= 16 and abs(p[1] - p[2]) <= 18 and p[2] <= p[1] + 8

    def dark_neutral(p):
        return lum(p) < 72 and (max(p) - min(p)) < 24

    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if not keep[i] or outside_tree_area(x, y):
                continue
            dd = pad_dd(x, y)
            lo, hi = 0.90, (1.70 if fam == 'soil' else 1.32)
            if not (lo <= dd <= hi):
                continue
            p = px[i]
            if warm_bark(p) or pale_bark(p):
                continue
            if fam != 'soil' and dark_neutral(p):
                keep[i] = 0
                continue
            if fam == 'grass':
                # saturated foliage (pine needles / leaves) is tree; pad face, dirt and rim are yellow-green
                if p[1] - p[0] < 18:
                    keep[i] = 0
            elif fam == 'soil':
                # only the golden autumn oak has green foliage dipping over its dirt pad
                if meta.get('_name') != 'golden_autumn_oak' or p[1] - p[0] < 18:
                    keep[i] = 0
            else:  # snow / ice pad: keep dark saturated needles, drop bright snow
                if not ((max(p) - min(p)) >= 26 and p[1] >= p[0] - 4):
                    keep[i] = 0

    if fam == 'soil' and meta.get('_name') in ('dead_gnarled_tree', 'twisted_dead_tree'):
        # These leafless trees have no limbs near the upper diamond edge; warm dirt clods / tufts
        # there look exactly like bark, so remove the whole upper-edge band (root tips sit at dd<1
        # near the base, branches well above dd 1.45).
        for y in range(ch):
            for x in range(cw):
                i = y * cw + x
                if not keep[i] or outside_tree_area(x, y):
                    continue
                dd = pad_dd(x, y)
                if 1.02 <= dd <= 2.20 and cy - 0.95 * hh0 <= y <= cy + 0.25 * hh0 and abs(x - cx) > 0.35 * hw0:
                    keep[i] = 0

    if fam == 'soil':
        # Dirt-pad tufts along the upper diamond edges are thin warm strokes that look like bark.
        # Peel thin strands in the upper edge zone (branches there are much thicker; only 2-3 px
        # of twig / root tips are trimmed).
        for _ in range(3):
            drop = []
            for y in range(ch):
                for x in range(cw):
                    i = y * cw + x
                    if not keep[i] or outside_tree_area(x, y):
                        continue
                    dd = pad_dd(x, y)
                    if not (1.02 <= dd <= 1.75) or y > cy + 0.3 * hh0:
                        continue
                    n = 0
                    for dy in (-1, 0, 1):
                        ny = y + dy
                        if ny < 0 or ny >= ch:
                            continue
                        for dx in (-1, 0, 1):
                            nx = x + dx
                            if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                                continue
                            if keep[ny * cw + nx]:
                                n += 1
                    if n <= 3:
                        drop.append(i)
            if not drop:
                break
            for i in drop:
                keep[i] = 0

    # Only the tree itself remains: drop any detached pad slivers / stray grass tufts.
    best_cells = None
    seen = bytearray(N)
    for start in range(N):
        if not keep[start] or seen[start]:
            continue
        seen[start] = 1
        q = [start]
        cells = [start]
        for i in q:
            x, y = i % cw, i // cw
            for dy in (-1, 0, 1):
                ny = y + dy
                if ny < 0 or ny >= ch:
                    continue
                for dx in (-1, 0, 1):
                    nx = x + dx
                    if nx < 0 or nx >= cw or (dx == 0 and dy == 0):
                        continue
                    j = ny * cw + nx
                    if keep[j] and not seen[j]:
                        seen[j] = 1
                        q.append(j)
                        cells.append(j)
        if best_cells is None or len(cells) > len(best_cells):
            best_cells = cells
    keep2 = bytearray(N)
    for i in (best_cells or []):
        keep2[i] = 1
    keep = keep2

    drop_small(12)

    if DEBUG_MASK is not None:
        vis = Image.new('RGB', (cw, ch), (255, 0, 255))
        vp = vis.load()
        opx = crop.load()
        for y in range(ch):
            for x in range(cw):
                i = y * cw + x
                if bg[i]:
                    vp[x, y] = (40, 40, 40)
                elif keep[i]:
                    vp[x, y] = opx[x, y]
                elif removed[i]:
                    vp[x, y] = (0, 220, 220)
                else:
                    vp[x, y] = (255, 220, 0)
        vis.resize((cw * 2, ch * 2), Image.NEAREST).save(DEBUG_MASK + '/' + meta['_name'] + '.png')

    # --- 5. fringe cleanup (un-blend navy on silhouette pixels) ----------------------------------------
    alpha = bytearray(255 if keep[i] else 0 for i in range(N))
    out_px = list(px)

    def opq(x, y):
        return 0 <= x < cw and 0 <= y < ch and keep[y * cw + x]

    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if not keep[i]:
                continue
            if opq(x - 1, y) and opq(x + 1, y) and opq(x, y - 1) and opq(x, y + 1):
                continue
            p = px[i]
            best = None
            bd = -1
            for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                nx, ny = x + dx, y + dy
                if opq(nx, ny):
                    q = px[ny * cw + nx]
                    d = (q[0] - BG[0]) ** 2 + (q[1] - BG[1]) ** 2 + (q[2] - BG[2]) ** 2
                    if d > bd:
                        bd = d
                        best = q
            if best is None or bd < 400:
                continue
            vx, vy, vz = best[0] - BG[0], best[1] - BG[1], best[2] - BG[2]
            ux, uy, uz = p[0] - BG[0], p[1] - BG[1], p[2] - BG[2]
            a = (ux * vx + uy * vy + uz * vz) / float(bd)
            if a <= 0.08 or a >= 0.88:
                continue
            rx, ry, rz = p[0] - (BG[0] + a * vx), p[1] - (BG[1] + a * vy), p[2] - (BG[2] + a * vz)
            if (rx * rx + ry * ry + rz * rz) ** 0.5 > 13:
                continue  # real outline / dark pixel, not a background blend
            cr = min(255, max(0, int(round(BG[0] + ux / a))))
            cg = min(255, max(0, int(round(BG[1] + uy / a))))
            cb = min(255, max(0, int(round(BG[2] + uz / a))))
            out_px[i] = (cr, cg, cb)
            alpha[i] = int(round(255 * a))

    # --- 6. crop to alpha bbox ------------------------------------------------------------------------
    minx, miny, maxx, maxy = cw, ch, -1, -1
    for y in range(ch):
        for x in range(cw):
            if alpha[y * cw + x] > 0:
                if x < minx:
                    minx = x
                if x > maxx:
                    maxx = x
                if y < miny:
                    miny = y
                if y > maxy:
                    maxy = y
    if maxx < 0:
        raise RuntimeError('empty cutout')
    W, H = maxx - minx + 1, maxy - miny + 1
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    dst = img.load()
    for y in range(H):
        for x in range(W):
            i = (y + miny) * cw + (x + minx)
            a = alpha[i]
            if a > 0:
                r, g, b = out_px[i]
                dst[x, y] = (r, g, b, a)

    pvx = min(max(int(round(meta['base'][0] - X0 - minx)), 0), W - 1)
    pvy = min(max(int(round(meta['base'][1] - Y0 - miny)), 0), H - 1)
    return img, pvx, pvy, fam, med


def make_preview(sprites, bg, path, scale=2):
    """Side-by-side contact sheet of cutouts on a flat background for QA."""
    pad = 8
    gap = 14
    W = sum(im.width for im, _, _, _ in sprites) + gap * (len(sprites) + 1)
    H = max(im.height for im, _, _, _ in sprites) + pad * 2 + 6
    out = Image.new('RGB', (W, H), bg)
    x = gap
    for im, pvx, pvy, _ in sprites:
        base = Image.new('RGBA', im.size, bg + (255,))
        base.alpha_composite(im)
        top = pad + (H - pad * 2 - 6 - im.height) // 2
        out.paste(base.convert('RGB'), (x, top))
        for d in range(-5, 6):
            for px_, py_ in ((x + pvx + d, top + pvy), (x + pvx, top + pvy + d)):
                if 0 <= px_ < W and 0 <= py_ < H:
                    out.putpixel((px_, py_), (255, 0, 0))
        x += im.width + gap
    out = out.resize((out.width * scale, out.height * scale), Image.NEAREST)
    out.save(path)


def write_atlas(tree_id, im, pvx, pvy):
    d = OUT_DIR / tree_id
    d.mkdir(parents=True, exist_ok=True)
    im.save(d / 'atlas.png')
    H = im.height
    ppt = round(H / 0.92, 2)  # world height ~0.92 units, like the previous tree bakes
    meta = {
        'schema': 'compact-atlas/1',
        'kind': 'static',
        'mode': 'variants',
        'category': 'trees',
        'id': tree_id,
        'cell': {'w': im.width, 'h': im.height},
        'pxPerTile': ppt,
        'image': 'atlas.png',
        'size': {'w': im.width, 'h': im.height},
        'dirs': ['SW'],
        'clips': {'static': 1},
        'frames': [{
            'clip': 'static',
            'dir': 'SW',
            'frame': 0,
            'rot': 0,
            'x': 0, 'y': 0, 'w': im.width, 'h': im.height,
            'pivotInRect': {'x': pvx, 'y': pvy},
            'heightPx': H,
            'clipped': False,
        }],
    }
    (d / 'atlas.json').write_text(json.dumps(meta, indent=1) + '\n')
    return (d / 'atlas.png').stat().st_size, ppt


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('source', nargs='?', help='folder holding the supplied tree sheets')
    ap.add_argument('--preview-dir', help='write enlarged QA previews (green + magenta) here')
    ap.add_argument('--debug-dir', help='write pad/bg mask overlays here (QA only)')
    ap.add_argument('--no-write', action='store_true', help='cut and preview only; do not touch assets')
    args = ap.parse_args()
    if not args.source:
        ap.error('source folder is required')
    src = Path(args.source)
    sheets = {}
    for meta in TREES.values():
        sh = meta['sheet']
        if sh not in sheets:
            p = src / sh
            if not p.exists():
                sys.exit('missing source sheet: ' + str(p))
            sheets[sh] = Image.open(p).convert('RGB')

    global DEBUG_MASK
    if args.debug_dir:
        Path(args.debug_dir).mkdir(parents=True, exist_ok=True)
        DEBUG_MASK = args.debug_dir
    results = []
    for name in ORDER:
        meta = dict(TREES[name], _name=name)
        im, pvx, pvy, fam, med = cut_tree(sheets[meta['sheet']], meta)
        results.append((name, im, pvx, pvy, fam, med))
        print(f"{name:22s} {im.width:3d}x{im.height:<3d} pivot=({pvx},{pvy}) pad={fam} med={med}")

    if args.preview_dir:
        pd = Path(args.preview_dir)
        pd.mkdir(parents=True, exist_ok=True)
        sprites = [(im, pvx, pvy, name) for name, im, pvx, pvy, _, _ in results]
        make_preview(sprites, (96, 140, 72), pd / 'cutouts-green.png', 2)
        make_preview(sprites, (255, 0, 255), pd / 'cutouts-magenta.png', 2)
        for name, im, pvx, pvy, _, _ in results:
            for tag, bg in (('green', (96, 140, 72)), ('magenta', (255, 0, 255))):
                make_preview([(im, pvx, pvy, name)], bg, pd / f'_cut_{name}_{tag}.png', 3)

    if args.no_write:
        return
    idx = json.loads(INDEX.read_text())
    entries = idx['entries']
    for name, im, pvx, pvy, _, _ in results:
        nbytes, ppt = write_atlas(name, im, pvx, pvy)
        entries['trees/' + name] = {
            'category': 'trees',
            'dir': 'trees/' + name + '/',
            'era': None,
            'kind': 'static',
            'clips': {'static': 1},
            'dirs': ['SW'],
            'bytes': nbytes,
            'pivot': {'x': pvx, 'y': pvy},
            'cell': {'w': im.width, 'h': im.height},
            'pxPerUnit': ppt,
            'worldSize': [round(im.width / ppt, 4), round(im.height / ppt, 4), 0],
            'root': 'trunk',
        }
    INDEX.write_text(json.dumps(idx, indent=1) + '\n')
    print('wrote', len(results), 'tree atlases + index entries')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Cut the 12 Stone Age buildings out of the supplied 7511 sheet.

Usage: python3 tools/sprites/import-world-buildings.py <source.png> [outdir]

The source sheet is RGB on a flat dark-navy ground with faint gridlines and a
white caption under every item.  Each item sits on a baked flat grass/earth pad.
We key by connectivity from the cell border (navy / gridline pixels only), so
dark doorways, dark wood and dark interiors stay opaque, then decontaminate the
anti-aliased navy fringe and feather the outer rim of the ground pad so it sits
softly on the game's terrain instead of reading as a hard-edged floating slab.
Outputs one transparent PNG per item plus a small JSON report of measured pad
bounds (used to tune anchor/scale).
"""
import json
import math
import os
import sys
from collections import deque
from PIL import Image

# Item name -> crop box (x, y, w, h) in the 2688x1512 source sheet.
# Boxes come from artifacts/t1/sheets.json; a few px margin is added below.
# (art item, crop box, output filename, mapped era-0 building id or None, footprint (w,h))
# Only Stone-Age-buildable buildings with a matching function are mapped; the
# rest are still exported (art-named PNG) but stay unmapped:
#   archery_range (mapper of archery_stone_thrower_range) is Bronze Age;
#   monastery / quarry_camp are later eras; spearman_hut_armory duplicates
#   barracks (already mapped from warrior_training_camp); tribal_hut_upgraded
#   has no upgrade variant of mud_hut in the simulation.
ITEMS = [
    ("chieftains_lodge",              (88, 145, 585, 416), "civic_center_v2.png",               "civic_center", (3, 3)),
    ("warrior_training_camp",         (761, 181, 578, 379), "barracks_v2.png",                  "barracks",     (3, 2)),
    ("archery_stone_thrower_range",   (1412, 224, 573, 337), "archery_stone_thrower_range.png", None,          None),
    ("tribal_hut_basic",              (2144, 231, 373, 307), "mud_hut_v2.png",                   "mud_hut",      (1, 1)),
    ("tribal_hut_upgraded",           (159, 649, 437, 342), "tribal_hut_upgraded.png",          None,           None),
    ("spearman_hut_armory",           (773, 653, 490, 342), "spearman_hut_armory.png",          None,           None),
    ("watchtower",                    (1547, 643, 268, 351), "watch_tower_v2.png",               "watch_tower",  (1, 1)),
    ("storage_pit_granary",           (2084, 655, 474, 340), "storage_pit_v2.png",               "storage_pit",  (2, 2)),
    ("shaman_hut_totem_shrine",       (128, 1073, 482, 355), "shaman_hut_totem_shrine.png",      None,           None),
    ("hunting_lodge_smokehouse",      (781, 1074, 478, 352), "granary_v2.png",                   "granary",      (2, 2)),
    ("stone_flint_quarry",            (1428, 1116, 490, 309), "stone_flint_quarry.png",           None,           None),
    ("palisade_wall_gate",            (2101, 1071, 455, 350), "palisade_gate_v2.png",             "palisade_gate",(1, 1)),
]

BASE_BG = (31, 39, 48)
# Feather width (px in source art) for the baked pad rim.  Scales with pad size below.
PAD_FEATHER = 11


def is_bg_like(p):
    """True for the flat navy background and its faint blue gridlines/vignette.

    Background is strongly blue-shifted (b - r ~= 16-18); dark building pixels
    (brown wood, dark doorways, neutral stone) are not (b - r <= 5).
    """
    r, g, b = p
    return max(p) < 120 and (b - r) >= 8 and (b - g) >= 2


def is_grass(p):
    r, g, b = p
    return g >= r - 4 and g > b + 14 and g > 55


def is_earth(p):
    """Bare earth of the pad / worn yard.

    Deliberately narrower than "any brown": thatch roofs, tan hut walls and
    timber posts are darker/less blue (b < 84) or much yellower (g - b > 60)
    than the dusty earth, so they are not mistaken for pad.
    """
    r, g, b = p
    if r < 135 or g < 110 or b < 84:
        return False
    if not (4 <= r - g <= 45):
        return False
    return 28 <= g - b <= 60


def is_pad_outline(p):
    # Dark, low-saturation contour pixels that ring the baked grass/dirt pad.
    r, g, b = p
    return max(p) <= 95 and (max(p) - min(p)) <= 32 and not is_bg_like(p)


def process_item(img, box, name, outfile):
    x0, y0, w, h = box
    pad = 12
    cx0 = max(0, x0 - pad)
    cy0 = max(0, y0 - pad)
    cx1 = min(img.width, x0 + w + pad)
    cy1 = min(img.height, y0 + h + pad)
    cell = img.crop((cx0, cy0, cx1, cy1)).convert("RGB")
    W, H = cell.size
    px = cell.load()

    # 1. Background connectivity from the cell border (navy + gridlines only).
    bg = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            bg[y][x] = is_bg_like(px[x, y])

    exterior = [[False] * W for _ in range(H)]
    dq = deque()
    for x in range(W):
        for y in (0, H - 1):
            if bg[y][x] and not exterior[y][x]:
                exterior[y][x] = True
                dq.append((x, y))
    for y in range(H):
        for x in (0, W - 1):
            if bg[y][x] and not exterior[y][x]:
                exterior[y][x] = True
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and not exterior[ny][nx] and bg[ny][nx]:
                exterior[ny][nx] = True
                dq.append((nx, ny))

    # Enclosed navy holes (between fence stakes, under platforms, between legs):
    # clear navy-like components that are not connected to the exterior, but only
    # when the component is clearly background-coloured (never dark interiors).
    seen = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if exterior[y][x] or seen[y][x] or not bg[y][x]:
                continue
            comp = []
            dq = deque([(x, y)])
            seen[y][x] = True
            while dq:
                ax, ay = dq.popleft()
                comp.append((ax, ay))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = ax + dx, ay + dy
                    if 0 <= nx < W and 0 <= ny < H and not seen[ny][nx] and bg[ny][nx] and not exterior[ny][nx]:
                        seen[ny][nx] = True
                        dq.append((nx, ny))
            if len(comp) >= 4:
                # Must be flat navy / gridline background (not a dark interior and
                # not bluish-grey stone highlights such as the quarry flint).
                n = len(comp)
                sr = sum(px[ax, ay][0] for ax, ay in comp) / n
                sg = sum(px[ax, ay][1] for ax, ay in comp) / n
                sb = sum(px[ax, ay][2] for ax, ay in comp) / n
                dist_bg = abs(sr - BASE_BG[0]) + abs(sg - BASE_BG[1]) + abs(sb - BASE_BG[2])
                if dist_bg <= 24 and sb - sr >= 11 and sb >= sg + 4:
                    for ax, ay in comp:
                        exterior[ay][ax] = True

    # 2. Ground pad rim mask.  The pad is the dusty earth / ragged grass rim
    # under the building, plus its dark 1-2 px contour.  We never need a flood
    # fill here: only pixels close to the outside can be rim, and building
    # thatch/walls/wood are excluded by the narrow earth classifier and by a
    # neighbourhood check for bright materials (stone, pots, bone).
    opaque_xs = [x for y in range(H) for x in range(W) if not exterior[y][x]]
    opaque_ys = [y for y in range(H) for x in range(W) if not exterior[y][x]]
    if not opaque_xs:
        raise RuntimeError("empty cell for " + name)
    cx = (min(opaque_xs) + max(opaque_xs)) / 2.0
    pad_w = float(max(opaque_xs) - min(opaque_xs) + 1)
    pad_h = pad_w / 2.0
    bottom_y = float(max(opaque_ys))
    cy = bottom_y - pad_h / 2.0
    padmask = [[False] * W for _ in range(H)]
    for y in range(int(H * 0.28), H):
        for x in range(W):
            if exterior[y][x]:
                continue
            p = px[x, y]
            ground_px = is_grass(p) or is_earth(p)
            outline_px = is_pad_outline(p)
            if not (ground_px or outline_px):
                continue
            solid = 0
            ground_near = 0
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and not exterior[ny][nx]:
                        q = px[nx, ny]
                        if is_grass(q) or is_earth(q):
                            ground_near += 1
                        elif not is_pad_outline(q) and max(q) > 85:
                            solid += 1
            if solid >= 14:
                continue
            if outline_px and ground_near < 3:
                continue
            padmask[y][x] = True

    # 3. Distance from exterior background for opaque pixels (BFS).
    INF = 10 ** 9
    dist = [[INF] * W for _ in range(H)]
    dq = deque()
    for y in range(H):
        for x in range(W):
            if exterior[y][x]:
                dist[y][x] = 0
    for y in range(H):
        for x in range(W):
            if exterior[y][x]:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and not exterior[ny][nx] and dist[ny][nx] == INF:
                        dist[ny][nx] = 1
                        dq.append((nx, ny))
    while dq:
        x, y = dq.popleft()
        d = dist[y][x] + 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and not exterior[ny][nx] and dist[ny][nx] == INF:
                dist[ny][nx] = d
                dq.append((nx, ny))

    # 4. Build RGBA, decontaminate AA fringe against navy, feather pad rim.
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    op = out.load()
    # pad feather radius scaled slightly to pad size
    pad_xs = [x for y in range(H) for x in range(W) if padmask[y][x]]
    pad_ys = [y for y in range(H) for x in range(W) if padmask[y][x]]
    feather = max(5.0, min(13.0, pad_w * 0.022))

    bg_r, bg_g, bg_b = BASE_BG
    for y in range(H):
        for x in range(W):
            if exterior[y][x]:
                continue
            r, g, b = px[x, y]
            d = dist[y][x]
            a = 1.0
            cr, cg, cb = r, g, b

            # Decontaminate 1-2 px anti-aliased edge pixels that are blended
            # toward the navy background.
            if d <= 2 and (b - r) >= 3:
                # estimate foreground colour from the nearest interior pixels
                fr = fg = fb = 0.0
                fn = 0
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        nx, ny = x + dx, y + dy
                        if 0 <= nx < W and 0 <= ny < H and not exterior[ny][nx] and dist[ny][nx] >= d + 1:
                            q = px[nx, ny]
                            fr += q[0]; fg += q[1]; fb += q[2]; fn += 1
                if fn:
                    fr /= fn; fg /= fn; fb /= fn
                    vr, vg, vb = fr - bg_r, fg - bg_g, fb - bg_b
                    denom = vr * vr + vg * vg + vb * vb
                    if denom > 100:
                        t = ((r - bg_r) * vr + (g - bg_g) * vg + (b - bg_b) * vb) / denom
                        a = max(0.0, min(1.0, t))
                        cr, cg, cb = fr, fg, fb
                        if a < 0.2:
                            continue
            elif d == 1 and (b - r) >= 2:
                # No reliable interior estimate: drop heavy navy fringe pixels.
                if max(r, g, b) < 90 and (b - r) >= 5:
                    continue

            # Feather the baked ground pad rim so it blends into the terrain.
            if padmask[y][x]:
                if d <= 1:
                    continue
                # break up the ring with a deterministic hash so it is organic
                hsh = ((x * 73856093) ^ (y * 19349663) ^ (hash(name) & 0xffff)) & 0xffff
                jitter = 0.75 + 0.5 * (hsh / 65535.0)
                t = min(1.0, max(0.0, (d - 0.75) / (feather * jitter)))
                a *= t * t * (3.0 - 2.0 * t)

            if a <= 0.004:
                continue
            op[x, y] = (int(round(cr)), int(round(cg)), int(round(cb)), int(round(a * 255)))

    # 4b. Keep only the main connected cutout: drops the white caption under
    # each item and the corner watermark that fall inside a cell box.
    seen = [[False] * W for _ in range(H)]
    comps = []
    for y in range(H):
        for x in range(W):
            if seen[y][x] or op[x, y][3] <= 16:
                continue
            comp = []
            dq = deque([(x, y)])
            seen[y][x] = True
            while dq:
                ax, ay = dq.popleft()
                comp.append((ax, ay))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = ax + dx, ay + dy
                    if 0 <= nx < W and 0 <= ny < H and not seen[ny][nx] and op[nx, ny][3] > 16:
                        seen[ny][nx] = True
                        dq.append((nx, ny))
            comps.append(comp)
    dropped = []
    for comp in comps:
        cxs = [a[0] for a in comp]
        cys = [a[1] for a in comp]
        minx, maxx = min(cxs), max(cxs)
        miny, maxy = min(cys), max(cys)
        # White caption sits in the bottom ~9% of the cell below the pad; the
        # grey 4-point watermark sits in the bottom-right corner and can touch
        # the palisade-gate cell.  Detached art pieces (smoke wisps, hanging
        # bones/feathers) live elsewhere and must be kept.
        caption = miny >= H * 0.88
        watermark = minx >= W * 0.86 and miny >= H * 0.72
        tiny = len(comp) < 4
        if caption or watermark or tiny:
            dropped.append(len(comp))
            for ax, ay in comp:
                op[ax, ay] = (0, 0, 0, 0)

    # 5. Crop to the visible alpha bbox with a 2 px transparent margin.
    bbox = out.getbbox()
    if not bbox:
        raise RuntimeError("empty cutout for " + name)
    bx0, by0, bx1, by1 = bbox
    bx0 = max(0, bx0 - 2); by0 = max(0, by0 - 2)
    bx1 = min(W, bx1 + 2); by1 = min(H, by1 + 2)
    cropped = out.crop((bx0, by0, bx1, by1))
    outpath = outfile
    cropped.save(outpath)

    # Pad diamond bounds/centre in cutout pixel coordinates (for anchor/scale).
    return {
        "name": name,
        "file": outpath,
        "size": [cropped.width, cropped.height],
        "srcOrigin": [cx0 + bx0, cy0 + by0],
        "padBBox": [round(cx - pad_w / 2.0 - bx0, 1), round(cy - pad_h / 2.0 - by0, 1), round(pad_w, 1), round(pad_h, 1)],
        "padCenter": [round(cx - bx0, 1), round(cy - by0, 1)],
        "feather": round(feather, 2),
        "droppedComponents": dropped,
    }


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    src = sys.argv[1]
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    outdir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, "assets", "sprites", "buildings", "stone")
    report_path = sys.argv[3] if len(sys.argv) > 3 else None
    os.makedirs(outdir, exist_ok=True)
    img = Image.open(src)
    report = []
    for name, box, outname, building, footprint in ITEMS:
        outfile = os.path.join(outdir, outname)
        r = process_item(img, box, name, outfile)
        r["output"] = outname
        r["mappedTo"] = building
        if building and footprint:
            # On-screen pad width = padPx * scale * 1.2 equals the footprint
            # diamond width (w + h) * TILE_W/2 (TILE_W = 64, so 32 per axis).
            fw, fh = footprint
            target_w = (fw + fh) * 32.0
            pad_w_px = max(1.0, r["padBBox"][2])
            r["footprint"] = [fw, fh]
            r["anchorX"] = round(r["padCenter"][0] / r["size"][0], 4)
            r["anchorY"] = round(r["padCenter"][1] / r["size"][1], 4)
            r["scale"] = round(target_w / (1.2 * pad_w_px), 4)
        report.append(r)
        extra = ""
        if building:
            extra = f" -> {building} anchor=({r['anchorX']},{r['anchorY']}) scale={r['scale']}"
        print(f"{outname}: {r['size'][0]}x{r['size'][1]}{extra}")
    if report_path:
        os.makedirs(os.path.dirname(os.path.abspath(report_path)), exist_ok=True)
        with open(report_path, "w") as f:
            json.dump(report, f, indent=2)
    print("wrote", len(report), "cutouts to", outdir)


if __name__ == "__main__":
    main()

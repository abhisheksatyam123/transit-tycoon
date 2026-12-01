import sys
p='js/ui/tools/lineDrag.js'
s=open(p).read()
def rep(old,new,cnt=1):
    global s
    n=s.count(old)
    assert n==cnt,(n,old[:70])
    s=s.replace(old,new)
rep("import { bridgeTypesAvailable, bridgeCostMult } from '../../config/bridges.js';",
    "import { bridgeTypesAvailable, bridgeCostMult, bridgeType as bridgeTypeOf, bridgeSpanLimits } from '../../config/bridges.js';")
rep("  const bridgeChoice = () => { const c = bridgeChoices(); return c[bridgeSel % c.length]; };\n",
"""  const bridgeChoice = () => { const c = bridgeChoices(); return c[bridgeSel % c.length]; };
  // Road direction (V): 'reverse' flips one-way travel against the drag (sim: oneWayDir). Axis (R): piece orientation of
  // single-tile road clicks: 'auto' (from the cursor) | 'x' | 'y'.
  let dir = 'forward';
  let axis = 'auto';
  /** Bridge choices for the panel: index = bridgeSel (0 = auto), span limits heads included (bridges.js bridgeSpanLimits). */
  const bridgeInfo = () => bridgeChoices().map((c) => {
    if (c === 'auto') return { id: 'auto', name: 'Auto (fastest that fits)', speed: null, minLen: 0, maxLen: Infinity, costMult: null };
    const [minLen, maxLen] = bridgeSpanLimits(c);
    return { id: c.id, name: c.name, speed: c.speed, minLen, maxLen, costMult: bridgeCostMult(c) };
  });
  /** Single-tile road click with a pinned piece orientation (cmdTrack buildLine n===1 reads opts.axis). */
  const pinOpts = (x0, y0, x1, y1) => (o.layer === 'road' && axis !== 'auto' && x0 === x1 && y0 === y1 ? { axis } : {});
  /** Label + extra preview fields from a dry-run result (bridge name in the label; bad tiles for the ghost). */
  const resultFields = (res, plan) => {
    const bt = res && res.bridgeType ? bridgeTypeOf(res.bridgeType) : null;
    const summary = plan ? planSummary(plan) : '';
    const head = bt ? [summary, `${bt.name} bridge`].filter(Boolean).join(' · ') : summary;
    return { badTiles: res && res.badTiles, bridgeType: res && res.bridgeType ? res.bridgeType : null, head };
  };
""")
rep("  const roadOpts = () => {\n    if (o.layer !== 'road') return { highway: false };\n    const t = roadTypeCur();\n    return { highway: t.highway, lanes: t.lanes, roadType: t.id, upgrade };\n  };",
"  const roadOpts = () => {\n    if (o.layer !== 'road') return { highway: false };\n    const t = roadTypeCur();\n    return { highway: t.highway, lanes: t.lanes, roadType: t.id, upgrade, oneWayDir: dir };\n  };")
# preview()
rep("    const key = `${shape},${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${railSelOf()},${start.x},${start.y},${end.x},${end.y}`;\n    if (key !== lastKey) {\n      lastKey = key;\n      const res = build(app.game, start.x, start.y, end.x, end.y, { dryRun: true, plan: true, ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() });\n      const plan = res && Array.isArray(res.plan) ? res.plan : null;\n      lastResult = res && res.ok\n        ? { ok: true, label: ghostLabel(plan ? planSummary(plan) : '', money(res.cost || 0)), plan }\n        : { ok: false, label: (res && res.error) || 'Not possible', plan };\n    }",
"    const key = `${shape},${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${railSelOf()},${dir},${axis},${start.x},${start.y},${end.x},${end.y}`;\n    if (key !== lastKey) {\n      lastKey = key;\n      const res = build(app.game, start.x, start.y, end.x, end.y, { dryRun: true, plan: true, ...pinOpts(start.x, start.y, end.x, end.y), ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() });\n      const plan = res && Array.isArray(res.plan) ? res.plan : null;\n      const f = resultFields(res, plan);\n      lastResult = res && res.ok\n        ? { ok: true, label: ghostLabel(f.head, money(res.cost || 0)), plan, badTiles: f.badTiles, bridgeType: f.bridgeType }\n        : { ok: false, label: (res && res.error) || 'Not possible', plan, badTiles: f.badTiles, bridgeType: f.bridgeType };\n    }")
rep("      tiles, ok: lastResult.ok, label: lastResult.label,\n      ...(lastResult.plan ? { plan: lastResult.plan } : {}),",
"      tiles, ok: lastResult.ok, label: lastResult.label,\n      ...(lastResult.plan ? { plan: lastResult.plan } : {}),\n      ...(lastResult.badTiles ? { badTiles: lastResult.badTiles } : {}),\n      ...(lastResult.bridgeType ? { bridgeType: lastResult.bridgeType } : {}),")
# hover
rep("    const key = `${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${t.x},${t.y}`;\n    if (key !== hoverMemo.key) {\n      hoverMemo = { key, res: build(app.game, t.x, t.y, t.x, t.y, { dryRun: true, plan: true, ...roadOpts(),",
"    const key = `${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${dir},${axis},${t.x},${t.y}`;\n    if (key !== hoverMemo.key) {\n      hoverMemo = { key, res: build(app.game, t.x, t.y, t.x, t.y, { dryRun: true, plan: true, ...pinOpts(t.x, t.y, t.x, t.y), ...roadOpts(),")
rep("    const label = ok\n      ? ghostLabel(plan ? planSummary(plan) : '', money(res.cost || 0))\n      : ((res && res.error) || (upgrade && o.layer === 'road' ? 'No road to upgrade' : 'Not possible'));\n    const road = o.layer === 'road' && !o.direct?.();\n    app.renderer.overlay.preview = {\n      tiles: [t], ok, label,\n      ...(plan ? { plan } : {}),",
"    const f = resultFields(res, plan);\n    const label = ok\n      ? ghostLabel(f.head, money(res.cost || 0))\n      : ((res && res.error) || (upgrade && o.layer === 'road' ? 'No road to upgrade' : 'Not possible'));\n    const road = o.layer === 'road' && !o.direct?.();\n    app.renderer.overlay.preview = {\n      tiles: [t], ok, label,\n      ...(plan ? { plan } : {}),\n      ...(f.badTiles ? { badTiles: f.badTiles } : {}),\n      ...(f.bridgeType ? { bridgeType: f.bridgeType } : {}),")
# keys hint
rep("        keys.push(upgrade ? 'Upgrade: drag over road (G = build)' : 'G mode: Build (G = upgrade)');",
"        keys.push(upgrade ? 'Upgrade: drag over road (G = build)' : 'G mode: Build (G = upgrade)');\n        keys.push(`V one-way: ${dir === 'reverse' ? 'Reverse' : 'Along drag'} · R piece: ${axis === 'auto' ? 'Auto' : axis.toUpperCase()}`);")
# key handler: V and R (road only), before the Tab/h handler
rep("      if (o.layer === 'road' && (e.key === 'Tab' || e.key === 'h' || e.key === 'H')) {",
"""      if (o.layer === 'road' && (e.key === 'v' || e.key === 'V')) {
        dir = dir === 'forward' ? 'reverse' : 'forward';
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`One-way direction: ${dir === 'reverse' ? 'Reverse (against the drag)' : 'Along the drag'}`, 'info');
        return true;
      }
      if (o.layer === 'road' && (e.key === 'r' || e.key === 'R')) {
        axis = axis === 'auto' ? 'x' : axis === 'x' ? 'y' : 'auto';
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`Piece orientation: ${axis === 'auto' ? 'Auto (from cursor)' : axis.toUpperCase()}`, 'info');
        return true;
      }
      if (o.layer === 'road' && (e.key === 'Tab' || e.key === 'h' || e.key === 'H')) {""")
# up(): single-tile opts
rep("        opts = { axis: choosePiece(f.x - t.x + 0.5, f.y - t.y + 0.5) };\n      }\n",
"        opts = { axis: choosePiece(f.x - t.x + 0.5, f.y - t.y + 0.5) };\n      } else opts = pinOpts(s.x, s.y, t.x, t.y);\n")
# getOptions / setOption
rep("        bridgeSel,\n      };\n    },",
"        bridgeSel,\n        dir: o.layer === 'road' ? dir : 'forward',\n        axis: o.layer === 'road' ? axis : 'auto',\n        bridgeChoices: bridgeInfo(),\n      };\n    },")
rep("      } else if (key === 'bridgeSel') {\n        const idx = Number(value);\n        if (Number.isInteger(idx) && idx >= 0) bridgeSel = idx;\n      }",
"      } else if (key === 'bridgeSel') {\n        const idx = Number(value);\n        if (Number.isInteger(idx) && idx >= 0) bridgeSel = idx;\n      } else if (key === 'dir' && o.layer === 'road' && (value === 'forward' || value === 'reverse')) dir = value;\n      else if (key === 'axis' && o.layer === 'road' && (value === 'auto' || value === 'x' || value === 'y')) axis = value;")
s=s.replace("  const bridgeOpts = () =>","  const bridgeOpts = () =>")
open(p,'w').write(s)
print('ok')

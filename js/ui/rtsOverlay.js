// W14c: screen-space overlay for touch-first RTS commands: placement ghost (valid/invalid tiles) and rally flag.
// Pure 2D canvas on top of the map; pointer-events none so taps reach the map canvas.
export function createRtsOverlay({ container, getRenderer, getRts, getGame }) {
  const cv = document.createElement('canvas');
  cv.className = 'rts-overlay';
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6';
  container.append(cv);
  let raf = 0, dead = false;
  const proj = (r, fx, fy) => { const w = r.tileCenterScreen(fx, fy); return r.camera.worldToScreen(w.x, w.y); };
  function frame() {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const r = getRenderer?.(), rts = getRts?.();
    if (!r?.camera || !rts) return;
    const sel = rts.getSelection?.();
    const place = sel?.pendingBuildTypeId ? rts.getPlacement?.() : null;
    const st = getGame?.()?.state;
    let rally = null;
    if (sel?.selectedBuildingId != null && st?.civBuildings) {
      const b = st.civBuildings.find((x) => x && x.id === sel.selectedBuildingId);
      if (b?.rallyPoint) rally = b.rallyPoint;
    }
    const W = Math.round(cv.clientWidth), H = Math.round(cv.clientHeight);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (place) {
      for (const t of place.tiles) {
        const a = proj(r, t.x, t.y), b = proj(r, t.x + 1, t.y), c = proj(r, t.x + 1, t.y + 1), d = proj(r, t.x, t.y + 1);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
        const good = t.ok && place.ok;
        ctx.fillStyle = t.ok ? (place.ok ? 'rgba(74,222,128,.42)' : 'rgba(250,204,21,.38)') : 'rgba(248,113,113,.5)';
        ctx.fill();
        ctx.strokeStyle = good ? '#bbf7d0' : t.ok ? '#fde68a' : '#fecaca'; ctx.lineWidth = 1.5; ctx.stroke();
      }
      const m = proj(r, place.x + place.w / 2, place.y + place.h / 2);
      ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      const label = place.name + (place.ok ? '' : ' - ' + String(place.reason).replace(/_/g, ' '));
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(label, m.x, m.y - 6);
      ctx.fillStyle = place.ok ? '#dcfce7' : '#fecaca'; ctx.fillText(label, m.x, m.y - 6);
    }
    if (rally) {
      const q = proj(r, rally.x, rally.y);
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - 24); ctx.stroke();
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(q.x, q.y - 24); ctx.lineTo(q.x + 16, q.y - 19); ctx.lineTo(q.x, q.y - 13); ctx.closePath(); ctx.fill();
    }
  }
  raf = requestAnimationFrame(frame);
  return { canvas: cv, destroy() { dead = true; cancelAnimationFrame(raf); cv.remove(); } };
}

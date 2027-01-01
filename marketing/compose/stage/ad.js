// Themed still ad in the hero, grid, or rows arrangement.
LAYOUTS.ad = () => {
const A = S, L = LOOK[A.theme];
document.head.append(el('style', '', lookCss(A.theme)));
function shot(b, maxW, maxH) {
  const F = b.cover ? { w: maxW, h: maxH, e: 0 } : fit(b, maxW, maxH);
  return board(document.createDocumentFragment(), b, { ...F, radius: Math.min(24, L.radius * 0.55), shadow: L.dark && '0 14px 40px rgba(0,0,0,.45)' }).card;
}
const tile = (st = {}) => el('div', 'tile', '', { background: L.panel, borderRadius: L.radius * 0.8, ...st });
  const W = A.w, H = A.h;
  const story = A.size === 'story', sq = A.size === 'square';
  // Feed ads have little margin, so the motif sits in the top right corner only.
  root.innerHTML = story ? motif(A.theme, W, H, 130, 280) : motif(A.theme, W, H, 150, 0, true);
  const m = sq ? 52 : 60, gap = sq ? 24 : 32;
  const ad = el('div', 'ad', '', { left: m, right: m, top: story ? 160 : 50, bottom: story ? 305 : 50, gap });
  root.append(ad);
  const B = A.boards;
    const tag = `<span class="tag" style="background:${L.panel};color:${L.muted}">${L.label}</span>`;
  const top = el('div', 'top', logo(sq ? 38 : 44) + tag);
  if (story) { top.style.justifyContent = 'center'; top.style.gap = '22px'; }
  const headBox = el('div', '', '', { display: 'flex', flexDirection: 'column', gap: sq ? 14 : 18, textAlign: story ? 'center' : 'left', alignItems: story ? 'center' : 'flex-start' });
  if (A.arrange === 'hero') headBox.append(label(B[0], sq ? 32 : 38));
  const h1 = el('h1', '', A.head.replace(/\n/g, '<br>'), { fontSize: A.fs || (sq ? 68 : story ? 88 : 80) });
  headBox.append(h1);
  if (A.sub) headBox.append(el('div', 'sub muted', A.sub, { fontSize: sq ? 30 : 36 }));
  const area = el('div', 'area');
  const foot = el('div', 'foot', `<span class="pill" style="font-size:${sq ? 32 : 38}px">zolvery.com</span><span class="sub muted">${A.foot}</span>`);
  if (story) { foot.style.justifyContent = 'center'; foot.style.gap = '32px'; }

  ad.append(top, headBox, area, foot);
  const AW = area.clientWidth, AH = area.clientHeight;

  if (A.arrange === 'hero') {
    const t = tile({ inset: 0 }), p = B[0].cover ? 0 : sq ? 22 : 28;
    const s = shot(B[0], AW - 2 * p, AH - 2 * p);
    if (B[0].cover) { s.style.borderRadius = 0; s.style.boxShadow = 'none'; }
    t.append(s); area.append(t);
  } else if (A.arrange === 'grid') {
    const cols = A.cols || 2, rows = Math.ceil(B.length / cols), g = 26;
    const cw = (AW - g * (cols - 1)) / cols, chh = (AH - g * (rows - 1)) / rows;
    B.forEach((b, i) => {
      const c = el('div', 'cell', '', { left: (i % cols) * (cw + g), top: Math.floor(i / cols) * (chh + g), width: cw, height: chh });
      const t = tile(); c.append(t, label(b));
      if (b.line) c.append(el('div', 'line muted', b.line));
      area.append(c);
      const p = b.cover ? 0 : 16;
      const s = shot(b, t.clientWidth - 2 * p, t.clientHeight - 2 * p);
      if (b.cover) { s.style.borderRadius = 0; s.style.boxShadow = 'none'; }
      t.append(s);
    });
  } else if (A.arrange === 'rows') {
    // Board on one side, name and a line on the other.
    const g = 24, rh = (AH - g * (B.length - 1)) / B.length, bw = AW * (A.wide || 0.5);
    B.forEach((b, i) => {
      const t = tile({ left: 0, top: i * (rh + g), width: AW, height: rh });
      t.style.justifyContent = 'flex-start'; t.style.padding = '20px'; t.style.gap = '36px';
      if (L.dark) t.style.color = '#fff';
      area.append(t);
      const box = el('div', '', '', { width: bw, height: rh - 40, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' });
      box.append(shot(b, bw, rh - 40));
      const tx = el('div', '', '', { display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 16 });
      tx.append(label(b, 36), el('div', 'sub muted', b.line, { fontSize: 31, color: L.dark ? '#c8c8d0' : L.muted }));
      t.append(box, tx);
    });
  }
  if (h1.offsetHeight > parseFloat(h1.style.fontSize) * 1.04 * 3 + 4) issues.push('headline runs past three lines');
};

// Themed layout: a vertical trailer whose motif, corners, and motion come from look.js.
LAYOUTS.themed = () => {
const L = LOOK[S.theme];
if (!L) throw new Error(`unknown theme ${S.theme}. Try ${Object.keys(LOOK).join(', ')}`);
document.head.append(el('style', '', lookCss(S.theme)));
// How a board enters (p 0..1) and leaves (o 0..1) in each theme.
const MOVE = {
  whip: (e, p, o) => { const i = out5(p / 0.8); put(e, clamp(i * 3) * (1 - o), (1 - i) * 420 - o * 380, 0, 1, 0, (1 - i) * -8 + o * -6); },
  rise: (e, p, o) => { const i = out5(p); put(e, clamp(i * 2.2) * (1 - o), 0, (1 - i) * 160 - o * 90, 0.97 + 0.03 * i); },
  bounce: (e, p, o, k) => { const i = back(p, 1.7), d = k % 2 ? 1 : -1; put(e, clamp(p * 4) * (1 - o), (1 - out5(p)) * 260 * d - o * 200 * d, o * 40, 0.86 + 0.14 * i - 0.08 * o, (1 - i) * 9 * d - o * 6 * d); },
  settle: (e, p, o) => { const i = out5(p / 1.3); put(e, clamp(p * 2.2) * (1 - o), 0, (1 - i) * 50, 0.93 + 0.07 * i + 0.04 * o); },
  deal: (e, p, o) => { const i = out5(p / 1.1); put(e, clamp(i * 3) * (1 - o), (1 - i) * 380 - o * 340, (1 - i) * 260 + o * 120, 0.94 + 0.06 * i, (1 - i) * 16 - o * 12); },
};

function game(s, node, k) {
  const pad = s.pad ?? 30;
  // Tall boards take more of the frame; the text block moves up a little.
  const words = s.head.split(' ');
  const size = s.size || 80;
  const text = el('div', 'text', '', { top: 0 });
  const name = label(s, 42);
  const head = el('h1', '', words.map((x) => `<span class="w">${x}</span>`).join(' '), { fontSize: size });
  text.append(name, head); node.append(text);
  // Stack text, board, and caption between the safe margins.
  const th = text.offsetHeight, capH = s.cap ? 118 : 0, T0 = 236, T1 = 1616;
  const maxH = Math.min(1060, T1 - T0 - th - 40 - capH), maxW = 1000;
  const F = fit(s, maxW - 2 * pad, maxH - 2 * pad);
  const pw = Math.max(F.w + 2 * pad, shape(s) < 0.9 ? 0 : 1000), ph = F.h + 2 * pad;
  const y0 = T0 + th + 40 + Math.max(0, (T1 - T0 - th - 40 - capH - ph) * 0.4);
  text.style.top = y0 - 40 - th + 'px';
  const panel = el('div', 'panel', '', { left: (1080 - pw) / 2, top: y0, width: pw, height: ph, borderRadius: L.radius, background: L.panel });
  node.append(panel);
  const b = board(panel, s, { ...F, x: (pw - F.w) / 2, y: pad, radius: Math.min(28, L.radius * 0.6), shadow: L.dark && '0 20px 60px rgba(0,0,0,.5)' });
  const ws = [...head.querySelectorAll('.w')];
  let cap = null;
  if (s.cap) { cap = el('div', 'cap', `<div style="background:${L.ink};color:${L.bg};border-radius:${L.cap}px">${s.cap}</div>`, { top: y0 + ph + 30 }); node.append(cap); }
  return (t, first, prev, next) => {
    const last = next.type === 'end';
    b.draw(t);
    if (last) {
      const o = io((t - s.dur + 0.05) / 0.32);
      if (t > s.dur - 0.05) put(panel, 1 - o, -o * 110, 0, 1 - 0.03 * o); else MOVE[L.move](panel, t / 0.5, 0, k);
    } else MOVE[L.move](panel, first ? 9 : t / 0.5, io((t - s.dur + 0.2) / 0.26), k);
    let z = 1 + (s.zoom ?? 0.03) * clamp(t / s.dur);
    if (L.move === 'whip' && s.hit != null && t > s.hit) z += 0.035 * Math.exp(-(t - s.hit) * 7);
    if (L.move === 'bounce') z += 0.006 * Math.exp(-((t / S.beat) % 1) * 6);
    b.card.style.transform = `scale(${z})`;
    const q = last ? clamp((t - s.dur + 0.22) / 0.2) : clamp((t - s.dur + 0.2) / 0.16);
    const a = first ? 1 : out5(t / 0.5);
    put(name, a * (1 - q), 0, (1 - a) * 30 - q * 20);
    ws.forEach((e, j) => {
      const d = 0.03 + j * (L.move === 'rise' ? 0.05 : 0.03), p = (t - d) / 0.45;
      const v = first ? 1 : L.move === 'bounce' ? back(p, 2) : out5(p);
      put(e, (first ? 1 : clamp(p * 2.5)) * (1 - q), L.move === 'whip' ? (1 - v) * 60 : 0, (L.move === 'whip' ? 0 : (1 - v) * 44) - q * 20);
    });
    if (cap) { const v = first ? 1 : out5((t - 0.12) / 0.4), c = last ? clamp((t - s.dur + 0.1) / 0.15) : q; put(cap, v * (1 - c), 0, (1 - v) * 24, 0.96 + 0.04 * v); }
  };
}
root.innerHTML = motif(S.theme, 1080, 1920, 120, 280);
const drift = root.querySelector('.drift'), clear = root.appendChild(el('div')); clear.id = 'clear';
const body = S.scenes.slice(0, -1);
const bug = el('div', 'bug', `${logo(40)}<span class="tag" style="background:${L.panel};color:${L.muted}">${L.label}</span>`);
const steps = el('div', 'steps', body.map(() => `<i style="background:${L.line}"><b></b></i>`).join(''), { top: 1700 });
root.append(bug, steps);
const bars = [...steps.querySelectorAll('b')];
const run = sequence(game, (toEnd) => (toEnd ? 0.3 : 0.06));
return (t) => {
  run(t);
  const v = 1 - clamp((t - S.body + 0.1) / 0.25);
  bug.style.opacity = steps.style.opacity = v;
  clear.style.opacity = 1 - v;
  bars.forEach((b, k) => (b.style.transform = `scaleX(${clamp((t - body[k].t0) / body[k].dur)})`));
  drift.setAttribute('transform', L.move === 'whip' ? `translate(${-t * 1.5} 0)` : L.move === 'bounce' ? `translate(0 ${Math.sin(t * 2) * 10})` : `translate(${t * 1.2} ${-t * 1.5})`);
};
};

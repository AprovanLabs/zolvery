// Looks for themed trailers and ads. Add an entry to LOOK and a branch to motif() for a new one.
// Everything stays in the brand neutrals; the motif, corners, and motion carry the theme.
const LOOK = {
  sports: { label: 'Sports', bg: '#ffffff', panel: '#eef1f5', line: '#dfe4ec', ink: '#18181b', muted: '#5f5f68', radius: 28, cap: 14, move: 'whip' },
  word: { label: 'Word games', bg: '#ffffff', panel: '#f2f2f3', line: '#e2e2e6', ink: '#18181b', muted: '#5f5f68', radius: 20, cap: 12, move: 'rise' },
  party: { label: 'Party games', bg: '#ffffff', panel: '#f3f1f6', line: '#e2ddec', ink: '#18181b', muted: '#5f5f68', radius: 64, cap: 60, move: 'bounce' },
  board: { label: 'Board games', bg: '#fbfaf8', panel: '#f0ede8', line: '#e6e1d8', ink: '#18181b', muted: '#65615b', radius: 36, cap: 20, move: 'settle' },
  cards: { label: 'Card games', bg: '#ffffff', panel: '#26262b', line: '#dcdce2', ink: '#18181b', muted: '#5f5f68', radius: 40, cap: 22, move: 'deal', dark: true },
};

const lookCss = (k) => {
  const L = LOOK[k];
  return `html,body,#root{background:${L.bg};color:${L.ink}} .muted{color:${L.muted}}
  ${L.dark ? '.tag{background:#26262b!important;color:#fff!important}' : ''}`;
};

/**
 * A faint background drawing for each theme. It shows in the top `T` and
 * bottom `B` pixels and along the side margins, and stays clear of the text.
 */
const motif = (k, W, H, T = 130, B = 270, corner = false) => {
  const L = LOOK[k], c = L.line, s = `fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`;
  let g = '', seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (k === 'sports') {
    // Court markings running off both ends.
    const m = 24, cy = H - B * 0.45;
    g = `<g ${s}><rect x="${m}" y="-200" width="${W - 2 * m}" height="${H + 400}" rx="60"/>
      <path d="M${m} ${cy}H${W - m}"/><circle cx="${W / 2}" cy="${cy}" r="130"/>
      <path d="M${W / 2 - 200} -10V${T - 190}a200 200 0 0 0 400 0V-10"/>
      <path d="M${W / 2 - 110} -10V${T - 190}a110 110 0 0 0 220 0V-10" stroke-dasharray="4 22"/></g><circle cx="${W / 2}" cy="${cy}" r="12" fill="${c}"/>`;
    for (let i = 0; i < 4; i++) g += `<path d="M${W - 300 + i * 56} ${H + 20}l110 -190" ${s} stroke-width="16"/>`;
  } else if (k === 'word') {
    // Loose letter tiles around the edges.
    const S = 96, G = 12, P = S + G, cols = Math.ceil(W / P) + 1, rows = Math.ceil(H / P) + 1;
    const A = 'WORDPLAYGEMSQUIZ';
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const X = x * P - 40, Y = y * P - 50, v = r(), ch = A[(r() * A.length) | 0];
      const near = Y < (corner ? 300 : T) || Y + S > H - B;
      if (!near && x > 0 && x < cols - 2) continue;
      if (v > 0.62) continue;
      g += v < 0.2 ? `<rect x="${X}" y="${Y}" width="${S}" height="${S}" rx="14" fill="${c}"/><text x="${X + S / 2}" y="${Y + 66}" text-anchor="middle" font-size="50" font-weight="800" fill="#fff">${ch}</text>`
        : `<rect x="${X}" y="${Y}" width="${S}" height="${S}" rx="14" ${s} stroke-width="4"/>`;
    }
  } else if (k === 'party') {
    // Confetti: dots, squiggles, and dashes, a few in brand blue.
    const n = Math.round((W * (T + B)) / 5200) + 14;
    for (let i = 0; i < n; i++) {
      let x = r() * W, y;
      if (i >= n - 14) { x = i % 2 ? 18 : W - 18; y = T + r() * (H - T - B); }
      else if (corner) { x = W - r() * 420; y = r() * 300; }
      else y = r() < T / (T + B) ? r() * T : H - r() * B;
      const a = r() * 360, t = r(), blue = i % 8 === 0, col = blue ? '#3059d4' : c;
      const tr = `transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${a.toFixed(0)})" opacity="${blue ? 0.6 : 1}"`;
      if (t < 0.35) g += `<circle ${tr} r="${(7 + r() * 9).toFixed(0)}" fill="${col}"/>`;
      else if (t < 0.7) g += `<rect ${tr} x="-20" y="-7" width="40" height="14" rx="7" fill="${col}"/>`;
      else g += `<path ${tr} d="M-32 0q8 -16 16 0t16 0t16 0t16 0" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round"/>`;
    }
  } else if (k === 'board') {
    // A checkerboard fading in from the corners.
    const S = 72;
    for (let y = 0; y * S < H + S; y++) for (let x = 0; x * S < W + S; x++) {
      if ((x + y) % 2) continue;
      const X = x * S, Y = y * S;
      const d = Math.min(Math.hypot(X - W, Y * 1.6), Math.hypot(X, (Y - H) * 1.4), Math.hypot(X - W, (Y - H) * 1.4) * 1.2, Math.hypot(X, Y * 1.6) * 1.5);
      const o = 1 - d / 640;
      if (o > 0) g += `<rect x="${X}" y="${Y}" width="${S}" height="${S}" rx="6" fill="${c}" opacity="${o.toFixed(2)}"/>`;
    }
  } else if (k === 'cards') {
    // Fanned card outlines in two corners.
    const fan = (x, y, a0, n) => { let f = ''; for (let i = 0; i < n; i++) f += `<rect x="-100" y="-300" width="200" height="280" rx="20" transform="translate(${x} ${y}) rotate(${a0 + i * 14})" fill="${L.bg}" stroke="${c}" stroke-width="5"/>`; return f; };
    g = fan(W + 60, T - 20, -110, 6) + fan(-50, H + 120 - B * 0.4, 10, 7) + fan(W + 80, H + 200 - B * 0.3, -70, 5);
  }
  const f = 50;
  if (corner) return `<svg class="motif" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0"><defs>
    <radialGradient id="mc" gradientUnits="userSpaceOnUse" cx="${W}" cy="0" r="420"><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
    <mask id="mm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#mc)"/></mask></defs>
    <g mask="url(#mm)"><g transform="${k === 'sports' ? `translate(${W / 2 - 60} 40)` : ''}">${g}</g></g></svg>`;
  return `<svg class="motif" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0"><defs>
    <linearGradient id="mv" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${H}"><stop offset="${Math.max(0, T - f) / H}" stop-color="#fff"/><stop offset="${(T + f * 0.6) / H}" stop-color="#000"/><stop offset="${(H - B - f * 0.6) / H}" stop-color="#000"/><stop offset="${Math.min(H, H - B + f) / H}" stop-color="#fff"/></linearGradient>
    <linearGradient id="mh" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="0"><stop offset="0.02" stop-color="#fff"/><stop offset="0.06" stop-color="#fff" stop-opacity="0"/><stop offset="0.94" stop-color="#fff" stop-opacity="0"/><stop offset="0.98" stop-color="#fff"/></linearGradient>
    <mask id="mm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#mv)"/><rect width="${W}" height="${H}" fill="url(#mh)"/></mask></defs>
    <g mask="url(#mm)"><g class="drift">${g}</g></g></svg>`;
};

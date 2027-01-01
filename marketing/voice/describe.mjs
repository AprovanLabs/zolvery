// Turns candidate actions into plain words a decision model can match.
// Decision models are weak at arithmetic, so code works out positions and extremes.

const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ord = (i) => ORD[i] ?? `number ${i + 1}`;

export function cellWords([r, c], [R, C]) {
  const w = [`row ${r + 1} from top, column ${c + 1} from left`];
  const v = r === 0 ? 'top' : r === R - 1 ? 'bottom' : Math.abs(r - (R - 1) / 2) < 0.6 ? 'middle' : r < R / 2 ? 'upper' : 'lower';
  const h = c === 0 ? 'left' : c === C - 1 ? 'right' : Math.abs(c - (C - 1) / 2) < 0.6 ? 'center' : c < C / 2 ? 'left' : 'right';
  if ((r === 0 || r === R - 1) && (c === 0 || c === C - 1)) w.push(`${v} ${h} corner`);
  else if (v === 'middle' && h === 'center') w.push('center of the board');
  else if (R > 3 && (r === 0 || r === R - 1)) w.push(`${v} edge, ${h}`);
  else if (C > 3 && (c === 0 || c === C - 1)) w.push(`${h} edge, ${v}`);
  else w.push(`${v} ${h}`);
  return w.join(', ');
}
export function slotWords([i, n]) {
  const w = [`${ord(i)} from the left (${i + 1} of ${n})`];
  if (i === 0) w.push('leftmost, far left');
  else if (i === n - 1) w.push('rightmost, far right, last');
  else if (Math.abs(i - (n - 1) / 2) < 0.6) w.push('middle, center');
  else w.push(`${ord(n - 1 - i)} from the right`);
  return w.join(', ');
}
function dirWords(a, b) {
  const dr = b[0] - a[0], dc = b[1] - a[1];
  return [dr < 0 ? 'up/forward' : dr > 0 ? 'down/back' : '', dc < 0 ? 'left' : dc > 0 ? 'right' : ''].filter(Boolean).join(' and ');
}

/** Adds relative words and returns [{ ...c, text }]. */
export function describe(list, grid) {
  const kinds = {};
  for (const c of list) if (c.value !== undefined) (kinds[c.kind ?? ''] ??= []).push(c.value);
  const froms = list.filter((c) => c.from).map((c) => c.from);
  const minC = Math.min(...froms.map((f) => f[1])), maxC = Math.max(...froms.map((f) => f[1]));
  const minR = Math.min(...froms.map((f) => f[0])), maxR = Math.max(...froms.map((f) => f[0]));
  const ats = list.filter((c) => c.at).map((c) => c.at);
  const ext = (k, f) => { const v = f(...ats.map((a) => a[k])); return ats.filter((a) => a[k] === v).length === 1 ? v : -1; };
  const diag = (f) => { const d = ats.map(f), v = Math.min(...d); return d.filter((x) => x === v).length === 1 ? v : null; };
  return list.map((c) => {
    const bits = [...(c.about ?? [])];
    const vals = kinds[c.kind ?? ''];
    if (c.value !== undefined && new Set(vals).size > 1) {
      const hi = Math.max(...vals), lo = Math.min(...vals), one = (v) => vals.filter((x) => x === v).length === 1;
      if (c.value === hi && one(hi)) bits.push('highest, biggest, most');
      if (c.value === lo && one(lo)) bits.push('lowest, smallest, fewest');
    }
    if (c.slot) bits.push(slotWords(c.slot));
    if (c.col) bits.push(`column ${c.col[0] + 1}, ${slotWords(c.col)}`);
    if (c.at && grid) {
      bits.push(cellWords(c.at, grid));
      if (grid[0] > 3 && ats.length > 1) {
        const [r, k] = c.at, rel = [];
        if (r === ext(0, Math.min)) rel.push('topmost'); if (r === ext(0, Math.max)) rel.push('lowest');
        if (k === ext(1, Math.min)) rel.push('leftmost'); if (k === ext(1, Math.max)) rel.push('rightmost');
        for (const [n, f] of [['top left', (a) => a[0] + a[1]], ['top right', (a) => a[0] - a[1]], ['bottom left', (a) => a[1] - a[0]], ['bottom right', (a) => -a[0] - a[1]]]) if (f(c.at) === diag(f)) rel.push(`furthest ${n}`);
        if (rel.length) bits.push(`of the open spots: ${rel.join(', ')}`);
      }
    }
    if (c.from && c.to && grid) {
      bits.push(`moves ${dirWords(c.from, c.to)}`);
      if (minC !== maxC) { if (c.from[1] === minC) bits.push('leftmost piece that can move'); if (c.from[1] === maxC) bits.push('rightmost piece that can move'); }
      if (minR !== maxR) { if (c.from[0] === minR) bits.push('furthest forward piece'); if (c.from[0] === maxR) bits.push('rearmost piece'); }
    }
    return { ...c, text: bits.length ? `${c.label} (${bits.join('; ')})` : c.label };
  });
}

/** Legal moves from an existing widget (defineWidget), with no per-game code. */
export function fromWidget(w, me) {
  const { rows, cols, cells } = w.board;
  const pos = (i) => { const r = Math.floor(i / cols), c = i % cols; return w.flip ? [rows - 1 - r, cols - 1 - c] : [r, c]; };
  const seen = new Map();
  for (const m of w.moves) { const k = JSON.stringify(m.move); (seen.get(k) ?? seen.set(k, []).get(k)).push(m); }
  const name = (i) => cells[i]?.label ?? String.fromCharCode(97 + (i % cols)) + (rows - Math.floor(i / cols));
  const list = [...seen.values()].map((ms) => {
    const m = ms[0];
    if (ms.length > 1) {
      const c = pos(m.to)[1], off = c - (cols - 1) / 2, side = off < 0 ? 'left' : 'right';
      const land = ms.filter((x) => !cells[x.to]?.piece).map((x) => pos(x.to)).sort((a, b) => b[0] - a[0])[0];
      const label = c === 0 || c === cols - 1 ? `Drop on the far ${side}` : off === 0 ? 'Drop in the middle' : `Drop ${Math.abs(off) <= 1 ? 'just ' : ''}${side} of center`;
      return { move: m.move, label, col: [c, cols], ...(land ? { land } : {}) };
    }
    if (m.from !== undefined) {
      const a = name(m.from).split(', '), b = name(m.to).split(', ');
      const piece = (a[1] ?? 'piece').replace(/^(white|black) /, '');
      const takes = cells[m.to]?.piece ? b[1]?.replace(/^(white|black) /, '') : null;
      const castle = piece === 'king' && Math.abs((m.from % cols) - (m.to % cols)) === 2 ? ((m.to % cols) > (m.from % cols) ? 'kingside' : 'queenside') : null;
      return {
        move: m.move, from: pos(m.from), to: pos(m.to),
        label: castle ? `Castle ${castle}` : takes ? `${cap(piece)} takes ${takes} on ${b[0]}` : `${cap(piece)} to ${b[0]}`,
        about: [`${piece} on ${a[0]} to ${b[0]}`, takes && `captures the ${takes}`, castle && `castling ${castle === 'kingside' ? 'short, O-O' : 'long, O-O-O'}`].filter(Boolean),
      };
    }
    const [r, c] = pos(m.to);
    if (rows <= 3 && cols <= 3) { const v = ['Top', 'Middle', 'Bottom'][r], h = ['left', 'center', 'right'][c]; return { move: m.move, label: r === 1 && c === 1 ? 'Play center' : `Play ${v.toLowerCase()} ${h}`, at: [r, c] }; }
    return { move: m.move, label: `Play ${name(m.to).split(',')[0]}`, at: pos(m.to) };
  });
  const plain = list.some((m) => m.col) || rows <= 3;
  const board = plain ? [] : cells.map((c, i) => (c?.piece ? (c.label ?? `${name(i)} ${c.piece.seat === me ? 'yours' : 'theirs'}`) : null)).filter(Boolean);
  return { grid: [rows, cols], context: [w.note, board.length ? 'Board: ' + board.join('; ') : ''].filter(Boolean).join('. '), moves: list };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Choices from a mini mode description (`describeMini()`), with no per-game code. */
export function fromMini(d) {
  const moves = d.actions.filter((a) => a.kind === 'move' && a.move).map((a) => {
    const about = [...new Set([...(a.about ?? []), ...(a.derived ?? [])])];
    const bits = [...about, ...(a.aliases?.length ? [`also called: ${a.aliases.join(', ')}`] : [])];
    // "the nine of hearts" reads faster as "the 9 of hearts".
    const label = a.label.replace(SUIT, (all, r, s) => (RANKS[r.toLowerCase()] <= 10 ? `${RANKS[r.toLowerCase()]} of ${s}` : all));
    return { move: a.move, label, about, targets: a.targets, kind: a.icon, text: bits.length ? `${label} (${bits.join('; ')})` : label };
  });
  // What is on show besides the choices themselves.
  const seen = d.groups.filter((g) => g.kind !== 'choices' && g.kind !== 'keys').map((g) => {
    const board = g.kind === 'grid' || g.kind === 'track';
    const things = g.things.filter((t) => !board || t.piece || t.seat !== undefined).slice(0, 32).map((t) => t.label);
    return things.length ? `${g.label}: ${things.join('; ')}` : '';
  });
  return { context: [d.status, ...seen].filter(Boolean).join('. '), moves };
}

const RANKS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, jack: 11, queen: 12, king: 13, ace: 14 };
const SUIT = /\b(two|three|four|five|six|seven|eight|nine|ten|jack|queen|king|ace|\d+) of (spades|hearts|clubs|diamonds)/i;

const shape = (l) => l.toLowerCase().replace(/\d+/g, '#');
const lead = (l) => shape(l).split(/[\s,:.]+/)[0];

/** Candidate actions from the controls on screen, with no per-game code. */
export function fromControls(snap) {
  const cs = snap.controls;
  const groups = new Map();
  for (const c of cs) { const k = c.group || '_'; (groups.get(k) ?? groups.set(k, []).get(k)).push(c); }
  const cluster = (vals, tol) => { const s = [...vals].sort((a, b) => a - b), out = []; for (const v of s) if (!out.length || v - out[out.length - 1] > tol) out.push(v); return (v) => [out.findLastIndex((o) => v >= o - 0.5), out.length]; };
  const out = [];
  const W = snap.W || 430;
  for (const [g, list] of groups) {
    const tolX = Math.max(8, Math.min(...list.map((c) => c.w)) / 2), tolY = Math.max(8, Math.min(...list.map((c) => c.h)) / 2);
    const cy = cluster(list.map((c) => c.y), tolY);
    const sorted = [...list].sort((a, b) => cy(a.y)[0] - cy(b.y)[0] || a.x - b.x);
    for (const c of sorted) {
      const about = [];
      const label = c.label || `Control ${out.length + 1}`;
      const tools = /tools/i.test(g);
      if (g !== '_') about.push(`in ${g}`);
      const flags = (c.flags ?? []).map((f) => ({ checked: 'currently on', pressed: 'currently selected', selected: 'currently selected', current: 'current', ring: 'target', dot: 'target' })[f] ?? f);
      if (flags.length) about.push(flags.join(', '));
      const item = { i: c.i, label, about, x: c.x, y: c.y, w: c.w, h: c.h };
      const m = SUIT.exec(label);
      if (m) { item.value = RANKS[m[1].toLowerCase()] ?? +m[1]; item.kind = g; if (m[1].length > 2) about.push(`${item.value <= 10 ? item.value : m[1][0]} of ${m[2]}`); about.push(/hearts|diamonds/i.test(m[2]) ? 'red' : 'black'); }
      else {
        const n = /(\d+) (stones?|seeds?|points?|coins?|troops?)/i.exec(label);
        const same = list.filter((o) => shape(o.label) === shape(label));
        if (n) { item.value = +n[1]; item.kind = g + n[2].replace(/s$/, ''); }
        else if (same.length > 1 && (label.match(/\d+/g) ?? []).length === 1 && !/tools/i.test(g)) { item.value = +/\d+/.exec(label)[0]; item.kind = /^#/.test(shape(label)) ? '#' : shape(label); }
      }
      // Neighbors: the named group, or loose controls that look alike.
      const kin = g !== '_' ? list : list.filter((o) => o === c || (Math.abs(o.w - c.w) < 6 && Math.abs(o.h - c.h) < 6) || lead(o.label) === lead(c.label));
      if (kin.length > 1 && !tools) {
        const kx = cluster(kin.map((o) => o.x), tolX), ky = cluster(kin.map((o) => o.y), tolY);
        const [ix, nx] = kx(c.x), [iy, ny] = ky(c.y);
        if (ny === 1) item.slot = [ix, nx];
        else if (nx === 1) about.push(`${ord(iy)} from the top${iy === 0 ? ', topmost' : iy === ny - 1 ? ', bottom, last' : ''}`);
        else {
          const row = iy === 0 ? 'top' : iy === ny - 1 ? 'bottom' : ny === 3 ? 'middle' : `${ord(iy)}`;
          const col = ix === 0 ? 'left' : ix === nx - 1 ? 'right' : nx === 3 ? 'middle' : ix < (nx - 1) / 2 ? 'left side' : ix > (nx - 1) / 2 ? 'right side' : 'middle';
          if (kin.length >= nx * ny * 0.6 && nx * ny <= 100) about.push(`${row} row, ${col}${col === 'middle' ? ' column' : ''} (row ${iy + 1}, column ${ix + 1})`);
          else {
            const xs = kin.map((o) => o.x), ys = kin.map((o) => o.y), rel = [];
            const one = (a, v) => a.filter((q) => q === v).length === 1;
            if (c.x === Math.min(...xs) && one(xs, c.x)) rel.push('leftmost'); if (c.x === Math.max(...xs) && one(xs, c.x)) rel.push('rightmost');
            if (c.y === Math.min(...ys) && one(ys, c.y)) rel.push('topmost'); if (c.y === Math.max(...ys) && one(ys, c.y)) rel.push('lowest');
            const side = c.x < W / 3 ? 'left' : c.x > (2 * W) / 3 ? 'right' : 'center';
            const vert = iy < ny / 3 ? 'top' : iy >= (2 * ny) / 3 ? 'bottom' : 'middle';
            about.push(`${vert} ${side}${rel.length ? `, ${rel.join(', ')} of these` : ''}`);
          }
        }
      }
      out.push(item);
    }
  }
  const board = snap.board ?? [];
  return { context: [snap.text, board.length ? 'Also shown: ' + board.slice(0, 30).join('; ') : ''].filter(Boolean).join(' | '), board, moves: out };
}

const across = (m) => m.slot?.[0] ?? m.col?.[0] ?? (m.from ?? m.at)?.[1] ?? m.x;

/** What to show the player. Repeats are told apart by where they sit, or by the first fact that differs. */
export function shown(list) {
  return list.map((m) => {
    const same = list.filter((o) => o.label === m.label);
    if (same.length < 2) return m.label;
    const xs = same.map(across);
    if (xs.every((x) => x !== undefined) && new Set(xs).size === xs.length && xs.length <= 3) {
      const k = [...xs].sort((a, b) => a - b).indexOf(across(m));
      return `${m.label} (${k === 0 ? 'left' : k === xs.length - 1 ? 'right' : 'middle'})`;
    }
    const f = (m.about ?? []).find((a) => same.filter((o) => o.about?.includes(a)).length === 1);
    return `${m.label} (${f ?? '#' + (same.indexOf(m) + 1)})`;
  });
}

const PAST = { bring: 'brought', move: 'moved', capture: 'captured', land: 'landed', sow: 'sowed', play: 'played', draw: 'drew', bid: 'bid', call: 'called', order: 'ordered',
  discard: 'discarded', pass: 'passed', roll: 'rolled', reroll: 'rerolled', score: 'scored', keep: 'kept', take: 'took', jump: 'jumped', make: 'made', drop: 'dropped',
  castle: 'castled', lead: 'led', place: 'placed', put: 'put', pick: 'picked', choose: 'chose', swap: 'swapped', build: 'built', buy: 'bought', hit: 'hit', stand: 'stood',
  fold: 'folded', raise: 'raised', check: 'checked', bet: 'bet', hold: 'held', skip: 'skipped', go: 'went', give: 'gave', steal: 'stole', claim: 'claimed', select: 'selected',
  bank: 'banked', enter: 'entered', throw: 'threw', start: 'started', win: 'won', knock: 'knocked', finish: 'finished', name: 'named', set: 'set', flip: 'flipped' };
/** "Capture their piece" becomes "Captured their piece". Labels that don't start with a known verb stay as they are. */
export function past(label) {
  const [v, ...rest] = label.split(' '), p = PAST[v.toLowerCase()];
  if (p) return [cap(p), ...rest].join(' ').replace(/ and (re)?roll( \d+)?$/, ' and $1rolled$2').replace(/ and bank\b/, ' and banked');
  const chess = /^(Pawn|Knight|Bishop|Rook|Queen|King) (to|takes) /.exec(label);
  return chess ? label.replace(chess[0], `${chess[1]} ${chess[2] === 'to' ? 'moved to' : 'took'} `) : label;
}

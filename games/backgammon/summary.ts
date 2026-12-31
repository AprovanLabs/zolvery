import { defineSummary, type SketchCell } from 'zolvery';
import { BAR, OFF, pips, see } from './board';
import type { State } from './match';

const DEEP = 5;
const KINDS = ['', '', 'Won a gammon', 'Won a backgammon'];

export default defineSummary<State>((s, { result }) => {
  const pos = see(s.sides, 0);
  const cols = 13;
  const cells: SketchCell[] = Array.from({ length: cols * DEEP * 2 }, (_, i) => ({
    tint: (i % cols) % 2 ? 'accent' : undefined,
  }));
  const put = (col: number, down: boolean, n: number, seat: number, last = false) => {
    for (let k = 0; k < Math.min(n, DEEP); k++) {
      const cell = cells[(down ? k : DEEP * 2 - 1 - k) * cols + col];
      cell.piece = { seat, label: k === DEEP - 1 && n > DEEP ? String(n) : undefined };
      if (last) cell.last = true;
    }
  };
  const hop = s.last?.hops[s.last.hops.length - 1];
  const landed = hop && s.last ? (s.last.seat ? 25 - hop[1] : hop[1]) : 0;
  for (let p = 1; p <= 24; p++) {
    const k = p <= 12 ? 12 - p : p - 13;
    const col = k < 6 ? k : k + 1;
    put(col, p > 12, Math.abs(pos[p]), pos[p] > 0 ? 0 : 1, hop?.[1] !== OFF && p === landed);
  }
  for (let r = 0; r < DEEP * 2; r++) cells[r * cols + 6] = { off: true };
  for (const seat of [0, 1]) {
    const n = s.sides[seat][BAR];
    if (n)
      cells[(seat ? DEEP - 1 : DEEP) * cols + 6] = {
        piece: { seat, label: n > 1 ? String(n) : undefined },
      };
  }
  const long = s.length > 1;
  return {
    scores: long ? s.score : s.sides.map(pips),
    unit: long ? 'points' : 'pips left',
    note: result ? KINDS[s.won?.kind ?? 0] || undefined : long ? `First to ${s.length}` : undefined,
    board: { rows: DEEP * 2, cols, look: 'framed', accent: 'clay', cells },
  };
});

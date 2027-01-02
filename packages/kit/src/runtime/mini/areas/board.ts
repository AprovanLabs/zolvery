// Checks what a view says about large boards and ciphers.
import type { MiniBoardCue } from '../../../mini/areas/board-play';
import { check, checkMove, copy, isInt, isNum, isObject, isText } from '../../check';
import { CUE_CHARS } from './limits';

const CELLS = 400;
const ICONS = new Set(
  'up down left right move place attack defend card draw discard roll keep score bid pass challenge yes swap build word number choose undo'.split(
    ' ',
  ),
);

const bad = (what: string) => `cues.board: invalid ${what}`;
const list = (v: unknown, max: number, what: string): any[] => {
  check(Array.isArray(v) && v.length <= max, bad(what));
  return v;
};
const maybe = (v: unknown, f: () => void) => {
  if (v !== undefined) f();
};
const text = (v: unknown, max: number, what: string) => check(isText(v, max), bad(what));
const texts = (v: unknown, n: number, max: number, what: string) => {
  for (const t of list(v, n, what)) text(t, max, what);
};
const ints = (v: unknown, n: number, what: string, max = CELLS) => {
  for (const i of list(v, max, what)) check(isInt(i, 0, n - 1), bad(what));
};
const obj = (v: unknown, what: string): Record<string, any> => {
  check(isObject(v), bad(what));
  return v;
};
const icon = (v: unknown) => maybe(v, () => check(ICONS.has(v as string), bad('icon')));
const move = (v: unknown) => {
  checkMove(v);
};

function play(p: Record<string, any>, n: number) {
  const cell = (v: unknown, what: string) => check(isInt(v, 0, n - 1), bad(what));
  const opt = (k: string, max = 80) => maybe(p[k], () => text(p[k], max, k));
  switch (p.kind) {
    case 'travel': {
      move(p.move);
      for (const x of list(p.pieces, CELLS, 'pieces')) {
        obj(x, 'piece');
        cell(x.at, 'piece');
        maybe(x.to, () => ints(x.to, n, 'to'));
        maybe(x.stay, () => cell(x.stay, 'stay'));
        maybe(x.name, () => text(x.name, 24, 'name'));
        maybe(x.aliases, () => texts(x.aliases, 6, 30, 'aliases'));
        maybe(x.about, () => texts(x.about, 5, 100, 'about'));
      }
      maybe(p.reach, () => ints(p.reach, n, 'reach'));
      for (const k of ['verb', 'carry', 'noun']) opt(k, 24);
      opt('ask');
      opt('cant');
      maybe(p.words, () => texts(p.words, 30, 20, 'words'));
      for (const k of ['noFrom', 'noTo'])
        maybe(p[k], () => {
          for (const w of list(p[k], 20, k)) {
            list(w, 2, k);
            text(w[0], 80, k);
            ints(w[1], n, k);
          }
        });
      maybe(p.notes, () => {
        for (const w of list(p.notes, 100, 'notes')) {
          list(w, 3, 'notes');
          cell(w[0], 'notes');
          cell(w[1], 'notes');
          text(w[2], 60, 'notes');
        }
      });
      icon(p.icon);
      return;
    }
    case 'place':
      move(p.move);
      check(
        typeof p.open === 'string' && p.open.length === n && /^[01]*$/.test(p.open),
        bad('open'),
      );
      text(p.does, 40, 'does');
      maybe(p.words, () => texts(p.words, 30, 20, 'words'));
      opt('cant');
      return;
    case 'paint':
      check(
        typeof p.cells === 'string' && p.cells.length === n && /^\d*$/.test(p.cells),
        bad('cells'),
      );
      check(list(p.tools, 6, 'tools').length > 0, bad('tools'));
      for (const t of p.tools) {
        obj(t, 'tool');
        check(isInt(t.value, 1, 9), bad('tool'));
        text(t.does, 16, 'does');
        text(t.done, 24, 'done');
        maybe(t.words, () => texts(t.words, 30, 20, 'words'));
        icon(t.icon);
      }
      maybe(p.fixed, () => ints(p.fixed, n, 'fixed'));
      maybe(p.shown, () => {
        obj(p.shown, 'shown');
        check(isInt(p.shown.value, 1, 9), bad('shown'));
        ints(p.shown.cells, n, 'shown');
      });
      return;
    case 'cipher': {
      const keys = list(p.keys, 60, 'keys');
      const k = keys.length;
      check(
        k > 0 && keys.every((x) => typeof x === 'string' && /^([a-z]|\d{1,2})$/.test(x)),
        bad('keys'),
      );
      check(typeof p.now === 'string' && p.now.length === k && /^[a-z.]*$/.test(p.now), bad('now'));
      ints(p.fixed, k, 'fixed');
      for (const w of list(p.words, 80, 'words')) ints(w, k, 'word', 20);
      for (const f of ['targets', 'spans'])
        maybe(p[f], () => {
          for (const t of list(p[f], 80, f)) ints(t, 9000, f, 12);
        });
      return;
    }
    default:
      check(false, bad('play'));
  }
}

export function checkBoard(v: unknown): MiniBoardCue {
  const b = obj(copy(v, 'cues.board', CUE_CHARS), 'cues');
  let n = 0;
  if (b.at !== undefined) {
    const at = list(b.at, CELLS * 2, 'at');
    check(at.length % 2 === 0 && at.every(isNum), bad('at'));
    n = at.length / 2;
  } else if (b.rows !== undefined || b.cols !== undefined) {
    check(isInt(b.rows, 1, 20) && isInt(b.cols, 1, 20), bad('size'));
    n = b.rows * b.cols;
  }
  maybe(b.names, () => check(['squares', 'rows', 'numbers'].includes(b.names), bad('names')));
  check(b.at === undefined || b.names === 'numbers', bad('names'));
  check(b.names !== 'numbers' || b.at !== undefined, bad('names'));
  maybe(b.numbered, () => ints(b.numbered, n, 'numbered'));
  maybe(b.sides, () =>
    check(
      list(b.sides, 4, 'sides').every((s) => ['top', 'bottom', 'left', 'right'].includes(s)),
      bad('sides'),
    ),
  );
  maybe(b.spots, () => {
    for (const s of list(b.spots, 40, 'spots')) {
      obj(s, 'spot');
      check(isInt(s.at, 0, n - 1), bad('spot'));
      texts(s.names, 8, 30, 'spot');
      check(s.names.length > 0, bad('spot'));
    }
  });
  maybe(b.play, () => {
    const p = obj(b.play, 'play');
    check(p.kind === 'cipher' || n > 0, bad('size'));
    check(p.kind !== 'paint' || b.rows !== undefined, bad('size'));
    play(p, n);
  });
  return b as MiniBoardCue;
}

import {
  defineMini,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { type Clue, homesOf, judge, rowOf, type Street } from './street';
import { themeOf } from './themes';
import { called, cap, portraits, SPECIAL, sentence } from './words';

const W = 296;
const H = 280;

/** About how wide text is drawn, in ems. */
function ems(t: string) {
  let w = 0;
  for (const ch of t)
    w += /[ iljtf',.I]/.test(ch)
      ? 0.3
      : /[mwMW]/.test(ch)
        ? 0.9
        : /[A-Z0-9]/.test(ch)
          ? 0.66
          : 0.58;
  return w;
}
const fit = (t: string, room: number, most: number) => Math.min(most, (room * 1.04) / ems(t));

/** A clue short enough for one line. */
function brief(s: Street, c: Clue): string {
  let [x, y, z] = c.of;
  if ((c.kind === 'with' || c.kind === 'without') && x >= s.n) [x, y] = [y, x];
  const [a, b, d] = [x, y, z].map((i) => (i === undefined ? '' : cap(s.cast[i])));
  const home = themeOf(s.theme)!.home;
  switch (c.kind) {
    case 'with':
      return `${a} is with ${b}`;
    case 'without':
      return `${a} isn't with ${b}`;
    case 'beside':
      return `${a} is next door to ${b}`;
    case 'apart':
      return `${a} isn't next door to ${b}`;
    case 'next':
      return `${a} is just left of ${b}`;
    case 'before':
      return `${a} is somewhere left of ${b}`;
    case 'gap':
      return `Exactly 1 ${home} between ${a} and ${b}`;
    case 'end':
      return `${a} is at an end`;
    case 'inside':
      return `${a} isn't at an end`;
    case 'between':
      return `${a} is somewhere between ${b} and ${d}`;
    case 'either':
      return `${a} is with ${b} or ${d}`;
    case 'ends':
      return `${a} and ${b} are at opposite ends`;
    case 'nearer':
      return `${a} is closer to ${b} than ${d} is`;
    case 'flanked':
      return `${a} is right between ${b} and ${d}`;
  }
}

export default defineMini<Street & Sheet>({
  settings: { level: 'easy' },
  accent: 'sky',
  lines: 0,
  watch: false,
  things: {
    put: { icon: 'place' },
    out: { icon: 'discard', aliases: ['remove'] },
  },
  view(s, { result }) {
    const { n, cast, cells, clues } = s;
    const theme = themeOf(s.theme)!;
    const at = homesOf(cells);
    const faces = portraits(s);
    const wrong = new Set(result ? [] : s.wrong);
    const verdicts = clues.map((c) => judge(n, c, at));
    const broken = verdicts.filter((v) => v === 'broken').length;
    const placed = cells.filter((v) => v).length;
    const what = (row: number) => (row ? theme.thing[0] : 'resident');
    const home = (h: number) => `${theme.home} ${h + 1}`;
    const told = (k: number) =>
      `${sentence(s, k).replace(/\.$/, '')}${verdicts[k] === 'met' ? ' (fits)' : verdicts[k] === 'broken' ? ' (broken)' : ''}`;

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size: Math.round(size * 10) / 10, fill });

    const roomy = clues.length <= 8;
    const slot = clues.length <= 6 ? 44 : clues.length === 7 ? 40 : roomy ? 38 : 29;
    const roof = roomy ? 20 : 18;
    const colW = W / n;
    for (let h = 0; h < n; h++) {
      const x = h * colW;
      shapes.push({
        path: [x + 2, roof, x + colW / 2, 2, x + colW - 2, roof],
        closed: true,
        fill: 'accent',
        line: 'ink',
        width: 1.5,
      });
      shapes.push({
        rect: [x + 5, roof, colW - 10, slot * 2 + 6],
        fill: 'paper',
        line: 'ink',
        width: 1.5,
      });
      text(String(h + 1), x + colW / 2, roof * 0.68, 11);
    }
    cells.forEach((v, c) => {
      const h = c % n;
      const row = rowOf(n, c);
      const r: [number, number, number, number] = [
        h * colW + 5,
        roof + 3 + row * slot,
        colW - 10,
        slot,
      ];
      const i = v - 1;
      shapes.push({
        rect: [r[0] + 3, r[1] + 2, r[2] - 6, r[3] - 4, 6],
        fill: !v ? 'soft' : result ? 'good' : wrong.has(c) ? 'bad' : 'tint',
      });
      const label = v ? cap(cast[i]) : cap(what(row));
      const cx = r[0] + r[2] / 2;
      const cy = r[1] + r[3] / 2;
      if (!v) text(label, cx, cy, fit(label, r[2] - 12, 11), 'muted');
      else if (roomy) {
        const face = slot - 18;
        shapes.push({ art: faces[i], at: [cx, r[1] + 3 + face / 2], size: face });
        text(label, cx, r[1] + slot - 9.5, fit(label, r[2] - 10, 12));
      } else {
        shapes.push({ art: faces[i], at: [r[0] + 13, cy], size: 17 });
        text(label, cx + 8, cy, fit(label, r[2] - 26, 11));
      }
      const where = cap(home(h));
      const other = cells[row ? h : n + h] - 1;
      spots.push({
        r,
        label: `${where}, ${v ? cap(cast[i]) : `no ${what(row)}`}`,
        a11y: {
          about: [
            h === 0 ? 'left end' : h === n - 1 && 'right end',
            other >= 0 && `with ${called(s, other)}`,
            wrong.has(c) && 'wrong',
          ],
        },
      });
    });

    const left = [0, 1].map((row) =>
      cast.flatMap((_, i) => (at[i] < 0 && rowOf(n, i) === row ? [i] : [])),
    );
    const waiting = left.map((l) => l.map((i) => cap(cast[i])));
    let top = roof + slot * 2 + 10;
    // The room for this list is fixed for the puzzle, so clues hold still.
    const used = 44;
    if (H - top - used >= clues.length * 16) {
      if (result || !left.flat().length)
        text(result ? 'Everyone is home' : 'Everyone is placed', W / 2, top + 20, 12, 'muted');
      left.forEach((l, row) => {
        const y = top + 10 + row * 20;
        l.forEach((i, k) => {
          const x = k * colW + 2;
          const name = cap(cast[i]);
          const size = fit(name, colW - 26, 12);
          shapes.push({ art: faces[i], at: [x + 11, y], size: 19 });
          text(name, Math.round((x + 23 + (ems(name) * size) / 2) * 10) / 10, y, size, 'muted');
        });
      });
      top += used;
    } else if (H - top - 20 >= clues.length * 19) {
      const names = waiting.flat();
      const l = result
        ? 'Everyone is home'
        : names.length
          ? `Waiting: ${names.join(', ')}`
          : 'Everyone is placed';
      text(l, W / 2, top + 8, fit(l, W - 4, 12), 'muted');
      top += 20;
    }
    const step = Math.min(30, (H - top) / clues.length);
    const size = Math.min(15, step * 0.72);
    clues.forEach((c, k) => {
      const v = result ? 'met' : verdicts[k];
      const y = top + k * step;
      const mid = y + step / 2;
      shapes.push({
        rect: [0, y + 1, W, step - 2, 5],
        fill: v === 'met' ? 'good' : v === 'broken' ? 'bad' : 'soft',
      });
      const m = step * 0.2;
      if (v === 'met')
        shapes.push({
          path: [12 - m, mid, 10, mid + m * 0.8, 12 + m, mid - m],
          line: 'ink',
          width: 2,
        });
      else if (v === 'broken')
        shapes.push({
          path: [12 - m, mid - m, 12 + m, mid + m, 12, mid, 12 + m, mid - m, 12 - m, mid + m],
          line: 'ink',
          width: 2,
        });
      const t = brief(s, c).slice(0, 60);
      text(t, W / 2 + 6, mid, fit(t, W - 44, size));
      spots.push({
        r: [0, y, W, step],
        label: `Clue ${k + 1}`,
        a11y: {
          label: sentence(s, k).replace(/\.$/, '').slice(0, 80),
          about: [v === 'met' ? 'fits' : v === 'broken' && 'broken'],
        },
      });
    });

    const moves: MiniTap[] = [];
    if (!result) {
      cells.forEach((v, c) => {
        const h = c % n;
        const row = rowOf(n, c);
        const kind = what(row);
        const ask = `${/^[aeio]/.test(kind) ? 'An' : 'A'} ${kind} for ${home(h)}`;
        const others = cast.flatMap((_, i) => (rowOf(n, i) === row && i !== v - 1 ? [i] : []));
        for (const i of [...others.filter((i) => at[i] < 0), ...others.filter((i) => at[i] >= 0)]) {
          const there = at[i] >= 0;
          const about = clues
            .flatMap((q, k) => (q.of.includes(i) ? [told(k)] : []))
            .slice(0, there || v ? 4 : 5);
          if (there) about.unshift(`now in ${home(at[i])}`);
          else if (v) about.unshift(`replaces ${called(s, v - 1)}`);
          moves.push({
            to: c,
            label: there ? `${cap(cast[i])} (${at[i] + 1})` : cap(cast[i]),
            art: faces[i],
            ask,
            move: ['fill', [[c, i + 1]]],
            a11y: {
              label:
                there && v
                  ? `Swap ${called(s, i)} with ${called(s, v - 1)} in ${home(h)}`
                  : `${there ? 'Move' : 'Put'} ${called(s, i)} ${there ? 'to' : 'in'} ${home(h)}`,
              thing: 'put',
              about,
            },
          });
        }
        if (v)
          moves.push({
            to: c,
            label: 'Take out',
            mark: 'cross',
            ask,
            move: ['fill', [[c, 0]]],
            a11y: { label: `Take ${called(s, v - 1)} out of ${home(h)}`, thing: 'out' },
          });
      });
    }

    const special = clues.find((c) => SPECIAL[c.kind]);
    return {
      score: `${placed}/${cells.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? `${wrong.size} ${wrong.size === 1 ? 'spot' : 'spots'} wrong`
          : broken
            ? `${broken} ${broken === 1 ? 'clue' : 'clues'} broken`
            : `Tap a ${theme.home}`,
      a11y: {
        label: result
          ? `Everyone on ${theme.name} is home`
          : `${placed} of ${cells.length} placed on ${theme.name}, ${n} ${theme.home}s numbered from the left`,
        about: result
          ? []
          : [
              waiting[0].length > 0 && `residents waiting: ${waiting[0].join(', ')}`,
              waiting[1].length > 0 && `${theme.thing[1]} waiting: ${waiting[1].join(', ')}`,
              !!special && `${s.level ? 'extra' : 'weekend'} clue: ${SPECIAL[special.kind]}`,
            ],
      },
      parts: [
        {
          a11y: theme.name,
          scene: { width: W, height: H, accent: 'sky', shapes, spots },
        },
      ],
      moves,
      puzzle: miniSheet(s, {
        open: () => false,
        most: 2 * n,
        unit: { one: 'spot', many: 'spots' },
        says: {
          check: { about: ['marks wrong spots', 'counts as a hint'] },
          hint: { about: ['fills in or fixes one spot', 'counts as a hint'] },
          clear: { about: ['empties every spot'], caution: 'Empties every spot' },
        },
      }).puzzle,
    };
  },
});

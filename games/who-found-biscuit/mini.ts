import {
  defineMini,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { type Case, finder, judge, people, type Statement } from './case';
import { ground, KINDS } from './parks';
import { nameOf, paths, placeName, spoken } from './words';

const W = 300;
const H = 284;

const ALSO: Record<string, string[]> = {
  Esme: ['Esma', 'Esmy'],
  Hana: ['Hannah'],
  Kofi: ['Coffee'],
  Nell: ['Nel'],
  Wren: ['Ren'],
  Cleo: ['Clio'],
  Lena: ['Lina'],
  Finn: ['Fin'],
  Priya: ['Pria'],
};

const fit = (t: string, room: number, most: number) =>
  Math.round(Math.min(most, room / (t.length * 0.52)) * 10) / 10;
const folk = (n: number) => (n === 0 ? 'nobody' : n === 1 ? '1 person' : `${n} people`);

/** A statement short enough for one line. */
function brief(c: Case, t: Statement): string {
  const me = nameOf(c, t.by);
  const [a, b] = t.of;
  const p = (x: number) => placeName(c, x);
  const w = (i: number) => nameOf(c, i);
  switch (t.says) {
    case 'at':
      return `${me}: at ${p(a)}`;
    case 'notAt':
      return `${me}: not at ${p(a)}`;
    case 'either':
      return `${me}: at ${p(a)} or ${p(b)}`;
    case 'alone':
      return `${me}: alone`;
    case 'company':
      return `${me}: had company`;
    case 'bench':
      return `${me}: spot with a bench`;
    case 'noBench':
      return `${me}: spot without a bench`;
    case 'deadEnd':
      return `${me}: spot with only 1 path`;
    case 'crossroads':
      return `${me}: spot with 3+ paths`;
    case 'beside':
      return `${me}: 1 path from ${p(a)}`;
    case 'fromDog':
      return `${me}: ${a} ${a === 1 ? 'path' : 'paths'} from Biscuit`;
    case 'with':
      return `${me}: with ${w(a)}`;
    case 'apart':
      return `${me}: not with ${w(a)}`;
    case 'next':
      return `${me}: 1 path from ${w(a)}`;
    case 'twoAway':
      return `${me}: exactly 2 paths from ${w(a)}`;
    case 'north':
    case 'south':
    case 'east':
    case 'west':
      return `${me}: farther ${t.says} than ${w(a)}`;
    case 'closer':
      return `${me}: closer to Biscuit than ${w(a)}`;
    case 'farther':
      return `${me}: farther from Biscuit than ${w(a)}`;
    case 'level':
      return `${me}: as far from Biscuit as ${w(a)}, apart`;
    case 'nearer':
      return `${me}: closer to ${w(a)} than to ${w(b)}`;
  }
}

export default defineMini<Case & Sheet>({
  settings: { level: 'easy' },
  accent: 'leaf',
  lines: 0,
  watch: false,
  things: {
    put: { icon: 'place' },
    out: { icon: 'discard', aliases: ['remove'] },
  },
  view(s, { result }) {
    const g = ground(s.park);
    const at = s.cells.map((v) => v - 1);
    const wrong = new Set(result ? [] : s.wrong);
    const verdicts = s.said.map((t) => (result ? 'met' : judge(s, t, at)));
    const broken = verdicts.filter((v) => v === 'broken').length;
    const placed = at.filter((x) => x >= 0).length;
    const hero = result ? finder(s, at) : -1;
    const here = (x: number) => at.flatMap((v, i) => (v === x ? [i] : []));
    const inPlace = (x: number) => KINDS[g.places[x].kind].at;
    const told = (k: number) =>
      `${brief(s, s.said[k])}${verdicts[k] === 'met' ? ' (fits)' : verdicts[k] === 'broken' ? " (doesn't fit)" : ''}`;
    const waiting = at.flatMap((x, i) => (x < 0 ? [nameOf(s, i)] : []));

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });

    const tray = 18;
    const rowH = Math.min(52, (H - tray - s.said.length * 15) / g.rows);
    const colW = W / g.cols;
    const cx = (x: number) => (g.places[x].col + 0.5) * colW;
    const cy = (x: number) => (g.places[x].row + 0.5) * rowH;
    for (const [a, b] of g.paths)
      shapes.push({ path: [cx(a), cy(a), cx(b), cy(b)], line: 'muted', width: 4 });

    g.places.forEach((p, x) => {
      const count = s.counts[x];
      const crowd = here(x);
      const r: [number, number, number, number] = [
        p.col * colW + 5,
        p.row * rowH + 3,
        colW - 10,
        rowH - 6,
      ];
      const bad = crowd.some((i) => wrong.has(i));
      shapes.push({
        rect: [...r, 6],
        fill:
          x === s.dog
            ? '#f6d98a'
            : bad
              ? 'bad'
              : hero >= 0 && at[hero] === x
                ? 'good'
                : count
                  ? 'tint'
                  : 'soft',
      });
      const name = placeName(s, x);
      const head = `${name}${p.bench ? ' •' : ''}`;
      text(
        head,
        cx(x),
        r[1] + r[3] * 0.3,
        fit(head, r[2] - 8, 12),
        count || x === s.dog ? 'ink' : 'muted',
      );
      const body =
        x === s.dog
          ? 'Biscuit'
          : count
            ? [
                ...crowd.map((i) => nameOf(s, i)),
                ...Array(Math.max(0, count - crowd.length)).fill('?'),
              ].join(' ')
            : '0';
      text(
        body,
        cx(x),
        r[1] + r[3] * 0.72,
        fit(body, r[2] - 8, 12),
        crowd.length || x === s.dog ? 'ink' : 'muted',
      );
      const near = g.places.flatMap((_, y) => (g.far[x][y] === 1 ? [placeName(s, y)] : []));
      spots.push({
        r,
        label: name,
        a11y: {
          label: `${name}, ${x === s.dog ? 'Biscuit hid here' : crowd.length ? crowd.map((i) => nameOf(s, i)).join(' and ') : folk(count)}`,
          about: [
            count > 0 && `holds ${folk(count)}`,
            p.bench && 'has a bench',
            `paths to ${near.join(', ')}`,
            `row ${p.row + 1} from the north, column ${p.col + 1} from the west`,
            bad && 'wrong',
          ],
        },
      });
    });

    let top = g.rows * rowH;
    const line =
      hero >= 0
        ? `${nameOf(s, hero)} found Biscuit!`
        : `${waiting.length ? `Waiting: ${waiting.join(', ')}` : 'Everyone is placed'}   • bench`;
    text(line, W / 2, top + tray / 2, fit(line, W - 6, 12), 'muted');
    top += tray;

    const step = Math.min(24, (H - top) / s.said.length);
    s.said.forEach((t, k) => {
      const v = verdicts[k];
      const y = top + k * step;
      shapes.push({
        rect: [0, y + 1, W, step - 2, 4],
        fill: v === 'met' ? 'good' : v === 'broken' ? 'bad' : 'soft',
      });
      const said = brief(s, t);
      text(said, W / 2, y + step / 2, fit(said, W - 12, Math.min(13, step * 0.72)));
      const full = spoken(s, k).replace(/\.$/, '');
      spots.push({
        r: [0, y, W, step],
        label: `Statement ${k + 1}`,
        a11y: {
          label: full.length <= 80 ? full : said,
          about: [v === 'met' ? 'fits' : v === 'broken' && "doesn't fit"],
        },
      });
    });

    const moves: MiniTap[] = [];
    if (!result)
      g.places.forEach((_, x) => {
        const count = s.counts[x];
        if (!count) return;
        const crowd = here(x);
        const full = crowd.length >= count;
        const ask = `${placeName(s, x)}: who was there?`;
        const others = at.flatMap((v, i) => (v === x ? [] : [i]));
        if (!full || count === 1)
          for (const i of [
            ...others.filter((i) => at[i] < 0),
            ...others.filter((i) => at[i] >= 0),
          ]) {
            const who = nameOf(s, i);
            const fills: [number, number][] = [[i, x + 1]];
            if (full) fills.push([crowd[0], at[i] + 1]);
            const about = s.said.flatMap((t, k) => (people(t).includes(i) ? [told(k)] : []));
            if (at[i] >= 0) about.unshift(`now ${inPlace(at[i])}`);
            if (full) about.unshift(`replaces ${nameOf(s, crowd[0])}`);
            moves.push({
              to: x,
              label: at[i] >= 0 ? `${who} (${placeName(s, at[i])})` : who,
              ask,
              move: ['fill', fills],
              a11y: {
                label: `Put ${who} ${inPlace(x)}`,
                thing: 'put',
                aliases: [who, ...(ALSO[who] ?? [])].map((n) => `${n} at ${placeName(s, x)}`),
                about: about.slice(0, 5),
              },
            });
          }
        for (const i of crowd)
          moves.push({
            to: x,
            label: `Take ${nameOf(s, i)} out`,
            mark: 'cross',
            ask,
            move: ['fill', [[i, 0]]],
            a11y: {
              label: `Take ${nameOf(s, i)} out`,
              thing: 'out',
              aliases: [`remove ${nameOf(s, i)}`],
              about: [`now ${inPlace(x)}`],
            },
          });
      });

    return {
      score: `${placed}/${at.length}`,
      prompt:
        hero >= 0
          ? `${nameOf(s, hero)} found Biscuit`
          : broken
            ? `${broken} ${broken === 1 ? "statement doesn't" : "statements don't"} fit`
            : 'Tap a spot',
      a11y: {
        label:
          hero >= 0
            ? `${nameOf(s, hero)} found Biscuit, ${paths(g.far[at[hero]][s.dog])} away`
            : `${placed} of ${at.length} witnesses placed in ${g.name}`,
        about: result
          ? []
          : [
              waiting.length > 0 && `waiting: ${waiting.join(', ')}`,
              `Biscuit hid alone ${inPlace(s.dog)}`,
              'every statement is true',
            ],
      },
      parts: [
        {
          a11y: `Map of ${g.name}`,
          directions: false,
          scene: { width: W, height: H, accent: 'leaf', shapes, spots },
        },
      ],
      moves,
      puzzle: miniSheet(s, {
        open: () => false,
        most: 9,
        unit: { one: 'witness', many: 'witnesses' },
        says: {
          check: { about: ['marks wrong witnesses', 'counts as a hint'] },
          hint: { about: ['places or fixes one witness', 'counts as a hint'] },
        },
      }).puzzle,
    };
  },
});

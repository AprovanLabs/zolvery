import {
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniA11y,
  type MiniCard,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  rankLabel,
  suitName,
} from 'zolvery';
import {
  built,
  CELL,
  cardAt,
  face,
  fits,
  goesHome,
  HOME,
  legal,
  rank,
  reach,
  ready,
  runOf,
  type State,
  type Step,
  stuck,
  suit,
  suitAt,
  top,
} from './rules';
import { explore, quick } from './search';

type Box = [number, number, number, number];
const W = 296;
const H = 280;
const PITCH = W / 8;
const CW = 33;
const TH = 38;
const Y0 = 46;
const FOOT = 250;
const CH = 40;
const HOMES = [2, 3, 0, 1];
/** Positions searched for a hint, kept small because every view works one out. */
const SEARCH = 60;

const r1 = (n: number) => Math.round(n * 10) / 10;
const said = (c: number) => cardName(face(c)).toLowerCase();
const brief = (c: number) => `${rankLabel(face(c))} of ${suitName(suitAt(suit(c)))}`;
const tiny = (c: number) => `${rankLabel(face(c))} ${suitName(suitAt(suit(c))).slice(0, -1)}`;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const at = (p: number) => `scene:p${p}`;
const left = (i: number) => r1(i * PITCH + (PITCH - CW) / 2);

export default defineMini<State>({
  accent: 'sky',
  watch: false,
  lines: 0,
  things: {
    cell: { aliases: ['cell', 'free cell', 'reserve'] },
    home: { aliases: ['foundation', 'home'] },
    up: { icon: 'score', aliases: ['foundation', 'home', 'send home'] },
    park: { icon: 'keep', aliases: ['park', 'cell', 'reserve'] },
    shift: { icon: 'move', aliases: ['put', 'place'] },
  },
  view(v, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const count = built(v);
    const done = live && ready(v);
    const blocked = live && !done && stuck(v);
    const hint = live ? v.hint : null;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [r1(x), r1(y)], size, fill });
    const lead = (p: number, n: number) =>
      p < CELL ? v.cols[p][v.cols[p].length - n] : cardAt(v, p);
    const where = (to: number) => {
      const u = to < CELL ? top(v.cols[to]) : -1;
      if (to >= HOME) return 'to its foundation';
      if (to >= CELL) return 'to a free cell';
      return u < 0 ? 'to an empty column' : `onto the ${said(u)}`;
    };
    const shown = (c: number, p: number, k = 1): MiniCard => {
      if (hint && hint[0] === p && k <= hint[2]) return { card: face(c), on: true };
      return face(c);
    };
    const slot = (r: Box, p: number) =>
      shapes.push({
        rect: r.concat(5) as [number, number, number, number, number],
        fill: hint?.[1] === p ? 'hold' : 'soft',
        line: hint?.[1] === p ? 'ink' : 'faint',
        width: 1.5,
      });
    const aimed = (r: Box, p: number) => {
      if (hint?.[1] === p)
        shapes.push({ rect: [r[0] - 1.5, r[1] - 1.5, r[2] + 3, r[3] + 4, 7], fill: 'deep' });
    };

    v.cells.forEach((c, i) => {
      const p = CELL + i;
      const r: Box = [left(i), 2, CW, TH];
      if (c < 0) slot(r, p);
      else shapes.push({ card: shown(c, p), r });
      spots.push({
        id: `p${p}`,
        r,
        label: `Free cell ${i + 1}`,
        a11y: {
          label: c < 0 ? `Empty free cell ${i + 1}` : `${cardName(face(c))} in free cell ${i + 1}`,
          thing: 'cell',
          about: [hint?.[0] === p && 'hinted'],
        },
      });
    });
    HOMES.forEach((f, i) => {
      const p = HOME + f;
      const r: Box = [left(4 + i), 2, CW, TH];
      const h = v.home[f];
      if (h) {
        aimed(r, p);
        shapes.push({ card: face(f * 13 + h - 1), r });
      } else
        shapes.push({
          card: {
            mark: MINI_SUITS[suitAt(f)],
            a11y: `Empty foundation for ${suitName(suitAt(f))}`,
            ...(hint?.[1] === p ? { on: true } : { dim: true }),
          },
          r,
        });
      spots.push({
        id: `p${p}`,
        r,
        label: 'Foundation',
        a11y: {
          label: h
            ? `Foundation for ${suitName(suitAt(f))}, up to the ${said(f * 13 + h - 1)}`
            : `Empty foundation for ${suitName(suitAt(f))}`,
          thing: 'home',
          value: h,
        },
      });
    });

    const upper = new Set<number>();
    if (count === 52) {
      shapes.push({ piece: { mark: 'crown', tone: 'hold' }, at: [W / 2, 120], size: 90 });
      text('All four suits are home', W / 2, 185, 18);
    } else
      v.cols.forEach((col, i) => {
        const x = left(i);
        const room = FOOT - 6 - Y0;
        if (!col.length) {
          slot([x, Y0, CW, CH], i);
          spots.push({
            id: `p${i}`,
            r: [x, Y0, CW, CH],
            label: `Column ${i + 1}`,
            a11y: `Empty column ${i + 1}`,
          });
          return;
        }
        // In a long column the buried cards close up first, so the run stays readable.
        const run = runOf(col);
        const gaps = Math.max(1, col.length - 1);
        const even = Math.min(20, (room - CH) / gaps);
        const loose =
          even < 15 && run < col.length
            ? Math.min(15, (room - CH - (col.length - run) * 9) / Math.max(1, run - 1))
            : even;
        const near = Math.max(even, loose);
        const far =
          run < col.length
            ? Math.min(even, (room - CH - near * (run - 1)) / (col.length - run))
            : even;
        let y = Y0;
        let head = Y0;
        col.forEach((c, k) => {
          const r: Box = [x, r1(y), CW, CH];
          if (k === col.length - run) head = y;
          if (k < col.length - 1) y += k < col.length - run ? far : near;
          if (k === col.length - 1) aimed(r, i);
          shapes.push({ card: shown(c, i, col.length - k), r });
        });
        const under = col
          .slice(0, -1)
          .reverse()
          .map((c) => `${rankLabel(face(c))}${suitAt(suit(c))}`);
        const about: string[] = [];
        if (run > 1) about.push(`a run of ${run} from the ${said(lead(i, run))}`);
        for (let k = 0; k < under.length && about.length < 5; k += 8)
          about.push(`${k ? 'then' : 'under it'}: ${under.slice(k, k + 8).join(', ')}`);
        // The top card and some room under it take the taps, so the card itself lights up.
        const tall = Math.min(Math.floor(CH / 0.62), FOOT - 2 - y);
        spots.push({
          id: `p${i}`,
          r: [x, r1(y), CW, r1(tall)],
          label: `Column ${i + 1}`,
          a11y: {
            label: `${cardName(face(top(col)))} in column ${i + 1}`,
            value: rank(top(col)) + 1,
            about,
          },
        });
        // The cards above the top one in a run pick up the run.
        if (live && y - head >= 28.5) {
          upper.add(i);
          spots.push({
            id: `u${i}`,
            r: [x, r1(head), CW, r1(y - head)],
            label: `Run in column ${i + 1}`,
            a11y: { label: `Run from the ${said(lead(i, run))} in column ${i + 1}`, value: run },
          });
        }
      });

    const moves: MiniMove[] = [];
    if (live) {
      const empty = v.cols.findIndex((c) => !c.length);
      const cell = v.cells.indexOf(-1);
      const words = ([from, to, n]: Step): MiniA11y => {
        const c = lead(from, n);
        const col = from < CELL ? v.cols[from] : [];
        const hinted = !!hint && hint[0] === from && hint[1] === to && hint[2] === n;
        return {
          label: `Move the ${said(c)} ${where(to)}`,
          thing: to >= HOME ? 'up' : to >= CELL ? 'park' : 'shift',
          value: rank(c) + 1,
          about: [
            hinted && 'the hinted move',
            n > 1 && `moves a run of ${n} cards`,
            from >= CELL
              ? 'frees a free cell'
              : n === col.length
                ? 'empties its column'
                : `uncovers the ${said(col[col.length - n - 1])}`,
            to < CELL && `column ${to + 1}`,
          ],
        };
      };
      const again: MiniTap[] = [];
      if (!done)
        for (let from = 0; from < HOME; from++) {
          const c = cardAt(v, from);
          if (c < 0) continue;
          const col = from < CELL ? v.cols[from] : [c];
          const run = runOf(col);
          const ask =
            run > 1 && !upper.has(from) ? `Column ${from + 1}: where to?` : `${tiny(c)}: where to?`;
          const steps: Step[][] = [];
          if (goesHome(v, c)) steps.push([[from, HOME + suit(c), 1]]);
          for (let to = 0; to < CELL; to++) {
            const u = top(v.cols[to]);
            if (to === from || u < 0) continue;
            const n = rank(u) - rank(c);
            if (n >= 1 && n <= run && fits(lead(from, n), u) && legal(v, from, to, n))
              steps.push([[from, to, n]]);
          }
          if (from < CELL && cell >= 0) steps.push([[from, CELL + cell, 1]]);
          if (empty >= 0) {
            // Moving a whole run to another empty column changes nothing.
            const most = from < CELL ? Math.min(run, reach(v, empty), col.length - 1) : 1;
            const to =
              hint && hint[0] === from && hint[1] < CELL && !v.cols[hint[1]].length
                ? hint[1]
                : empty;
            const list: Step[] = [];
            for (let n = most; n >= 1; n--) list.push([from, to, n]);
            if (list.length) steps.push(list);
          }
          for (const list of steps)
            for (const m of list) {
              const t: MiniTap = {
                from: at(from),
                to: at(m[1]),
                ask,
                move: ['play', m],
                a11y: words(m),
              };
              if (list.length > 1) {
                t.ask = [ask, 'How many cards?'];
                t.label =
                  m[2] === 1
                    ? `Just the ${brief(lead(from, 1))}`
                    : `${m[2]} cards from the ${brief(lead(from, m[2]))}`;
              }
              moves.push(t);
            }
          // A second tap makes the move one tap makes in the full game.
          const best = steps[0]?.[0];
          if (best)
            again.push({
              from: at(from),
              to: at(from),
              ask,
              move: ['play', best],
              a11y: words(best),
            });
          if (upper.has(from)) {
            const runs = steps.map((l) => l[0]).filter((m) => m[2] > 1);
            const say = `Run in column ${from + 1}: where to?`;
            const src = `scene:u${from}`;
            for (const m of runs)
              again.push({ from: src, to: at(m[1]), ask: say, move: ['play', m], a11y: words(m) });
            if (runs[0])
              again.push({
                from: src,
                to: src,
                ask: say,
                move: ['play', runs[0]],
                a11y: words(runs[0]),
              });
          }
        }
      moves.push(...again);

      const button = (id: string, label: string, k: number, on: boolean, dark = false) => {
        const w = W / 3;
        const x = k * w;
        shapes.push({
          rect: [r1(x + 2), FOOT + 1, r1(w - 4), 28, 9],
          fill: dark ? 'ink' : on ? 'paper' : 'soft',
          line: on ? 'ink' : 'faint',
          width: 1.8,
        });
        text(label, x + w / 2, FOOT + 15, 14, dark ? 'paper' : on ? 'ink' : 'faint');
        spots.push({ id, r: [r1(x + 1), FOOT, r1(w - 2), 30], label, a11y: label });
      };
      const back = v.past.length > 0;
      button('undo', 'Undo', 0, back);
      button('reset', 'Start over', 1, back);
      if (back) {
        moves.push({
          to: 'scene:undo',
          move: ['undo'],
          a11y: { label: 'Undo the last move', icon: 'undo' },
        });
        moves.push({
          to: 'scene:reset',
          confirm: true,
          label: 'Start over',
          ask: 'Put every card back where it started?',
          move: ['restart'],
          a11y: {
            label: 'Start the deal over',
            icon: 'swap',
            aliases: ['reset', 'restart'],
            about: ['puts every card back where it started'],
          },
        });
      }
      if (done) {
        button('finish', 'Finish', 2, true, true);
        moves.push({
          auto: ['complete'],
          to: 'scene:finish',
          a11y: { label: 'Finish the game', icon: 'score', about: ['sends every card left home'] },
        });
      } else if (blocked) {
        button('quit', 'End game', 2, true, true);
        moves.push({
          to: 'scene:quit',
          confirm: true,
          label: 'End game',
          ask: `End with ${count} of 52 cards home?`,
          move: ['quit'],
          a11y: { label: 'End the game', icon: 'pass', about: [`${count} of 52 cards built`] },
        });
      } else {
        const m = hint ? null : (explore(v, SEARCH).end.first ?? quick(v));
        button('hint', 'Hint', 2, !!m);
        if (m)
          moves.push({
            to: 'scene:hint',
            move: ['hint', m],
            a11y: { label: 'Ask for a hint', icon: 'choose', about: ['marks a move to try'] },
          });
      }
    }

    let prompt = '';
    if (result) prompt = count === 52 ? '' : `${count} of 52 cards home`;
    else if (watching) prompt = `${count} of 52 cards home`;
    else if (live) {
      if (hint) {
        const [from, to, n] = hint;
        const dest =
          to >= HOME
            ? 'home'
            : to >= CELL
              ? 'free cell'
              : v.cols[to].length
                ? tiny(top(v.cols[to]))
                : 'empty column';
        prompt = `${tiny(lead(from, n))} to ${dest}`;
      } else if (done) prompt = 'Finishing';
      else if (blocked) prompt = 'No moves left';
      else if (!v.past.length) prompt = 'Tap a card to move';
      else prompt = many(v.moves, 'move');
    }
    const free = v.cells.filter((c) => c < 0).length;
    return {
      score: `${count}/52`,
      prompt,
      hints: v.hints,
      a11y: {
        label: `${count} of 52 cards are home after ${many(v.moves, 'move')}.${hint ? ` Try moving the ${said(lead(hint[0], hint[2]))} ${where(hint[1])}.` : ''}`,
        about: [
          count < 52 && `${many(free, 'free cell')} open`,
          count < 52 && 'build down in alternating colors',
        ],
      },
      parts: [
        {
          a11y: 'Free cells, foundations, and eight columns',
          scene: { width: W, height: H, accent: 'sky', shapes, spots },
        },
      ],
      moves,
    };
  },
});

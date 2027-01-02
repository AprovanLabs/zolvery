import {
  cardName,
  defineMini,
  type MiniMove,
  type MiniResolved,
  type MiniTableCommand,
  type MiniTableSaid,
  miniTable,
  miniTableAnswer,
  miniTableTool,
  miniTableWords,
  refuse,
} from 'zolvery';
import {
  advise,
  face,
  joins,
  KINDS,
  legal,
  rank,
  runOf,
  STOCK,
  type Step,
  top,
  type View,
  won,
} from './rules';

/** Most moves listed outright. The rest are still understood when said. */
const LISTED = 120;

const HINTED = ['play the hint', 'take the hint', 'do the hint'];
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const same = (a: Step | null, b: Step) => !!a && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export default defineMini<View>({
  voiceOnly: true,
  view(v, { myTurn, result, watching }) {
    const kind = KINDS[v.kind];
    const done = `${v.home.length} of ${kind.runs} runs finished`;
    if (!myTurn || result || watching || won(v)) return { a11y: `${done}.` };

    const said = (c: number) => {
      const full = cardName(face(c)).toLowerCase();
      return kind.suits === 1 ? full.split(' ')[0] : full;
    };
    const run = (i: number) => runOf(v.cols[i], v.down[i]);
    const lead = (i: number, n: number) => v.cols[i][v.cols[i].length - n];

    const table = miniTable('Ten columns of cards', {
      noun: 'column',
      bare: false,
      place: 'above',
      ask: 'Where to?',
    });
    /** What each thing stands for: a column, and how many cards lifting it takes. */
    const is: { col: number; n: number }[] = [];
    const holder: number[] = [];
    const card = new Map<string, number>();
    v.cols.forEach((col, i) => {
      const u = top(col);
      holder.push(
        table.add({
          n: i + 1,
          ...(u < 0
            ? { name: 'empty', also: ['empty space', 'open space', 'free space', 'gap'] }
            : {}),
          x: i,
          y: 0,
          find: `Column ${i + 1}`,
          label: u < 0 ? `Empty column ${i + 1}` : `Column ${i + 1}, ${said(u)} on top`,
          about: [v.down[i] > 0 && `${count(v.down[i], 'card')} face down`],
        }),
      );
      is.push({ col: i, n: 0 });
    });
    v.cols.forEach((col, i) => {
      // The card that carries the most comes first.
      for (let n = run(i); n >= 1; n--) {
        const c = lead(i, n);
        const k = table.add({
          card: face(c),
          in: holder[i],
          x: i,
          y: col.length - n,
          label: `${cardName(face(c))} in column ${i + 1}`,
        });
        is.push({ col: i, n });
        card.set(`${i}.${n}`, k);
      }
    });
    const dest = (to: number) => (v.cols[to].length ? card.get(`${to}.1`)! : holder[to]);
    const ends = ([from, to, n]: Step) => [table.at(card.get(`${from}.${n}`)!), table.at(dest(to))];

    const where = (to: number) => {
      const u = top(v.cols[to]);
      return u < 0 ? `to empty column ${to + 1}` : `onto the ${said(u)} in ${to + 1}`;
    };
    const words = (m: Step) => {
      const [from, to, n] = m;
      const col = v.cols[from];
      const rest = col.length - n;
      const u = top(v.cols[to]);
      const clears =
        u >= 0 && rank(top(col)) === 0 && joins(lead(from, n), u) && run(to) + n === 13;
      return miniTableWords(`Move the ${said(lead(from, n))} in ${from + 1} ${where(to)}`, {
        icon: 'move',
        ...(same(v.hint, m) ? { aliases: HINTED } : {}),
        about: [
          same(v.hint, m) && 'the hinted move',
          clears && 'finishes a run',
          n > 1 && `moves ${n} cards`,
          !rest ? 'empties its column' : rest === v.down[from] && 'turns up a face-down card',
        ],
      });
    };

    const onto: Step[] = [];
    const park: Step[] = [];
    const empty = v.cols.flatMap((c, i) => (c.length ? [] : [i]));
    v.cols.forEach((col, from) => {
      for (let n = run(from); n >= 1; n--) {
        v.cols.forEach((o, to) => {
          if (o.length && legal(v, from, to, n)) onto.push([from, to, n]);
        });
        // A whole column gains nothing in another empty one.
        if (empty.length && n < col.length) park.push([from, empty[0], n]);
      }
    });
    const listed = [...onto, ...park.filter((m) => m[2] === run(m[0]))];
    for (const m of park) if (listed.length < LISTED && m[2] !== run(m[0])) listed.push(m);
    if (v.hint && v.hint[0] !== STOCK && !listed.some((m) => same(v.hint, m))) listed.push(v.hint);

    const moves: MiniMove[] = listed.map((m) => {
      const [from, to] = ends(m);
      return { from, to, move: ['play', m], a11y: words(m) };
    });

    const resolved = (m: Step): MiniResolved => ({
      move: ['play', m],
      targets: ends(m),
      travels: true,
      a11y: words(m),
    });
    /** The moves that carry what `a` names to what `b` names. */
    const between = (a: MiniTableSaid, b: MiniTableSaid): Step[] => {
      const whole = (s: MiniTableSaid) => s.of.some((k) => is[k] && !is[k].n);
      let goals = [...new Set(b.of.flatMap((k) => (is[k] ? [is[k].col] : [])))];
      // "The empty column" means any of them.
      if (!whole(b) || b.of.filter((k) => is[k] && !is[k].n).length > 1) {
        const first = goals.find((g) => !v.cols[g].length);
        goals = goals.filter((g) => v.cols[g].length || g === first);
      }
      const out: Step[] = [];
      const taken = new Set<string>();
      for (const k of [...a.of].sort((x, y) => x - y)) {
        const s = is[k];
        if (!s?.n) continue;
        for (const to of goals) {
          const key = `${s.col}.${to}`;
          if (taken.has(key) || !legal(v, s.col, to, s.n)) continue;
          if (!v.cols[to].length && s.n === v.cols[s.col].length && whole(a)) continue;
          taken.add(key);
          out.push([s.col, to, s.n]);
        }
      }
      return out;
    };
    if (listed.length)
      moves.push(
        miniTableAnswer({
          a11y: 'Move a card',
          hint: 'Say a card and where it goes, like "7 on 8" or "3 to 5"',
          takes: { rest: true },
          sample: {
            said: [
              { of: [card.get(`${listed[0][0]}.${listed[0][2]}`)!] },
              { of: [holder[listed[0][1]]] },
            ],
          },
          resolve: ({ said: s }: MiniTableCommand) => {
            if (s.length !== 2) return null;
            const found = between(s[0], s[1]);
            if (!found.length) refuse("That card can't go there");
            return found.map(resolved);
          },
        }),
      );

    if (v.deals)
      moves.push({
        to: 'tools:deal',
        move: ['deal'],
        a11y: {
          label: 'Deal a new row',
          icon: 'draw',
          aliases:
            v.hint?.[0] === STOCK
              ? ['deal', 'deal cards', 'draw', ...HINTED]
              : ['deal', 'deal cards', 'draw', 'stock', 'new row', 'next row'],
          about: [
            v.hint?.[0] === STOCK && 'the hinted move',
            v.deals > 1 ? `${v.deals - 1} deals left after` : 'the last deal',
          ],
        },
      });
    const tip = !v.hint
      ? ''
      : v.hint[0] === STOCK
        ? 'Try dealing a new row'
        : `Try the ${said(lead(v.hint[0], v.hint[2]))} in ${v.hint[0] + 1} ${where(v.hint[1])}`;
    // A hint may be refused where nothing in sight helps.
    if (!v.hint && !v.stuck && (advise(v) || !v.back))
      moves.push(
        miniTableTool('Ask for a hint', ['hint'], {
          icon: 'choose',
          aliases: ['hint', 'show a hint', 'give me a hint'],
        }),
      );
    if (v.back)
      moves.push(
        miniTableTool('Undo the last move', ['undo'], { icon: 'undo' }),
        miniTableTool('Start the deal over', ['restart'], {
          icon: 'swap',
          aliases: ['start over', 'reset', 'restart'],
          about: ['puts every card back where it started'],
        }),
      );
    if (v.stuck)
      moves.push(
        miniTableTool('End the game', ['quit'], {
          icon: 'pass',
          aliases: ['end game', 'give up'],
          caution: `Ends the game with ${done}`,
        }),
      );

    const { part, cues } = table.done();
    return {
      prompt:
        tip || (v.stuck ? 'No moves left. Undo or start over' : 'Build down from king to ace'),
      a11y: `${done}. ${count(v.deals, 'deal')} left.`,
      parts: v.deals
        ? [part, { id: 'tools', choices: { items: [{ id: 'deal', label: 'Deal' }] } }]
        : [part],
      moves,
      cues,
      news: tip ? [{ move: ['hint'], says: tip }] : [],
    };
  },
});

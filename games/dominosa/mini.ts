import { defineMini, type MiniPart, type MiniTap, miniGrid, type Sheet } from 'zolvery';
import { count, kind, stranded, type Table, tally, toward } from './dominoes';

const SIDE = ['', 'up', 'right', 'down', 'left'];

export default defineMini<Table & Sheet>({
  settings: { level: 'easy' },
  accent: 'clay',
  things: {
    lay: { icon: 'place', aliases: ['lay', 'pair'] },
    lift: { icon: 'discard', aliases: ['lift', 'remove'] },
  },
  view(s, { result }) {
    const { top, rows, cols, pips, cells } = s;
    const of = (i: number, d: number) => kind(top, pips[i], pips[toward(s, i, d)]);
    const used = tally(s, cells);
    const laid = [...used.values()].reduce((a, b) => a + b, 0);
    const pair = (k: number): [number, number] => [k % (top + 1), Math.floor(k / (top + 1))];
    const name = (k: number) => pair(k).join('–');
    const said = (k: number) => pair(k).join(' and ');
    const twice = [...used].find(([, n]) => n > 1)?.[0] ?? -1;
    const alone = result ? -1 : stranded(s, cells);
    const wrong = new Set(result ? [] : s.wrong);
    const spot = (i: number) => `row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}`;
    const heads = cells.flatMap((d, i) => (d === 2 || d === 3 ? [i] : []));

    const parts: MiniPart[] = [
      {
        ...miniGrid(
          rows,
          cols,
          (i) => {
            const d = cells[i];
            const dup = !!d && used.get(of(i, d))! > 1;
            const flag = wrong.has(i) ? 'wrong' : dup ? 'laid twice' : i === alone && 'shut in';
            return {
              text: String(pips[i]),
              tint: flag ? 'bad' : d ? (result ? 'good' : 'accent') : undefined,
              a11y: {
                label: `Row ${spot(i).slice(4)}, ${pips[i]}`,
                about: [!!d && `paired ${SIDE[d]} with ${pips[toward(s, i, d)]}`, flag],
              },
            };
          },
          {
            look: 'framed',
            // Free numbers share one region, so only dominoes are outlined.
            regions: cells.map((d, i) => (d ? Math.min(i, toward(s, i, d)) : -1)),
          },
        ),
        a11y: 'Dominosa grid',
      },
    ];

    const moves: MiniTap[] = [];
    const left: string[] = [];
    if (!result) {
      const set: [number, number][] = [];
      for (let a = 0; a <= top; a++) for (let b = a; b <= top; b++) set.push([a, b]);
      const per = top > 4 ? 7 : 5;
      parts.push({
        id: 'set',
        a11y: 'Domino set',
        optional: true,
        ...miniGrid(
          Math.ceil(set.length / per),
          per,
          (k) => {
            if (!set[k]) return { off: true };
            const [a, b] = set[k];
            const n = used.get(kind(top, a, b)) ?? 0;
            if (!n) left.push(`${a} and ${b}`);
            return {
              text: `${a}–${b}`,
              faint: n === 1,
              tint: n > 1 ? 'bad' : undefined,
              a11y: `${a} and ${b}, ${n > 1 ? 'laid twice' : n ? 'laid' : 'still to lay'}`,
            };
          },
          { wide: 2.2 },
        ),
      });

      if (laid)
        moves.push({
          to: 'menu',
          label: 'Check',
          mark: 'check',
          move: ['check'],
          a11y: {
            label: 'Check my dominoes',
            icon: 'yes',
            about: ['marks wrong dominoes', 'counts as a hint'],
            aliases: ['check'],
          },
        });
      moves.push({
        to: 'menu',
        label: 'Hint',
        mark: 'star',
        move: ['hint'],
        a11y: {
          label: 'Take a hint',
          icon: 'choose',
          about: ['lays or fixes one domino'],
          aliases: ['hint', 'clue'],
        },
      });
      if (laid)
        moves.push({
          to: 'menu',
          label: 'Clear',
          mark: 'cross',
          move: ['fill', heads.map((i) => [i, 0])],
          a11y: {
            label: 'Start over and clear all dominoes',
            icon: 'discard',
            aliases: ['clear', 'clear all'],
          },
        });

      for (const i of heads) {
        const j = toward(s, i, cells[i]);
        const move: [string, [number, number][]] = ['fill', [[i, 0]]];
        moves.push({
          to: i,
          move,
          a11y: { label: `Take ${said(of(i, cells[i]))} off ${spot(i)}`, thing: 'lift' },
        });
        moves.push({ to: j, move, a11y: { thing: 'lift' } });
      }
      cells.forEach((v, i) => {
        if (v) return;
        for (const d of [2, 3]) {
          const j = toward(s, i, d);
          if (j < 0 || cells[j]) continue;
          const k = of(i, d);
          const move: [string, [number, number][]] = ['fill', [[i, d]]];
          const ask = 'Now pick a neighbor to pair it with';
          moves.push({
            from: i,
            to: j,
            move,
            ask,
            a11y: {
              label: `Place ${said(k)} ${d === 2 ? 'horizontally' : 'vertically'} at ${spot(i)}`,
              thing: 'lay',
              about: [used.has(k) && 'already laid elsewhere'],
            },
          });
          moves.push({ from: j, to: i, move, ask });
        }
      });
    }

    const rest: string[] = [];
    for (let k = 0; k < left.length && rest.length < 4; k += 7)
      rest.push(`still to lay: ${left.slice(k, k + 7).join(', ')}`);
    const missed = wrong.size / 2;
    return {
      score: `${laid}/${count(top)}`,
      prompt: result
        ? ''
        : missed
          ? `${missed} ${missed === 1 ? 'domino is' : 'dominoes are'} wrong`
          : twice >= 0
            ? `The ${name(twice)} is laid twice`
            : alone >= 0
              ? 'That number is shut in with no partner'
              : laid
                ? 'Pair two numbers, or tap a domino to lift it'
                : 'Tap two neighbors to lay a domino',
      a11y: {
        label: result ? 'Every domino is in place' : `${laid} of ${count(top)} dominoes laid`,
        about: result ? [] : ['each pair in the set appears once', ...rest],
      },
      parts,
      moves,
    };
  },
});

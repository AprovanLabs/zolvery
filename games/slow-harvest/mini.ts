import { defineMini, type MiniCell, type MiniMove, miniGrid } from 'zolvery';
import { type Field, finished, g, grow, MOVES, RIPE, SIZE, targets, walk, way } from './field';

interface State extends Field {
  path: number[];
  par: number;
  done: boolean;
}

const heading = (a: number, b: number) =>
  g.row(b) < g.row(a)
    ? 'up'
    : g.row(b) > g.row(a)
      ? 'down'
      : g.col(b) < g.col(a)
        ? 'left'
        : 'right';

export default defineMini<State>({
  accent: 'leaf',
  art: {
    basket: [
      { d: 'M28 44C28 10 72 10 72 44', stroke: 8 },
      { d: 'M12 42H88L78 86H22Z' },
      { d: 'M38 56L40 74M62 56L60 74', paint: 'detail', stroke: 6 },
    ],
  },
  things: {
    basket: { label: 'your basket', about: ['where you stand'], aliases: ['picker', 'you'] },
    crop: { label: 'crop', aliases: ['plant', 'vegetable'] },
    soil: { label: 'bare soil', about: ['you can pass over it'], aliases: ['empty plot'] },
    pick: { icon: 'score', aliases: ['harvest', 'gather', 'take'] },
    bank: { icon: 'score', about: ['ends the game with this score'], aliases: ['finish', 'done'] },
    reset: { icon: 'undo', about: ['puts every crop back'], aliases: ['reset', 'clear'] },
  },
  view(s, { result, room }) {
    const { path, par } = s;
    const w = walk(s, path);
    const n = path.length;
    const left = MOVES - n;
    const over = finished(w);
    const open = result || over ? [] : targets(w);
    const behind = n ? way(n > 1 ? path[n - 2] : s.at, w.at)! : [];
    const before = n ? walk(s, path.slice(0, -1)).crops : w.crops;
    const last = w.picked[n - 1];

    const cell = (i: number): MiniCell => {
      const v = w.crops[i];
      if (i === w.at)
        return {
          tint: 'hold',
          won: !!result,
          piece: { art: 'basket', tone: 'dark', a11y: { label: 'your basket' } },
        };
      if (!v) {
        const k = path.indexOf(i);
        return {
          tint: 'quiet',

          a11y:
            k >= 0
              ? { thing: 'soil', about: [`picked ${w.picked[k]} here on move ${k + 1}`] }
              : { thing: 'soil' },
        };
      }
      const reach = open.includes(i);
      const grew = behind.includes(i) && before[i] < v;
      return {
        text: String(v),
        tint: reach ? 'accent' : undefined,
        faint: open.length > 0 && !reach,
        a11y: {
          thing: 'crop',
          value: v,
          about: [
            v >= RIPE && 'fully ripe',
            grew && `just grew from ${before[i]}`,
            reach && 'in reach',
          ],
        },
      };
    };

    const moves: MiniMove[] = open.map((to) => {
      const v = w.crops[to];
      const passed = way(w.at, to)!;
      const grows = passed.filter((i) => w.crops[i] > 0 && w.crops[i] < RIPE);
      const d = heading(w.at, to);
      const after = walk(w, [to]);
      const stuck = left > 1 && !targets(after).length;
      return {
        to,
        move: ['go', to],
        a11y: {
          label: `Pick ${v}, ${passed.length + 1} ${d}`,
          thing: 'pick',
          value: v,
          about: [
            `brings your harvest to ${w.score + v}`,
            grows.length > 0 &&
              `grows ${grows.map((i) => `${w.crops[i]} to ${grow(w.crops[i])}`).join(', ')}`,
            stuck && 'leaves no crops in reach',
            left === 1 && 'your last move',
          ],
        },
      };
    });
    if (n) {
      moves.push({
        to: 'choices:undo',
        move: ['undo'],
        a11y: { label: 'Undo the last move', about: [`takes back ${last} points`] },
      });
      moves.push({
        to: 'choices:reset',
        move: ['clear'],
        a11y: { label: 'Start over', thing: 'reset' },
      });
    }
    if (over)
      moves.push({
        to: 'choices:bank',
        move: ['bank'],
        a11y: { label: `Bank ${w.score} points`, thing: 'bank' },
      });

    const gap = w.score - par;
    const prompt = result
      ? gap > 0
        ? `${gap} over par. Fine picking!`
        : gap === 0
          ? 'Right on par'
          : `${-gap} short of par`
      : over
        ? left
          ? 'No crops in reach. Bank or undo'
          : 'Out of moves. Bank or undo'
        : n
          ? `Picked ${last}. ${left} ${left === 1 ? 'move' : 'moves'} left`
          : 'Move straight. Crops you pass double';
    return {
      score: w.score,
      prompt,
      a11y: {
        label: `Harvest ${w.score}, par ${par}. ${n ? `Last move picked ${last}. ` : ''}${left} ${left === 1 ? 'move' : 'moves'} left. Basket at row ${g.row(w.at) + 1}, column ${g.col(w.at) + 1}`,
        about: [
          n > 1 && `picked so far: ${w.picked.join(', ')}`,
          !result && 'move straight to a crop to pick it',
          !result && `crops you pass double, up to ${RIPE}`,
        ],
      },
      parts: [
        {
          optional: true,
          stats: [
            { label: 'Par', value: par },
            { label: 'Moves left', value: left, of: MOVES },
          ],
        },
        { a11y: 'Field', ...miniGrid(SIZE, SIZE, cell, { wide: room === 'watch' ? 1 : 1.25 }) },
        ...(result
          ? []
          : [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: over ? 3 : 2,
                  items: [
                    { id: 'undo', label: 'Undo' },
                    { id: 'reset', label: 'Restart' },
                    ...(over ? [{ id: 'bank', label: `Bank ${w.score}`, main: true }] : []),
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});

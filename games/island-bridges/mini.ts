import {
  defineMini,
  type MiniA11y,
  type MiniTap,
  type MiniTone,
  type MiniTrack,
  miniPlaces,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { blocked, chart, groups, type Sea, together, totals } from './islands';

const DOES = ['Remove both bridges', 'Build a bridge', 'Double the bridge'];
const COUNT = ['No bridge', 'One bridge', 'Two bridges'];

export default defineMini<Sea & Sheet>({
  watch: false,
  settings: { level: 'easy' },
  accent: 'sea',
  things: {
    build: { icon: 'build', aliases: ['connect', 'join', 'link', 'add a bridge'] },
    double: { icon: 'build', aliases: ['add another bridge', 'two bridges'] },
    remove: { icon: 'undo', aliases: ['clear', 'erase', 'delete'] },
  },
  view(s, { result, room }) {
    const { size, at, need, cells } = s;
    const c = chart(s);
    const have = totals(c, cells);
    const wrong = new Set(s.wrong);
    const row = (k: number) => Math.floor(at[k] / size);
    const col = (k: number) => at[k] % size;
    const spot = (k: number) => `row ${row(k) + 1}, column ${col(k) + 1}`;
    const between = (e: number) => {
      const { a, b, flat } = c.spans[e];
      return flat
        ? `in row ${row(a) + 1}, columns ${col(a) + 1} to ${col(b) + 1}`
        : `in column ${col(a) + 1}, rows ${row(a) + 1} to ${row(b) + 1}`;
    };

    // Each double bridge is drawn as two lines.
    const grid = miniPlaces(
      size,
      size,
      at.map((_, k) => [col(k), row(k)] as const),
    );
    const bends: [number, number][] = [];
    const links: NonNullable<MiniTrack['links']>[number][] = [];
    const drawn: (MiniTone | null)[] = [];
    const linkA11y: (MiniA11y | null)[] = [];
    c.spans.forEach(({ a, b, flat }, e) => {
      const v = cells[e];
      if (result && !v) return;
      const off = !result && wrong.has(e);
      const tone: MiniTone = off ? 'bad' : 'dark';
      const said: MiniA11y = {
        label: `${COUNT[v]} ${between(e)}`,
        value: v,
        about: [off && 'wrong', !v && blocked(c, cells, e) && 'crossed by another bridge'],
      };
      if (v === 2 && bends.length + 4 <= 120 && links.length + c.spans.length - e + 1 <= 240) {
        for (const d of [-0.17, 0.17]) {
          const n = at.length + bends.length;
          for (const k of [a, b]) {
            const [x, y] = grid.at[k];
            bends.push(flat ? [x, y + d] : [x + d, y]);
          }
          links.push([n, n + 1]);
          drawn.push(tone);
          linkA11y.push(d < 0 ? said : { label: said.label });
        }
      } else {
        links.push([a, b]);
        drawn.push(v ? (v === 2 && !off ? 'accent' : tone) : null);
        linkA11y.push(said);
      }
    });

    const sheet = miniSheet(s, {
      most: 2,
      unit: { one: 'crossing', many: 'crossings' },
      open: (e) => cells[e] > 0 || !blocked(c, cells, e),
    });
    const moves: MiniTap[] = [];
    const back: MiniTap[] = [];
    for (const m of sheet.moves as MiniTap[]) {
      const e = m.to as number;
      const { a, b } = c.spans[e];
      const v = (cells[e] + 1) % 3;
      const after = (k: number) => have[k] - cells[e] + v;
      const a11y: MiniA11y = {
        label: `${DOES[v]} ${between(e)}`,
        thing: ['remove', 'build', 'double'][v],
        value: v,
        about: [
          `joins islands ${need[a]} and ${need[b]}`,
          `leaves them with ${after(a)} of ${need[a]} and ${after(b)} of ${need[b]}`,
        ],
      };
      const ask = 'Tap the island at the other end';
      moves.push({ from: a, to: b, move: m.move, ask, a11y });
      back.push({ from: b, to: a, move: m.move, ask, a11y: a11y.label });
    }

    const total = need.reduce((x, y) => x + y, 0) / 2;
    const built = cells.reduce((x, y) => x + y, 0);
    const extra = have.findIndex((h, k) => h > need[k]);
    const apart = have.every((h, k) => h === need[k]) && !together(groups(c, (e) => cells[e] > 0));
    return {
      score: `${built}/${total}`,
      prompt: result
        ? ''
        : extra >= 0
          ? `An island marked ${need[extra]} has ${have[extra]} bridges`
          : apart
            ? 'Join all islands into one group'
            : room === 'watch'
              ? built
                ? 'Repeat to double or remove'
                : 'Tap two islands'
              : built
                ? 'Build again to double, once more to remove'
                : 'Tap two islands to build a bridge',
      a11y: {
        label: result ? 'All islands are joined' : `${built} of ${total} bridges built`,
        about: result
          ? []
          : [
              "each island's number is how many bridges it needs",
              'at most two bridges between a pair, and bridges never cross',
              'all islands must join into one group',
            ],
      },
      parts: [
        {
          a11y: `${size} by ${size} sea`,
          track: {
            places: { ...grid, bends },
            look: 'none',
            upright: true,
            marks: false,
            links,
            drawn,
            linkA11y,
            cells: need.map((n, k) => ({
              piece: {
                label: String(n),
                tone: have[k] === n ? ('dark' as const) : undefined,
              },
              tint: have[k] > n && !result ? ('bad' as const) : undefined,
              a11y: {
                label: `Island ${n} in ${spot(k)}`,
                value: n,
                about: [
                  !result && `has ${have[k]} of ${n}`,
                  have[k] > n && !result && 'too many bridges',
                ],
              },
            })),
          },
        },
      ],
      moves: moves.concat(back),
      puzzle: sheet.puzzle,
    };
  },
});

import { defineMini, type MiniCell, miniGrid } from 'zolvery';
import { across, choices, ownerOf, PITS, pitOf, row, sow, storeOf } from './pits';

interface State {
  ring: number[];
  turn: number;
  last: { seat: number; from: number; end: number; again: boolean; captured: number } | null;
}

const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;

export default defineMini<State>({
  preview: false,
  order: 10,
  scored: true,
  accent: 'sand',
  things: {
    store: { aliases: ['mancala', 'home', 'bank'] },
    sow: { icon: 'move', aliases: ['sow', 'play'] },
  },
  view({ ring, last }, { me, myTurn, result, room }) {
    const them = 1 - me;
    const small = room === 'watch';
    const cols = small ? PITS : PITS + 2;
    const edge = small ? 0 : 1;
    // The player's row runs left to right along the bottom.
    const at: number[] = [];
    for (let i = 0; i < PITS; i++) {
      at[edge + i] = pitOf(them, PITS - 1 - i);
      at[cols + edge + i] = pitOf(me, i);
    }
    if (!small) {
      at[0] = storeOf(them);
      at[cols - 1] = storeOf(me);
    }
    const name = (p: number) => {
      const o = ownerOf(p);
      return p === storeOf(o) ? `{${o}'s} store` : `{${o}'s} pit ${(p % 7) + 1}`;
    };
    const recent = result ? null : last;
    const cell = (i: number): MiniCell => {
      const p = at[i];
      if (p === undefined) return { off: true };
      const o = ownerOf(p);
      const store = p === storeOf(o);
      const n = ring[p];
      return {
        text: String(n),
        span: store ? 2 : undefined,
        tint: store ? o : undefined,
        faint: !store && n === 0,
        last: !!recent && (recent.end === p || (!!recent.captured && across(recent.end) === p)),
        won: store && result?.winners.length === 1 && result.winners[0] === o,
        a11y: {
          label: `${name(p)}, ${stones(n)}`,
          value: n,
          thing: store ? 'store' : undefined,
          about: [!store && o === me && `${stones(ring[across(p)])} across`],
        },
      };
    };
    const news = !recent
      ? ''
      : recent.again
        ? recent.seat === me
          ? 'Go again'
          : `{${recent.seat}} {${recent.seat}:go|goes} again`
        : recent.captured
          ? `{${recent.seat}} captured ${stones(recent.captured)}`
          : '';
    return {
      prompt: news || (myTurn ? 'Pick a pit to sow' : ''),
      a11y: result
        ? 'The board is cleared'
        : {
            label: `${stones(row(ring, me))} on {${me}'s} side, ${row(ring, them)} on {${them}'s}`,
            about: [recent && `{${recent.seat}} sowed from pit ${(recent.from % 7) + 1}`],
          },
      sides: [{ seat: 0 }, { seat: 1 }],
      parts: [
        { ...miniGrid(2, cols, cell, { look: 'holes', wide: small ? 0.8 : 0.6 }), a11y: 'Board' },
      ],
      moves: myTurn
        ? choices(ring, me).map((p) => {
            const after = ring.slice();
            const r = sow(after, me, p);
            const gain = after[storeOf(me)] - ring[storeOf(me)];
            const n = (p % 7) + 1;
            return {
              to: at.indexOf(p),
              move: ['sow', p] as [string, number],
              a11y: {
                label: `Sow ${stones(ring[p])} from pit ${n}`,
                thing: 'sow',
                icon: r.captured ? 'attack' : 'move',
                value: ring[p],
                about: [
                  r.again && 'extra turn',
                  r.captured > 0 && `captures ${stones(r.captured)}`,
                  !r.again && !r.captured && !r.over && `ends in ${name(r.end)}`,
                  gain > 0 && `adds ${gain} to your store`,
                  r.over && 'ends the game',
                ],
              },
            };
          })
        : [],
    };
  },
});

import { countOf, defineMini, type MiniMove, miniGrid, roundWords, sumDice } from 'zolvery';
import { diceFor, type State, TILES, ways } from './rules';

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  things: {
    shut: { icon: 'place', aliases: ['shut', 'flip', 'close', 'take'] },
  },
  view(s, { myTurn, result, seats }) {
    const solo = seats === 1;
    const t = s.tally;
    const e = s.last;
    const news = !e
      ? ''
      : e.points
        ? `${solo ? 'No' : `{${e.seat}} had no`} tiles for ${sumDice(e.dice)}. ${e.points} left`
        : solo
          ? 'You shut the box!'
          : `{${e.seat}} shut the box!`;
    const live = s.dice.length > 0;
    const ghost = !live && !s.rolls ? e : null;
    const open = ghost ? ghost.open : s.open;
    const dice = ghost ? ghost.dice : s.dice;
    const total = sumDice(s.dice);
    const all = live ? ways(s.open, total) : [];
    const moves: MiniMove[] = [];
    if (myTurn && !live) moves.push({ auto: ['roll'], to: 'act:go', a11y: 'Roll the dice' });
    if (myTurn && live)
      moves.push({
        pick: {
          from: [...new Set(all.flat())].sort((a, b) => a - b).map((n) => `grid:${n - 1}`),
          submit: 'act:go',
          a11y: { label: `Shut tiles that add up to ${total}`, thing: 'shut' },
          sets: all.map((w) => ({
            set: w.map((n) => `grid:${n - 1}`),
            move: ['shut', w],
            label: `Shut ${w.join('+')}`,
            a11y: {
              label: `Shut ${w.join(' and ')}`,
              thing: 'shut',
              about: [w.length === s.open.length && 'shuts the box'],
            },
          })),
        },
      });
    return {
      ...(solo ? { score: t.scores[0] } : {}),
      prompt: result
        ? news
        : !myTurn
          ? live
            ? `{${t.turn}} rolled ${total}`
            : news
          : live
            ? `Shut tiles that make ${total}`
            : ghost
              ? news
              : diceFor(open) === 1
                ? 'Roll one die'
                : 'Roll the dice',
      a11y: {
        label: `${roundWords(t)}. Open tiles: ${open.join(', ') || 'none'}`,
        about: [ghost && news, live && `rolled ${total}`, 'fewest points wins'],
      },
      parts: [
        {
          a11y: ghost ? 'Tiles from the last turn' : 'Tiles',
          directions: false,
          ...miniGrid(
            3,
            3,
            (i) => {
              const n = TILES[i];
              const up = open.includes(n);
              return {
                text: String(n),
                faint: !up,
                tint: up ? (ghost ? 'bad' : 'brown') : 'quiet',
                a11y: { label: up ? `Tile ${n}` : `Tile ${n}, shut`, value: n },
              };
            },
            { look: 'tiles', wide: 1.6 },
          ),
        },
        {
          a11y: 'Dice',
          dice: {
            dice,
            most: 2,
            total: true,
            dim: live ? undefined : dice.map((_, i) => i),
          },
        },
        ...(result
          ? []
          : [
              {
                id: 'act',
                a11y: 'Actions',
                choices: {
                  items: [{ id: 'go', label: live ? 'Shut' : 'Roll', main: true }],
                },
              },
            ]),
        ...(solo
          ? [
              {
                optional: true,
                a11y: 'Progress',
                stats: [
                  { label: 'Round', value: t.round, of: t.rounds },
                  { label: 'Open', value: sumDice(open), a11y: `${countOf(sumDice(open))} open` },
                ],
              },
            ]
          : []),
      ],
      moves,
    };
  },
});

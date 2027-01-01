import { defineMini, MINI_INPUT, type MiniMove } from 'zolvery';
import { choices, combo, DICE, MAX_ROLLS, type State, score, usable } from './rules';

export default defineMini<State>({
  watch: 1,
  scored: true,
  order: 3,
  players: 3,
  settings: { rounds: '5' },
  accent: 'clay',
  things: {
    roll: { icon: 'roll', aliases: ['roll', 'push', 'risk it'] },
    bank: { icon: 'score', aliases: ['bank', 'stop', 'cash in'], about: ['ends your turn'] },
  },
  view(s, { myTurn, result }) {
    const l = s.last;
    const news = !l
      ? ''
      : l.bust
        ? `{${l.seat}} busted${l.lost ? ` and lost ${l.lost}` : ''}.`
        : `{${l.seat}} banked ${l.banked}.`;
    const live = s.dice.length > 0;
    const dice = live ? s.dice : l?.bust ? l.dice : (l?.kept.slice(0, DICE) ?? []);
    const worth = (set: number[]) => score(set.map((i) => s.dice[i]));
    const sets = live ? choices(s.dice) : [];
    const best = sets.reduce((a, b) => (worth(b) > worth(a) ? b : a), sets[0] ?? []);
    const alike = [1, 2, 3, 4, 5, 6]
      .map((f) => s.dice.flatMap((d, i) => (d === f ? [i] : [])))
      .filter((g) => g.length > 1);
    const big = live ? combo(s.dice) : null;
    const named = (set: number[]) =>
      big && set.length === DICE ? big.name.toLowerCase() : set.map((i) => s.dice[i]).join(', ');
    const moves: MiniMove[] = [];
    if (myTurn && !live) moves.push({ auto: ['roll', []], to: 'act:roll' });
    if (myTurn && live) {
      if (s.rolls < MAX_ROLLS)
        moves.push({
          pick: {
            submit: 'act:roll',
            move: ['roll', MINI_INPUT],
            alike,
            start: best,
            a11y: { label: 'Keep these dice and roll again', thing: 'roll' },
            sets: sets.map((set) => {
              const left = DICE - s.kept.length - set.length || DICE;
              return {
                set,
                label: `Roll ${left}`,
                a11y: {
                  label: `Keep ${named(set)} and roll ${left}`,
                  thing: 'roll',
                  value: worth(set),
                  about: [`worth ${worth(set)} points`, `risks ${s.pot + worth(set)} points`],
                },
              };
            }),
          },
        });
      moves.push({
        pick: {
          submit: 'act:bank',
          move: ['bank', MINI_INPUT],
          alike,
          start: best,
          a11y: { label: 'Bank these points', thing: 'bank' },
          sets: sets.map((set) => ({
            set,
            label: `Bank ${s.pot + worth(set)}`,
            a11y: {
              label: `Keep ${named(set)} and bank ${s.pot + worth(set)}`,
              thing: 'bank',
              value: s.pot + worth(set),
            },
          })),
        },
      });
    }
    const prompt = result
      ? news
      : !myTurn
        ? live
          ? `{${s.turn}} has ${s.pot} at stake`
          : news
        : !live
          ? `${news} Your roll`.trim()
          : s.rolls >= MAX_ROLLS
            ? 'Last roll. Time to bank'
            : big
              ? `${big.name}!`
              : s.rolls === 1 && news
                ? `${news} Your roll`
                : s.kept.length
                  ? 'Bank now, or risk it all?'
                  : 'Keep dice that score';
    return {
      prompt,
      a11y: `Round ${s.round} of ${s.rounds}. ${s.pot} points set aside this turn`,
      parts: [
        {
          optional: true,
          a11y: 'This turn',
          stats: [
            { label: 'Round', value: s.round, of: s.rounds },
            { label: 'Kept', value: s.pot, a11y: `${s.pot} points set aside` },
          ],
        },
        {
          a11y: live ? 'Dice rolled' : 'Last dice',
          dice: {
            dice,
            most: DICE,
            dim: live
              ? dice.flatMap((_, i) => (usable(dice, i) ? [] : [i]))
              : dice.map((_, i) => i),
          },
        },
        ...(result
          ? []
          : [
              {
                id: 'act',
                a11y: 'Actions',
                choices: {
                  cols: 2,
                  items: [
                    { id: 'roll', label: 'Roll' },
                    { id: 'bank', label: 'Bank', main: true },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});

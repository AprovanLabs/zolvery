import {
  countOf,
  defineMini,
  type MiniMove,
  type MiniPart,
  miniReroll,
  miniRival,
  openDice,
  roundWords,
  sumDice,
} from 'zolvery';
import { GOAL, highest, hitsOf, keptSum, type State } from './rules';

const penalties = (n: number) => countOf(n, 'penalty', 'penalties');

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  players: 3,
  things: {
    keep: { icon: 'keep', aliases: ['keep all', 'stop', 'bank'] },
  },
  view(s, ctx) {
    const { myTurn, result } = ctx;
    const t = s.tally;
    const e = s.last;
    const news = !e
      ? ''
      : e.total < GOAL
        ? `{${e.seat}} made ${e.total} and took ${penalties(e.points)}`
        : e.total === GOAL
          ? `{${e.seat}} made exactly 30`
          : !e.hits
            ? `{${e.seat}} made ${e.total} but hit no ${e.total - GOAL}s`
            : `{${e.seat}} gave {${e.to}} ${penalties(e.points)}`;
    const live = s.turn.dice.length > 0;
    const hunting = s.phase !== 'climb';
    const ghost = !live && !hunting ? e : null;
    const open = openDice(s.turn);
    const base = keptSum(s);
    const hits = ghost ? ghost.hits : hitsOf(s);
    const target = ghost ? Math.max(0, ghost.total - GOAL) : s.target;
    const sum = ghost ? ghost.total : hunting ? GOAL + target : base;
    const worth = hits * target;
    const total = (f: number[]) => base + sumDice(f);
    const { part, moves } = miniReroll(s.turn, ctx, {
      submit: 'act:go',
      last: hunting ? s.climbed : ghost?.dice,
      forced: hunting,
      rolling: s.phase !== 'give',
      sets: open.slice(1).map((_, i) => highest(s.turn, i + 1)),
      a11y: { label: 'Keep these dice and roll the rest', icon: 'roll' },
      each: (f) => ({
        label: `Roll ${open.length - f.length}`,
        a11y: {
          label: `Keep ${f.join(', ')} and reroll ${open.length - f.length}`,
          icon: 'roll',
          value: total(f),
          about: [`makes ${total(f)} of 30`],
        },
      }),
    });
    const all: MiniMove[] = moves.slice();
    const full = sumDice(s.turn.dice);
    const climbing = live && !hunting;
    if (myTurn && climbing)
      all.push({
        to: 'act:keep',
        move: ['keep'],
        a11y: {
          label: `Keep all dice for ${full}`,
          thing: 'keep',
          value: full,
          about: [
            full < GOAL
              ? `costs you ${penalties(GOAL - full)}`
              : full > GOAL
                ? `hunt for ${full - GOAL}s`
                : 'nobody pays',
          ],
        },
      });
    const parts: MiniPart[] = [
      {
        optional: s.phase === 'give',
        a11y: 'This turn',
        stats: target
          ? [
              { label: 'Target', value: target, a11y: `Hunting ${target}s` },
              { label: 'Hits', value: hits, of: 6, look: 'pips' },
              { label: 'To give', value: worth, a11y: `${penalties(worth)} to give` },
            ]
          : [{ label: 'Climb', value: sum, of: GOAL, look: 'meter' }],
      },
      part,
    ];
    if (s.phase === 'give' && myTurn && !result) {
      const r = miniRival(t, ctx, 'give', { label: `Give ${penalties(worth)} to`, icon: 'attack' });
      parts.push(r.part);
      all.push(...r.moves);
    } else if (!result)
      parts.push({
        id: 'act',
        a11y: 'Actions',
        choices: {
          cols: 2,
          items: [
            { id: 'go', label: 'Roll', main: true },
            { id: 'keep', label: climbing ? `All for ${full}` : 'Keep all' },
          ],
        },
      });
    const prompt = result
      ? news
      : !myTurn
        ? hunting
          ? `{${t.turn}} is hunting ${target}s`
          : live
            ? `{${t.turn}} has ${sum} of 30`
            : news
        : s.phase === 'give'
          ? `Who takes ${penalties(worth)}?`
          : hunting
            ? `Each ${target} is ${penalties(target)} for a rival`
            : live
              ? 'Keep at least one die'
              : news || 'Roll all six dice';
    return {
      prompt,
      a11y: {
        label: `${roundWords(t)}. ${target ? `Hunting ${target}s, ${countOf(hits, 'hit')}` : `${sum} of 30 kept`}`,
        about: [ghost && news, 'fewest penalties wins'],
      },
      parts,
      moves: all,
    };
  },
});

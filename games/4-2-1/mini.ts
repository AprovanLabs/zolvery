import { countOf, defineMini, type MiniMove, type MiniPart, miniReroll, rollsLeft } from 'zolvery';
import { nameOf, read, type State, short, standing } from './rules';

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  players: 3,
  things: {
    stop: { icon: 'keep', aliases: ['stop', 'stay', 'stand', 'hold'] },
  },
  view(s, ctx) {
    const { myTurn, result } = ctx;
    const t = s.tally;
    const e = s.last;
    const news = e
      ? `{${e.winner}} won with ${short(standing(e.hands).top.dice)} and gave {${e.loser}} ${countOf(e.moved, 'token')}`
      : '';
    const live = s.turn.dice.length > 0;
    const recap = !live && !s.hands.length ? e : null;
    const hands = recap ? recap.hands : s.hands;
    const { top, low } = standing(hands);
    const shown = live ? s.turn.dice : recap ? top.dice : hands[hands.length - 1]?.dice;
    const left = rollsLeft(s.turn);
    const { part, moves } = miniReroll(s.turn, ctx, { submit: 'act:go', last: shown });
    const all: MiniMove[] = moves.slice();
    const worth = live ? read(s.turn.dice).worth : 0;
    if (myTurn && live)
      all.push({
        to: 'act:stop',
        move: ['stop'],
        a11y: {
          label: `Stop on ${short(s.turn.dice)}`,
          thing: 'stop',
          value: worth,
          about: [
            `worth ${countOf(worth, 'token')}`,
            !s.hands.length && `everyone gets ${countOf(s.turn.rolls, 'roll')}`,
          ],
        },
      });
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'This roll',
        stats: [
          {
            label: shown ? (read(shown).kind === 'pair' ? 'Two ones' : nameOf(shown)) : 'Roll',
            value: shown ? read(shown).worth : '–',
            a11y: shown
              ? `${nameOf(shown)}, worth ${countOf(read(shown).worth, 'token')}`
              : 'No roll yet',
          },
          { label: 'Rolls left', value: left, of: s.turn.limit, look: 'pips' },
        ],
      },
      part,
    ];
    if (hands.length)
      parts.push({
        optional: true,
        a11y: recap ? 'Rolls last round' : 'Rolls this round',
        roster: {
          look: 'strip',
          players: hands.map((h) => ({
            seat: h.seat,
            tag: short(h.dice),
            on: h === top,
            a11y: {
              label: `{${h.seat}} rolled ${short(h.dice)}`,
              about: [h === top && 'best', h === low && hands.length > 1 && 'worst'],
            },
          })),
        },
      });
    if (!result)
      parts.push({
        id: 'act',
        a11y: 'Actions',
        choices: {
          cols: 2,
          items: [
            { id: 'go', label: 'Roll', main: true },
            { id: 'stop', label: 'Stop' },
          ],
        },
      });
    const prompt = result
      ? news
      : !myTurn
        ? live
          ? `{${t.turn}} rolled ${short(s.turn.dice)}`
          : recap
            ? news
            : `{${t.turn}} to roll`
        : !live
          ? recap
            ? news
            : 'Roll the dice'
          : s.hands.length
            ? `${short(top.dice)} leads. ${countOf(left, 'roll')} left`
            : `Stop now to allow ${countOf(s.turn.rolls, 'roll')}`;
    return {
      prompt,
      lines: 2,
      a11y: {
        label: `Round ${t.round}. ${top ? `Best roll ${short(top.dice)} by {${top.seat}}` : 'No rolls yet'}`,
        about: [recap && news, 'first to get rid of all tokens wins'],
      },
      parts,
      moves: all,
    };
  },
});

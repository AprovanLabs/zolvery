import { defineMini, miniButton, miniGrid, miniTravel } from 'zolvery';
import {
  EACH,
  g,
  HILL,
  HOLD,
  isCommander,
  isLate,
  ROUNDS,
  SIZE,
  sideOf,
  startOf,
  type View,
  WOODS,
} from './rules';

const kind = (p: number) => (isCommander(p) ? 'commander' : 'company');
const SIDES = ['left', 'middle', 'right'];
const ALSO = [['western'], ['center', 'centre', 'central'], ['eastern']];

export default defineMini<View>({
  voiceOnly: true,
  scored: true,
  things: { commander: 'commander', company: 'company' },
  view(v, { myTurn, result, watching }) {
    const me = v.me;
    const live = myTurn && !result && !watching && me >= 0;
    const flip = me === 1;
    const own = me >= 0 ? Array.from({ length: EACH }, (_, k) => me * EACH + k) : [];
    const held = own.map((p) => v.at[p]);
    const side = (f: number) => (flip ? 2 - f : f);
    const flagName = (f: number) => `${SIDES[side(f)]} flag`;
    const play = miniTravel({
      rows: SIZE,
      cols: SIZE,
      names: 'squares',
      flip,
      live,
      verb: 'Send',
      move: ['order', { piece: '$mini.0', to: '$mini.1' }],
      reach: g.cells.filter((i) => !held.includes(i)),
      pieces: own.map((p) => {
        const going = v.late[p] >= 0 ? v.late[p] : v.goal[p];
        return {
          at: v.at[p],
          value: p % EACH,
          name: kind(p),
          aliases: isCommander(p)
            ? ['general', 'leader', 'captain', 'star', 'boss']
            : ['unit', 'squad', 'troop', 'troops', 'soldier', 'soldiers'],
          about: [
            ...(isLate(v.at, p) ? ['out of range, so the order starts next round'] : []),
            ...(going >= 0 ? [`heading to ${g.name(going)}`] : []),
          ],
          ...(going >= 0 ? { stay: startOf(v, p) } : {}),
        };
      }),
      spots: v.flags.map((at, f) => ({
        at,
        names: [flagName(f), ...ALSO[side(f)].map((w) => `${w} flag`), 'flag'],
      })),
      words: ['order', 'orders', 'march', 'deploy', 'advance', 'command', 'capture', 'claim'],
      noTo: (i) => (held.includes(i) ? 'One of your pieces stands there' : ''),
    });
    const keep = miniButton('Keep current orders', ['order', HOLD], 'keep', {
      label: 'Keep current orders',
      icon: 'pass',
      aliases: ['pass', 'skip', 'keep orders', 'hold', 'no order', 'continue'],
      about: ['gives no new order this round'],
    });
    const clash = v.clashes[0];
    const news = !clash
      ? ''
      : v.clashes.length > 1
        ? `${v.clashes.length} clashes last round.`
        : clash.won < 0
          ? 'A clash ended in a tie.'
          : `{${clash.won}} won a clash.`;
    const next =
      me < 0
        ? ''
        : v.streak[me]
          ? 'Keep two flags this round to win'
          : v.streak[1 - me]
            ? `Take a flag this round or {${1 - me}} wins`
            : v.round === ROUNDS - 1
              ? 'Most flags after this round wins'
              : 'Pick a piece to order';
    return {
      prompt: live ? `${news} ${next}`.trim() : '',
      private: true,
      a11y: {
        label: `Round ${Math.min(ROUNDS, v.round + 1)} of ${ROUNDS}`,
        about: [
          'hold two of three flags for two rounds in a row',
          ...v.flags.map((at, f) => {
            const who = v.held[f];
            return `${flagName(f)} on ${g.name(at)}: ${who < 0 ? 'free' : `held by {${who}}`}`;
          }),
        ],
      },
      parts: [
        {
          a11y: 'Map',
          ...miniGrid(
            SIZE,
            SIZE,
            (i) => {
              const p = v.at.indexOf(i);
              const f = v.flags.indexOf(i);
              const words = [g.name(i)];
              if (f >= 0) words.push(flagName(f));
              if (v.map[i] === WOODS) words.push('woods');
              if (v.map[i] === HILL) words.push('hill');
              if (p >= 0) words.push(`{${sideOf(p)}'s} ${kind(p)}`);
              return {
                a11y: words.join(', '),
                ...(p >= 0 ? { piece: { seat: sideOf(p), a11y: { thing: kind(p) } } } : {}),
              };
            },
            { flip },
          ),
        },
        ...(live ? [keep.part] : []),
      ],
      moves: live ? [...play.moves, ...keep.moves] : [],
      cues: play.cues,
    };
  },
});

import { defineMini, type MiniPlace, type MiniTap, miniPlaces } from 'zolvery';
import {
  apply,
  canMove,
  count,
  flies,
  G,
  LINKS,
  millsAt,
  type Play,
  POINTS,
  plays,
  QUIET_LIMIT,
  type State,
  THROUGH,
} from './board';

const PLACES = miniPlaces(
  7,
  7,
  POINTS.map((i) => [G.col(i), G.row(i)]),
);
const INDEX = G.fill((i) => POINTS.indexOf(i));
const LINES = LINKS.map(([a, b]) => [INDEX[a], INDEX[b]] as const);

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  lines: 0,
  things: {
    man: { label: 'piece', aliases: ['man', 'counter', 'stone'] },
    mill: {
      about: ['makes a mill'],
      aliases: ['make a mill', 'three in a row', 'remove', 'take'],
      icon: 'attack',
    },
    fly: { aliases: ['fly', 'jump anywhere'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, hand, turn, last, over } = s;
    const live = !result && !over;
    const them = 1 - me;
    const winner = over === 'two' || over === 'stuck' ? turn : -1;
    const mover = winner >= 0 ? turn : 1 - turn;
    const lit = last && last.take >= 0 ? millsAt(board, last.to) : [];

    const cells = POINTS.map((i): MiniPlace => {
      const p = board[i];
      return {
        label: p ? `${G.name(i)}, {${p - 1}'s} piece` : G.name(i),
        last: live && !!last && (last.to === i || last.from === i),
        tint: lit.some((l) => l.includes(i)) ? 'good' : undefined,
        won: winner >= 0 && p === winner + 1,
        piece: p
          ? {
              seat: p - 1,
              a11y: { thing: 'man', about: [millsAt(board, i).length > 0 && 'in a mill'] },
            }
          : undefined,
      };
    });

    const flying = flies(board, hand, me);
    const open = live && myTurn ? plays(board, hand, me) : [];
    const theirs = count(board, them) + hand[them];
    const moves = open.map((m): MiniTap => {
      const { from, to, take } = m;
      const path = [from, to, take].filter((i) => i >= 0).map((i) => INDEX[i]);
      const b = apply(board.slice(), m, me);
      const left = hand.slice();
      if (from < 0) left[me]--;
      const wins = (take >= 0 && theirs <= 3) || !canMove(b, left, them);
      const blocks =
        take < 0 && THROUGH[to].some((l) => l.every((j) => j === to || board[j] === them + 1));
      const verb = flying ? 'Fly' : 'Move';
      const go = from < 0 ? `Place on ${G.name(to)}` : `${verb} ${G.name(from)} to ${G.name(to)}`;
      const move: [string, Play] = ['play', { from, to, take }];
      return {
        path,
        move,
        ask:
          take >= 0
            ? from < 0
              ? 'Take a piece'
              : 'Then take one'
            : flying
              ? 'Fly anywhere'
              : 'Where to?',
        a11y: {
          label: take >= 0 ? `${go} and take ${G.name(take)}` : go,
          thing: take >= 0 ? 'mill' : flying ? 'fly' : undefined,
          icon: take >= 0 ? 'attack' : from < 0 ? 'place' : undefined,
          about: [
            wins && 'wins the game',
            !wins && take >= 0 && `leaves them ${theirs - 1} pieces`,
            !wins && take >= 0 && theirs === 4 && !hand[them] && 'lets them fly',
            blocks && 'blocks their mill',
          ],
        },
      };
    });

    const quiet = s.seen.length - 1;
    const ending =
      over === 'two'
        ? `{${1 - turn}} {${1 - turn}:have|has} too few pieces to make a mill.`
        : over === 'stuck'
          ? `{${1 - turn}} {${1 - turn}:are|is} blocked in.`
          : over === 'repeat'
            ? 'The same position came up three times.'
            : over === 'quiet'
              ? 'Fifty moves each without a capture.'
              : '';
    const news = !last
      ? ''
      : last.take >= 0
        ? `{${mover}} made a mill and took the piece on ${G.name(last.take)}.`
        : last.from < 0
          ? `{${mover}} placed on ${G.name(last.to)}.`
          : `{${mover}} moved from ${G.name(last.from)} to ${G.name(last.to)}.`;
    const prompt = !open.length
      ? ''
      : hand[me]
        ? `${hand[me]} to place`
        : flying
          ? 'Fly a piece'
          : 'Move a piece';

    return {
      prompt: live ? prompt : undefined,
      parts: [
        {
          a11y: 'Board',
          track: {
            places: PLACES,
            cells,
            links: LINES,
            look: 'dots',
            marks: false,
          },
        },
      ],
      moves,
      a11y: {
        label: ending || news || 'Place your nine pieces one at a time.',
        about: [
          live && hand[me] > 0 && `you have ${hand[me]} left to place`,
          live && hand[them] > 0 && `{${them}} has ${hand[them]} left to place`,
          live && flying && 'you can fly to any empty point',
          live && flies(board, hand, them) && `{${them}} can fly`,
          live &&
            quiet >= QUIET_LIMIT - 20 &&
            `draw after ${QUIET_LIMIT - quiet} more moves without a capture`,
        ],
      },
    };
  },
});

import { defineMini, type MiniPiece, type MiniPlace, miniPlaces, type PieceArt } from 'zolvery';
import {
  apply,
  canMove,
  type Ending,
  G,
  GOAL,
  GOAT,
  legal,
  prey,
  QUIET_LIMIT,
  room,
  type State,
  seatOf,
  TIGER,
} from './board';

const ART: Record<string, PieceArt> = {
  tiger: [
    { circle: [23, 24, 13.5] },
    { circle: [77, 24, 13.5] },
    {
      d: 'M50 16.7C72.9 16.7 89.6 31.2 89.6 52.1C89.6 75 72.9 89.6 50 89.6C27.1 89.6 10.4 75 10.4 52.1C10.4 31.2 27.1 16.7 50 16.7Z',
    },
    {
      d: 'M50 21V33M38 23L41 31M62 23L59 31M15 48L24 51M16 62L24 60M85 48L76 51M84 62L76 60',
      paint: 'detail',
      stroke: 4.5,
    },
    { circle: [34.4, 46.7, 5], paint: 'detail' },
    { circle: [65.6, 46.7, 5], paint: 'detail' },
    { d: 'M43 60H57L50 68Z', paint: 'detail' },
    { d: 'M50 67.7C50 75 44 77 40 73M50 67.7C50 75 56 77 60 73', paint: 'detail', stroke: 4 },
  ],
  goat: [
    {
      d: 'M35.4 31.2C33.3 18.7 27.1 10.4 16.7 8.3C20.8 16.7 22.9 25 25 35.4ZM64.6 31.2C66.7 18.7 72.9 10.4 83.3 8.3C79.2 16.7 77.1 25 75 35.4Z',
    },
    {
      d: 'M31.2 39.6C20.8 37.5 12.5 41.7 8.3 50C16.7 54.2 25 52.1 31.2 47.9ZM68.7 39.6C79.2 37.5 87.5 41.7 91.7 50C83.3 54.2 75 52.1 68.7 47.9Z',
    },
    { d: 'M41.7 75L50 93.7L58.3 75Z' },
    {
      d: 'M50 22.9C64.6 22.9 70.8 33.3 70.8 45.8C70.8 56.2 66.7 64.6 64.6 72.9C62.5 81.2 56.2 83.3 50 83.3C43.7 83.3 37.5 81.2 35.4 72.9C33.3 64.6 29.2 56.2 29.2 45.8C29.2 33.3 35.4 22.9 50 22.9Z',
    },
    { circle: [40.6, 47.9, 4.5], paint: 'detail' },
    { circle: [59.4, 47.9, 4.5], paint: 'detail' },
    { d: 'M44.8 69.8C47.9 72.9 52.1 72.9 55.2 69.8', paint: 'detail', stroke: 4 },
  ],
};

const PLACES = miniPlaces(
  5,
  5,
  G.cells.map((i) => [G.col(i), G.row(i)]),
);
const ENDINGS: Record<Ending, string> = {
  caught: 'The tigers caught five goats.',
  trapped: 'Every tiger is trapped.',
  stuck: 'The goats have no moves left.',
  quiet: 'Fifty moves each without a catch.',
};
const kind = (p: number) => (p === TIGER ? 'tiger' : 'goat');
const trapped = (b: number[]) => G.cells.filter((i) => b[i] === TIGER && !room(b, i)).length;

export default defineMini<State>({
  watch: false,
  accent: 'sand',
  art: ART,
  things: {
    tiger: { label: 'tiger', aliases: ['cat', 'hunter'] },
    goat: { label: 'goat', aliases: ['sheep', 'kid'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, side, hand, caught, last, over } = s;
    const live = !result && !over;
    const piece = (p: number): MiniPiece => ({ seat: seatOf(s, p), art: kind(p) });
    const open = live && myTurn ? legal(s) : [];
    const placing = side === GOAT && hand > 0;
    const hunting = open.some((m) => prey(board, m.from, m.to) >= 0);
    const stuck = over === 'trapped' ? 4 : trapped(board);
    const quiet = s.seen.length - 1;

    const cells = board.map((p, i): MiniPlace => {
      const held = p === TIGER && !room(board, i);
      return {
        label: p ? `${G.name(i)}, ${kind(p)}` : G.name(i),
        last: live && last?.to === i,
        won: !!over && over !== 'quiet' && p === side,
        piece: p ? { ...piece(p), a11y: held ? { about: ['trapped'] } : undefined } : undefined,
      };
    });

    const moves = open.map((m) => {
      const { from, to } = m;
      const took = prey(board, from, to);
      const b = board.slice();
      apply(b, m);
      const hand2 = from < 0 ? hand - 1 : hand;
      const wins = (took >= 0 && caught + 1 >= GOAL) || !canMove(b, hand2, 3 - side);
      const more = side === GOAT ? trapped(b) - stuck : 0;
      const move: [string, { from: number; to: number }] = ['play', { from, to }];
      return {
        from: from < 0 ? undefined : from,
        to,
        move,
        ask: from < 0 ? undefined : 'Choose where to move',
        a11y: {
          label:
            from < 0
              ? `Place a goat on ${G.name(to)}`
              : took >= 0
                ? `Catch the goat on ${G.name(took)} with the tiger on ${G.name(from)}`
                : `Move the ${kind(side)} from ${G.name(from)} to ${G.name(to)}`,
          icon: took >= 0 ? ('attack' as const) : from < 0 ? ('place' as const) : undefined,
          about: [
            took >= 0 && `lands on ${G.name(to)}`,
            took >= 0 && !wins && `${caught + 1} of ${GOAL} goats caught`,
            wins && 'wins the game',
            !wins && more > 0 && (more > 1 ? `traps ${more} tigers` : 'traps a tiger'),
            from < 0 && !hand2 && 'the last goat to place',
          ],
        },
      };
    });

    const hunter = me === s.tigers;
    let prompt = '';
    if (open.length) {
      if (quiet >= QUIET_LIMIT - 20)
        prompt = `Draw in ${QUIET_LIMIT - quiet} moves without a catch`;
      else if (!last) prompt = 'Place a goat. Trap all four tigers';
      else if (last.took >= 0) prompt = `Goat caught! ${placing ? 'Place a goat' : 'Move a goat'}`;
      else if (placing) prompt = 'Place a goat';
      else if (hunting) prompt = 'A tiger can catch a goat';
      else if (side === TIGER)
        prompt = !caught && hand > 15 ? 'Move a tiger. Catch five goats' : 'Move a tiger';
      else prompt = 'Move a goat one step';
    }
    const news = !last
      ? ''
      : last.took >= 0
        ? `A tiger caught the goat on ${G.name(last.took)}.`
        : last.from < 0
          ? `A goat was placed on ${G.name(last.to)}.`
          : `A ${kind(board[last.to])} moved from ${G.name(last.from)} to ${G.name(last.to)}.`;

    return {
      prompt: live ? prompt : over ? ENDINGS[over] : undefined,
      parts: [
        {
          a11y: 'Board',
          track: { places: PLACES, cells, links: G.links, look: 'dots', marks: false },
        },
        {
          optional: true,
          stats: [
            {
              label: 'Caught',
              value: caught,
              of: GOAL,
              look: 'pips',
              a11y: `${caught} of ${GOAL} goats caught`,
            },
            hand > 0
              ? { label: 'To place', value: hand, a11y: `${hand} goats left to place` }
              : {
                  label: 'Trapped',
                  value: stuck,
                  of: 4,
                  look: 'pips',
                  a11y: `${stuck} of 4 tigers trapped`,
                },
          ],
        },
      ],
      moves,
      sides: [0, 1].map((seat) => piece(seat === s.tigers ? TIGER : GOAT)),
      a11y: {
        label: over ? ENDINGS[over] : `${news} ${caught} of ${GOAL} goats caught.`.trim(),
        about: [
          `you play the ${hunter ? 'tigers' : 'goats'}`,
          hand > 0 && `${hand} goats left to place`,
          stuck > 0 && `${stuck} of 4 tigers trapped`,
          hunting && 'a tiger can catch a goat',
          live &&
            quiet >= QUIET_LIMIT - 20 &&
            `draw after ${QUIET_LIMIT - quiet} more moves without a catch`,
        ],
      },
    };
  },
});

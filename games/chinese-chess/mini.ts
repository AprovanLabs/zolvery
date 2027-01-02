import {
  defineMini,
  type MiniPart,
  type MiniPiece,
  type MiniPlace,
  type MiniTap,
  miniPlaces,
  type PieceArt,
  type PieceLayer,
} from 'zolvery';
import {
  attacked,
  BOARD,
  canMove,
  crossed,
  fromOf,
  GENERAL,
  inCheck,
  kindOf,
  make,
  SOLDIER,
  sideOf,
  toOf,
  unmake,
} from './board';
import { allowed, type Ending, POINTS, type State, seatOf } from './match';

const NAMES = ['', 'soldier', 'guard', 'elephant', 'horse', 'cannon', 'chariot', 'general'];
const cut = (d: string): PieceLayer => ({ d, paint: 'detail', stroke: 5 });

const ART: Record<string, PieceArt> = {
  soldier: [
    { d: 'M40.6 55.4H59.5C59.5 66.2 64.9 73 73 78.4V86.5H27.1V78.4C35.2 73 40.6 66.2 40.6 55.4Z' },
    { rect: [32.5, 48.7, 35.1, 10, 4] },
    { circle: [50, 30.4, 16.9] },
  ],
  guard: [
    {
      d: 'M50 10.9C62.2 19 73 21.7 83.8 21.7V46C83.8 67.6 70.2 81.1 50 90.5C29.8 81.1 16.2 67.6 16.2 46V21.7C27.1 21.7 37.9 19 50 10.9Z',
    },
    cut('M50 25.7V73M32.5 43.3H67.6'),
  ],
  elephant: [
    {
      d: 'M37.9 24.4C44.6 16.2 55.4 16.2 62.2 24.4C74.3 13.6 95.9 17.6 95.9 39.2C95.9 56.8 86.5 68.9 75.7 68.9C71.6 68.9 67.6 67.6 64.9 64.9L59.5 71.6V81.1C59.5 86.5 64.9 87.8 67.6 83.8L75.7 89.2C67.6 101.3 44.6 98.6 44.6 81.1V71.6L35.2 64.9C32.5 67.6 28.4 68.9 24.4 68.9C13.6 68.9 4.1 56.8 4.1 39.2C4.1 17.6 25.7 13.6 37.9 24.4Z',
    },
    cut('M31.1 33.8C25.7 41.9 25.7 50 31.1 56.8M68.9 33.8C74.3 41.9 74.3 50 68.9 56.8'),
    { circle: [43.3, 45.6, 3.6], paint: 'detail' },
    { circle: [56.8, 45.6, 3.6], paint: 'detail' },
  ],
  horse: [
    {
      d: 'M28.4 89.2C28.4 73 39.2 64.9 44.6 52.7C37.9 55.4 32.5 62.2 24.4 63.5C16.2 64.9 12.2 58.1 14.9 51.4C19 41.9 28.4 31.1 35.2 24.4L36.5 8.2L48.7 16.2C71.6 17.6 85.1 35.2 85.1 59.5C85.1 71.6 82.4 81.1 79.7 89.2Z',
    },
    cut('M60.8 28.4C70.2 36.5 74.3 48.7 74.3 66.2'),
    { circle: [37.9, 34.5, 4], paint: 'detail' },
  ],
  cannon: [
    { d: 'M23 66.2L9.5 87.8H27.1L35.2 71.6Z' },
    { d: 'M14.9 47.3L77 17.6L86.5 36.5L25.7 71.6C13.6 77 4.1 54.1 14.9 47.3Z' },
    { d: 'M74.3 14.9L83.8 9.5L98.6 37.9L89.2 43.3Z' },
    { circle: [44.6, 70.2, 18.9] },
    { circle: [44.6, 70.2, 5.5], paint: 'detail' },
  ],
  chariot: [
    {
      d: 'M20.3 12.2H35.2V24.4H43.3V12.2H56.8V24.4H64.9V12.2H79.7V36.5L70.2 46L73 74.3L81.1 81.1V89.2H19V81.1L27.1 74.3L29.8 46L20.3 36.5Z',
    },
    cut('M33.8 43.3H66.2M32.5 74.3H67.6'),
  ],
  general: [
    { d: 'M21.7 70.2L10.9 28.4L32.5 44.6L50 13.6L67.6 44.6L89.2 28.4L78.4 70.2Z' },
    { rect: [21.7, 78.4, 56.7, 10.8, 3] },
  ],
};

const ENDINGS: Record<Ending, string> = {
  checkmate: 'Checkmate.',
  stalemate: 'No legal moves left.',
  resigned: 'Resigned.',
  checking: 'No move left but endless checks.',
  chasing: 'No move left but an endless chase.',
  repeated: 'The same position came up three times.',
  quiet: '60 moves each without a capture.',
  bare: 'Neither side has an attacking piece left.',
  long: '200 moves each. The game is drawn.',
  agreed: 'Both players agreed to a draw.',
};

const PLACES = miniPlaces(
  9,
  10,
  BOARD.cells.map((i) => [BOARD.col(i), BOARD.row(i)]),
);
// Rows, columns broken by the river, and the crosses in both palaces.
const LINES: [number, number][] = [];
for (let r = 0; r < 10; r++) LINES.push([BOARD.at(r, 0), BOARD.at(r, 8)]);
for (let c = 0; c < 9; c++)
  if (c === 0 || c === 8) LINES.push([c, BOARD.at(9, c)]);
  else LINES.push([c, BOARD.at(4, c)], [BOARD.at(5, c), BOARD.at(9, c)]);
for (const r of [0, 7])
  LINES.push([BOARD.at(r, 3), BOARD.at(r + 2, 5)], [BOARD.at(r, 5), BOARD.at(r + 2, 3)]);

const nameOf = (p: number) => NAMES[kindOf(p)];
const worth = (p: number, i: number) =>
  kindOf(p) === SOLDIER && crossed(i, sideOf(p)) ? 2 : POINTS[kindOf(p)];

export default defineMini<State>({
  accent: 'sand',
  lines: 0,
  art: ART,
  things: {
    soldier: { label: 'soldier', aliases: ['pawn', 'infantry'] },
    guard: { label: 'guard', aliases: ['advisor', 'shield', 'mandarin'] },
    elephant: { label: 'elephant', aliases: ['bishop', 'minister'] },
    horse: { label: 'horse', aliases: ['knight'] },
    cannon: { label: 'cannon', aliases: ['catapult', 'gun'] },
    chariot: { label: 'chariot', aliases: ['rook', 'tower', 'castle', 'car'] },
    general: { label: 'general', aliases: ['king', 'crown', 'marshal'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, side, end } = s;
    const live = !result && !end;
    const check = inCheck(board, side);
    const king = board.indexOf(GENERAL | (side << 3));
    const last = s.last === null ? [] : [fromOf(s.last), toOf(s.last)];
    const piece = (p: number): MiniPiece => ({ seat: seatOf(s, sideOf(p)), art: nameOf(p) });

    const cells = board.map((p, i): MiniPlace => {
      const checked = check && i === king;
      const out: MiniPlace = {
        label: p ? `${BOARD.name(i)}, {${seatOf(s, sideOf(p))}'s} ${nameOf(p)}` : BOARD.name(i),
        bare: true,
      };
      if (last.includes(i)) out.last = true;
      if (checked) out.tint = 'bad';
      if (p) {
        out.piece = piece(p);
        const v = worth(p, i);
        out.piece.a11y = { value: v || undefined, about: checked ? ['in check'] : undefined };
        if (
          end &&
          end.winner !== null &&
          kindOf(p) === GENERAL &&
          seatOf(s, sideOf(p)) === end.winner
        )
          out.won = true;
      }
      return out;
    });
    const table: MiniPart = {
      a11y: 'Board',
      track: {
        places: PLACES,
        cells,
        links: LINES,
        look: 'none',
        flip: me !== s.red,
        upright: true,
      },
    };

    const mover = seatOf(s, side);
    const offered = live && s.offer === 'open';
    const moves: MiniTap[] = [];
    const parts: MiniPart[] = [table];
    if (live && myTurn && offered) {
      table.optional = true;
      parts.push({
        id: 'draw',
        a11y: 'Draw offer',
        choices: {
          cols: 2,
          items: [
            { id: 'yes', label: 'Accept draw', main: true },
            { id: 'no', label: 'Keep playing' },
          ],
        },
      });
      moves.push(
        {
          to: 'draw:yes',
          move: ['answer', true],
          a11y: { label: 'Accept the draw', icon: 'yes', about: ['ends the game in a draw'] },
        },
        {
          to: 'draw:no',
          move: ['answer', false],
          a11y: { label: 'Decline the draw', icon: 'pass' },
        },
      );
    } else if (live && myTurn) {
      const b = board.slice();
      const foe = b.indexOf(GENERAL | ((side ^ 1) << 3));
      for (const m of allowed(s)) {
        const from = fromOf(m);
        const to = toOf(m);
        const p = b[from];
        const q = make(b, m);
        const gives = attacked(b, foe, side);
        const mates = gives && !canMove(b, side ^ 1);
        unmake(b, m, q);
        const about: string[] = [];
        if (mates) about.push('checkmate, wins the game');
        else if (gives) about.push('gives check');
        if (kindOf(p) === SOLDIER && !crossed(from, side) && crossed(to, side))
          about.push('crosses the river');
        moves.push({
          from,
          to,
          move: ['move', { from, to }],
          a11y: {
            label: q
              ? `Capture ${nameOf(q)} on ${BOARD.name(to)} with ${nameOf(p)} from ${BOARD.name(from)}`
              : `Move ${nameOf(p)} from ${BOARD.name(from)} to ${BOARD.name(to)}`,
            icon: q ? 'attack' : undefined,
            value: q ? worth(q, to) : undefined,
            about: about.length ? about : undefined,
          },
        });
      }
      if (!s.offer)
        moves.push({
          to: 'menu',
          label: 'Offer a draw',
          move: ['offer'],
          a11y: { label: 'Offer a draw', icon: 'choose', about: ['your opponent may decline'] },
        });
      moves.push({
        to: 'menu',
        label: 'Resign',
        mark: 'flag',
        move: ['resign'],
        a11y: { label: 'Resign', icon: 'pass', about: ['ends the game and you lose'] },
      });
    }

    let ahead = 0;
    board.forEach((p, i) => {
      if (p) ahead += seatOf(s, sideOf(p)) === me ? worth(p, i) : -worth(p, i);
    });
    const news = last.length
      ? `{${1 - mover}} ${s.trail.length ? 'moved' : 'captured with'} the ${nameOf(board[last[1]])} from ${BOARD.name(last[0])} to ${BOARD.name(last[1])}.`
      : '';
    const ending = !end
      ? ''
      : end.why === 'resigned'
        ? `{${1 - end.winner!}} resigned.`
        : ENDINGS[end.why];
    return {
      prompt: !live
        ? undefined
        : offered
          ? 'Draw offer'
          : check
            ? 'Check!'
            : myTurn && s.offer === 'declined'
              ? 'Declined'
              : '',
      parts,
      moves,
      sides: [0, 1].map((seat) => ({ seat, art: 'general' })),
      a11y: {
        label:
          ending ||
          (offered
            ? `{${mover}} {${mover}:offer|offers} a draw.`
            : `${news}${check ? ` {${mover}'s} general is in check.` : ''}`.trim() ||
              'Trap the other general to win.'),
        about: [
          ahead > 0 && `you are ahead by ${ahead} in material`,
          ahead < 0 && `{${1 - me}} is ahead by ${-ahead} in material`,
          live && myTurn && s.offer === 'declined' && 'your draw offer was declined',
          live &&
            myTurn &&
            !!s.fault &&
            `some moves are blocked because you can't keep ${s.fault} forever`,
        ],
      },
    };
  },
});

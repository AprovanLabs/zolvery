import { defineMini, type MiniTone, miniGrid } from 'zolvery';
import { g, movesOf, owner, reachedTop, SIZE, type State, TOP } from './rules';

const CLIMBERS = ['climber-round', 'climber-square'];
const SHADE: (MiniTone | undefined)[] = [undefined, 'quiet', 'accent', 'accent', 'good'];
const where = (level: number) => (level ? `level ${level}` : 'the ground');

export default defineMini<State>({
  accent: 'stone',
  things: {
    climber: { label: 'piece', aliases: ['climber', 'pawn'] },
    top: { label: 'top step', about: ['stepping here wins'], aliases: ['summit', 'peak'] },
    climb: { aliases: ['go up', 'ascend'], icon: 'up' },
    drop: { aliases: ['go down', 'descend', 'jump down'], icon: 'down' },
  },
  view(s, { me, myTurn, result, room }) {
    const { levels, pieces, last, winner } = s;
    const flip = me === 1;
    const at = (i: number) => {
      const k = flip ? g.size - 1 - i : i;
      return `row ${g.row(k) + 1}, column ${g.col(k) + 1}`;
    };
    const seen = (i: number) => (flip ? g.size - 1 - i : i);
    /** Where a step to `b` comes from, as drawn. */
    const whence = (a: number, b: number) => {
      const dr = g.row(seen(a)) - g.row(seen(b));
      const dc = g.col(seen(a)) - g.col(seen(b));
      const side = dc < 0 ? 'left' : 'right';
      if (!dr) return `the ${side}`;
      const end = dr < 0 ? 'above' : 'below';
      return dc ? `${end} ${side}` : end;
    };
    const list = myTurn ? movesOf(s, me) : [];
    const only = list.length > 0 && list.every((m) => m.from === list[0].from);
    const top = reachedTop(s);
    const highest = [0, 1].map((x) => Math.max(levels[pieces[x * 2]], levels[pieces[x * 2 + 1]]));

    const board = miniGrid(
      SIZE,
      SIZE,
      (i) => {
        const level = levels[i];
        const k = pieces.indexOf(i);
        const tint = SHADE[Math.min(level, TOP)];
        if (k >= 0) {
          const seat = owner(k);
          return {
            tint,
            piece: {
              seat,
              art: CLIMBERS[seat],
              label: level ? String(level) : undefined,
              a11y: {
                thing: 'climber',
                about: [`on ${where(level)}`, last?.to === i && 'just moved'],
                value: level,
              },
            },
            won: winner !== null && (top ? last!.to === i : seat === winner),
          };
        }
        if (!level) return null;
        return {
          tint,
          art: `tower-${Math.min(level, TOP)}`,
          text: String(level),
          a11y: {
            thing: level === TOP ? 'top' : undefined,
            about: [level < TOP && `level ${level}`, last?.from === i && 'just rose'],
          },
        };
      },
      { flip, marks: only },
    );

    const ending =
      winner === null
        ? ''
        : top
          ? `{${winner}} reached level ${TOP}`
          : `{${1 - winner}} {${1 - winner}:have|has} no moves left`;
    const canWin = list.some((m) => levels[m.to] === TOP);
    const news = last
      ? `{${last.seat}} moved to ${where(levels[last.to])} at ${at(last.to)}, leaving level ${levels[last.from]} behind. `
      : '';
    return {
      prompt: result
        ? ''
        : !myTurn
          ? ''
          : canWin
            ? `Climb to level ${TOP} to win`
            : only
              ? 'Choose where to step'
              : s.made < 2 && room !== 'watch'
                ? 'Move a piece. The square it leaves rises'
                : `Pick a piece. Level ${TOP} wins`,
      a11y: {
        label: result
          ? ending || 'The match ended early'
          : `${news}{${me}'s} highest piece is on ${where(highest[me])} and {${1 - me}'s} on ${where(highest[1 - me])}`,
        about: [
          `first onto level ${TOP} wins`,
          'climb at most one level, drop any number',
          'the square a piece leaves rises one level',
        ],
      },
      sides: [0, 1].map((seat) => ({ seat, art: CLIMBERS[seat] })),
      parts: [{ ...board, a11y: 'Board' }],
      moves: list.map(({ from, to }) => {
        const [a, b] = [levels[from], levels[to]];
        const shared = list.some((m) => m.to === to && m.from !== from);
        const verb = b > a ? 'Climb' : b < a ? 'Drop' : 'Step';
        const after: State = {
          ...s,
          pieces: pieces.map((p) => (p === from ? to : p)),
          levels: levels.map((v, i) => (i === from ? v + 1 : v)),
        };
        const traps = b < TOP && !movesOf(after, 1 - me).length;
        return {
          from: only ? undefined : from,
          to,
          move: ['step', { from, to }] as [string, { from: number; to: number }],
          ask: 'Choose where to step',
          a11y: {
            label: shared
              ? `${verb} to ${at(to)} from ${whence(from, to)}`
              : `${verb} to ${at(to)}`,
            thing: b > a ? 'climb' : b < a ? 'drop' : undefined,
            value: b,
            about: [
              `onto ${where(b)}`,
              shared && `from ${at(from)}`,
              (b === TOP || traps) && 'wins the game',
              traps && 'leaves them no moves',
              b < TOP && !traps && `leaves level ${a + 1} behind`,
            ],
          },
        };
      }),
    };
  },
});

import {
  defineMini,
  type MiniCell,
  type MiniPart,
  type MiniPiece,
  type MiniTap,
  miniGrid,
} from 'zolvery';
import {
  ARMY,
  checkLayout,
  depth,
  FLAG,
  fight,
  G,
  HIDDEN,
  HOME,
  LAKE,
  type Last,
  type Layout,
  layoutOf,
  legalMoves,
  piece,
  QUIET_LIMIT,
  rankOf,
  SIZE,
  shuffleLayout,
  sideOf,
  soldiers,
  TRAP,
  type View,
  walks,
  walled,
} from './rules';

const nameOf = (r: number) =>
  r === FLAG ? 'flag' : r === TRAP ? 'trap' : r === HIDDEN ? 'hidden piece' : String(r);

const ABOUT: Record<number, string> = {
  1: 'a 1 that attacks the 6 wins',
  6: 'beats every number, unless a 1 attacks it',
  [TRAP]: 'never moves and stops every attacker',
  [FLAG]: 'never moves, and capturing it wins',
};

const face = (seat: number, r: number): MiniPiece => {
  const shape = seat ? 'square' : 'disc';
  if (r === FLAG) return { seat, mark: 'flag' };
  if (r === TRAP) return { seat, shape: 'cross' };
  return { seat, shape, label: r === HIDDEN ? '?' : String(r) };
};

function tell(m: Last) {
  const [a, d] = m.fight!;
  const o = fight(a, d);
  const att = `{${m.by}'s} ${a}`;
  const def = `{${1 - m.by}'s} ${nameOf(d)}`;
  if (d === FLAG) return `${att} captured ${def}`;
  if (d === TRAP) return `${att} fell into ${def}`;
  return o > 0
    ? `${att} beat ${def}`
    : o < 0
      ? `${att} lost to ${def}`
      : `${att} and ${def} both fell`;
}

/** Another arrangement, the same each time this one is shown. */
function shuffled(l: Layout): Layout {
  let x = l.reduce((h, r) => (h * 31 + r + 1) % 2147483647, 7) || 7;
  const next = () => {
    x = (x * 48271) % 2147483647;
    return x / 2147483647;
  };
  const chance = {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    shuffle<T>(items: readonly T[]) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
  let out = shuffleLayout(chance);
  while (out.join() === l.join()) out = shuffleLayout(chance);
  return out;
}

/** The arrangement in a draft, when it is one the rules allow. */
function kept(draft: unknown): Layout | null {
  try {
    return checkLayout(draft);
  } catch {
    return null;
  }
}

export default defineMini<View>({
  accent: 'sea',
  things: {
    lake: { label: 'lake', about: ['no piece can enter'] },
    go: { icon: 'move' },
    hit: { icon: 'attack' },
    trade: { icon: 'swap' },
    shift: { icon: 'move' },
  },
  view(v, { me, myTurn, result, watching, draft }) {
    const them = 1 - me;
    const placing = !v.ready[0] || !v.ready[1];
    const sides = [face(0, HIDDEN), face(1, HIDDEN)].map(({ label: _, ...p }) => p);
    const last = v.recent[v.recent.length - 1];

    const hidden = (i: number) =>
      v.steps[i]
        ? 'has moved, so it is a number'
        : depth(sideOf(cells[i]), i) === 0
          ? 'never moved, could be the flag or a trap'
          : 'never moved, could be a trap';

    const arranging = placing && !result && myTurn && !watching;
    const layout = arranging ? (kept(draft) ?? layoutOf(v.board, me)) : [];
    const cells = v.board.slice();
    layout.forEach((r, k) => {
      cells[HOME[me][k]] = r ? piece(me, r) : 0;
    });

    const board: MiniPart = {
      a11y: 'Board',
      ...miniGrid(
        SIZE,
        SIZE,
        (i): MiniCell => {
          const p = cells[i];
          const at = G.name(i);
          if (p === LAKE) return { tint: 'accent', a11y: { label: `${at}, lake`, thing: 'lake' } };
          const recent = !!last && (last.from === i || last.to === i);
          if (!p) return { last: recent, a11y: `${at}, empty` };
          const seat = sideOf(p);
          const r = rankOf(p);
          const seen = !v.over && !watching && seat === me && !!v.shown[i];
          return {
            // A diamond has moved, and a cell in the other side's color has been seen.
            piece:
              r === HIDDEN && v.steps[i] ? { seat, shape: 'diamond', label: '?' } : face(seat, r),
            last: recent && !seen,
            won: v.over === 'flag' && last.to === i,
            tint: seen ? them : undefined,
            a11y: {
              label: `${at}, {${seat}'s} ${nameOf(r)}`,
              value: walks(r) ? r : undefined,
              about: [r === HIDDEN ? hidden(i) : ABOUT[r], seen && `revealed to {${them}}`],
            },
          };
        },
        { look: 'framed', flip: me === 1 },
      ),
    };

    if (placing && !result) {
      if (!myTurn || watching)
        return {
          prompt: watching ? 'Both armies are being arranged' : `Waiting for {${them}}`,
          a11y: 'Both armies are arranged in secret',
          parts: [board],
          sides,
          private: true,
        };
      const at = (k: number) => G.name(HOME[me][k]);
      const row = (from: number) =>
        layout
          .slice(from, from + 6)
          .map((r) => (r ? nameOf(r) : 'empty'))
          .join(', ');
      const rows = [`front row: ${row(0)}`, `back row: ${row(6)}`];
      const moves: MiniTap[] = [
        {
          to: 'setup:start',
          move: ['deploy', layout],
          a11y: {
            label: 'Start with this army',
            icon: 'yes',
            aliases: ['start', 'ready', 'deploy', 'done'],
            about: [`flag is on ${at(layout.indexOf(FLAG))}`],
          },
        },
        {
          to: 'setup:shuffle',
          draft: shuffled(layout),
          a11y: {
            label: 'Shuffle the army',
            icon: 'roll',
            aliases: ['shuffle', 'randomize', 'mix them up', 'new army'],
          },
        },
      ];
      layout.forEach((r, a) => {
        if (!r) return;
        layout.forEach((o, b) => {
          if (r === o || (r === FLAG && b < 6) || (o === FLAG && a < 6)) return;
          const next = layout.slice();
          [next[a], next[b]] = [o, r];
          if (walled(next)) return;
          moves.push({
            from: HOME[me][a],
            to: HOME[me][b],
            ask: `Where does the ${nameOf(r)} go?`,
            draft: next,
            a11y: o
              ? {
                  label: `Swap the ${nameOf(r)} on ${at(a)} with the ${nameOf(o)} on ${at(b)}`,
                  thing: 'trade',
                }
              : { label: `Move the ${nameOf(r)} from ${at(a)} to ${at(b)}`, thing: 'shift' },
          });
        });
      });
      return {
        prompt: 'Swap pieces. The flag stays in the back row',
        a11y: {
          label: 'Arrange your army in secret. Shuffle or swap pieces, or start as it is',
          about: [
            ...rows,
            'each row runs left to right',
            'the flag stays in the back row',
            "traps can't wall off the flag",
          ],
        },
        sides,
        private: true,
        draft: { name: 'army', key: 'setup' },
        parts: [
          board,
          {
            id: 'setup',
            choices: {
              items: [
                { id: 'shuffle', label: 'Shuffle' },
                { id: 'start', label: 'Start', main: true },
              ],
            },
          },
        ],
        moves,
      };
    }

    const moves: MiniTap[] =
      myTurn && !result
        ? legalMoves(v.board, me).map(({ from, to }) => {
            const a = rankOf(v.board[from]);
            const d = rankOf(v.board[to]);
            const move: [string, { from: number; to: number }] = ['move', { from, to }];
            const ask =
              a === 1 ? 'A 1 that attacks the 6 wins' : 'Choose a square to move or attack';
            if (!d)
              return {
                from,
                to,
                move,
                ask,
                a11y: { label: `Move your ${a} to ${G.name(to)}`, thing: 'go' },
              };
            const o = d === HIDDEN ? 2 : fight(a, d);
            return {
              from,
              to,
              move,
              ask,
              a11y: {
                label: `Attack {${them}'s} ${nameOf(d)} on ${G.name(to)} with your ${a}`,
                thing: 'hit',
                about: [
                  o === 2
                    ? hidden(to)
                    : d === FLAG
                      ? 'captures the flag and wins'
                      : o > 0
                        ? 'you win the fight'
                        : o < 0
                          ? `you lose your ${a}`
                          : 'both fall',
                  o === 2 && 'reveals both pieces',
                ],
              },
            };
          })
        : [];

    const left = (seat: number) => {
      const lost = v.lost[seat].slice();
      return ARMY.filter((r) => {
        const k = lost.indexOf(r);
        if (k >= 0) lost.splice(k, 1);
        return k < 0;
      });
    };
    const army = (seat: number) => left(seat).map(nameOf).join(', ');
    const before = v.recent.length > 1 && v.recent[0].by === me && myTurn ? v.recent[0] : null;
    const news = [before, last].filter((m): m is Last => !!m?.fight).map(tell);
    const quiet = QUIET_LIMIT - v.quiet;
    let prompt = news[news.length - 1] ?? '';
    if (v.over === 'stuck') prompt = `{${v.turn}} {${v.turn}:have|has} no moves left`;
    else if (v.over === 'quiet') prompt = 'Twenty moves each without a fight';
    else if (!result && myTurn) {
      if (quiet <= 12)
        prompt = `Draw in ${quiet} move${quiet === 1 ? '' : 's'} unless someone attacks`;
      else if (!prompt) prompt = last ? 'Choose a piece' : 'Find the flag in the far row';
    }
    return {
      prompt,
      a11y: {
        label: news.length ? news.join('. ') : 'Find and capture the enemy flag in the far row',
        about: result
          ? []
          : [
              `{${them}'s} army: ${army(them)}`,
              `{${me}'s} army: ${army(me)}`,
              'the higher number wins and equal numbers both fall',
              quiet <= 12 && `draw in ${quiet} move${quiet === 1 ? '' : 's'} without a fight`,
            ],
      },
      scores: soldiers(v.lost),
      unit: 'soldiers left',
      sides,
      private: !result,
      parts: [board],
      moves,
    };
  },
});

import {
  Board,
  Button,
  type Cell,
  defineGame,
  Figure,
  Grid,
  Reference,
  Row,
  Seats,
  Status,
  Token,
  useDraft,
  useKeepFocus,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { arrange, choose } from './bot';
import {
  ARMY,
  advance,
  deploy,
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
  look,
  outcome,
  QUIET_LIMIT,
  rankOf,
  SIZE,
  type Step,
  shuffleLayout,
  sideOf,
  soldiers,
  start,
  TRAP,
  waiting,
  walks,
  walled,
} from './rules';
import './style.css';

export const game = defineGame({
  name: "L'Attaque",
  description: 'Hide your ranks, guard your flag, and find theirs in a short hidden-army duel.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: waiting,
  moves: {
    deploy(s, layout: Layout, { seat }) {
      deploy(s, seat, layout);
    },
    move(s, step: Step, { seat }) {
      advance(s, seat, step);
    },
  },
  view: look,
  end: outcome,
  bot: (v, { strength, random }) =>
    v.ready[0] && v.ready[1]
      ? ['move', choose(v, strength, random)]
      : ['deploy', arrange(strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

const dice = {
  next: () => Math.random(),
  int: (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1)),
  shuffle<T>(items: readonly T[]) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  },
};

const nameOf = (r: number) =>
  r === FLAG ? 'flag' : r === TRAP ? 'trap' : r === HIDDEN ? 'hidden piece' : String(r);

const ABOUT: Record<number, string> = {
  1: 'A 1 that attacks the 6 wins.',
  6: 'The 6 beats every number, unless a 1 attacks it.',
  [TRAP]: 'Traps never move and stop every attacker.',
  [FLAG]: 'The flag never moves. Keep it safe.',
};

function Face({ rank }: { rank: number }) {
  if (rank === FLAG) return <Figure name="flag" color="var(--z-paper)" />;
  if (rank === TRAP) return <Figure name="cross" color="var(--z-ink)" className="la-trap" />;
  return <>{rank === HIDDEN ? '?' : rank}</>;
}

function Piece({
  seat,
  rank,
  seen,
  moved,
  size,
}: {
  seat: number;
  rank: number;
  seen?: boolean;
  moved?: boolean;
  size?: number;
}) {
  return (
    <Token
      seat={seat}
      shape={seat ? 'square' : 'disc'}
      size={size}
      className={moved ? 'la-moved' : undefined}
    >
      <Face rank={rank} />
      {seen && (
        <span className="la-seen">
          <Figure name="eye" />
        </span>
      )}
    </Token>
  );
}

/** One square of a lake. `join` is the side where the lake goes on. */
function Lake({ join }: { join?: 'up' | 'down' }) {
  return (
    <svg className="la-water" data-join={join} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M13 20q5.5-5 11 0t11 0M17 30q3.5-3.5 7 0t7 0" />
    </svg>
  );
}

/** Why two home squares can't trade places, or ''. */
function blocked(l: Layout, a: number, b: number) {
  if (a === b) return 'same';
  if ((l[a] === FLAG && b < 6) || (l[b] === FLAG && a < 6))
    return 'The flag stays in the back row.';
  if (l[a] === l[b]) return 'same';
  return walled(swap(l, a, b)) ? 'Traps must leave a way to your flag.' : '';
}

function swap(l: Layout, a: number, b: number) {
  const next = l.slice();
  [next[a], next[b]] = [l[b], l[a]];
  return next;
}

export default function View({ state: v, me, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const placing = !v.ready[0] || !v.ready[1];
  const arranging = placing && table.active && me !== null;
  const [draft, setDraft] = useDraft<Layout | null>(null, 'setup', 'army');
  const [held, setHeld] = useDraft(-1, 'setup');
  const [why, setWhy] = useDraft('', 'setup');
  const [peek, setPeek] = useDraft(-1);
  useKeepFocus(table.active && seq);

  const mine = me ?? table.bottom;
  const them = 1 - mine;
  const layout = draft ?? layoutOf(v.board, mine);
  const moves = table.active && !placing ? legalMoves(v.board, v.turn) : [];
  const sel = useMove(moves, (m) => send(() => move('move', m)));

  const trade = (a: number, b: number) => {
    const no = blocked(layout, a, b);
    if (no === 'same') return setHeld(-1);
    setWhy(no);
    if (no) return;
    setDraft(swap(layout, a, b));
    setHeld(-1);
  };
  const press = (i: number) => {
    if (arranging) {
      const k = HOME[mine].indexOf(i);
      if (k < 0) return;
      setWhy('');
      if (held >= 0) trade(held, k);
      else if (layout[k]) setHeld(k);
      return;
    }
    if (sel.cell(i).disabled) {
      sel.clear();
      setPeek(peek === i ? -1 : i);
      return;
    }
    setPeek(-1);
    sel.pick(i);
  };

  const whose = (seat: number) => {
    const w = table.whose(seat);
    return w === 'Your' ? 'your' : w;
  };
  const tell = (m: Last) => {
    const [a, d] = m.fight!;
    const o = fight(a, d);
    const att = `${whose(m.by)} ${a}`;
    const def = `${whose(1 - m.by)} ${nameOf(d)}`;
    const line =
      d === FLAG
        ? `${att} captured ${def}.`
        : d === TRAP
          ? `${att} fell into ${def}.`
          : o > 0
            ? `${att} beat ${def}.`
            : o < 0
              ? `${att} lost to ${def}.`
              : `${att} and ${def} both fell.`;
    return line[0].toUpperCase() + line.slice(1);
  };

  const last = v.recent[v.recent.length - 1];
  // Against a quick reply, the player's own fight is still news.
  const before = v.recent.length > 1 && v.recent[0].by === me && table.active ? v.recent[0] : null;
  const news = [before, last]
    .filter((m): m is Last => !!m?.fight)
    .map(tell)
    .join(' ');

  const about = (i: number) => {
    const p = v.board[i];
    if (p === LAKE) return 'No piece can enter a lake.';
    const r = rankOf(p);
    const seat = sideOf(p);
    if (r === HIDDEN) {
      if (v.steps[i]) return 'This piece has moved, so it is a number.';
      return depth(seat, i) === 0
        ? 'Never moved. It could be the flag or a trap.'
        : 'Never moved. It could be a trap.';
    }
    if (seat === me && v.shown[i]) return `${table.name(them)} has seen your ${nameOf(r)}.`;
    if (seat !== me && r === TRAP) return 'This trap stops every attacker.';
    return ABOUT[r] ?? `${whose(seat)} ${r}.`.replace(/^y/, 'Y');
  };

  let hint: string;
  if (v.over === 'flag') hint = tell(last);
  else if (v.over === 'stuck')
    hint = `${news ? `${news} ` : ''}${table.say(v.turn, 'have', 'has')} no moves left.`;
  else if (v.over === 'quiet') hint = 'Twenty moves each without a fight.';
  else if (result) hint = 'The game is over.';
  else if (arranging)
    hint =
      why ||
      (held < 0
        ? 'Arrange your army in secret, or start as it is.'
        : layout[held] === FLAG
          ? 'Choose another square in the back row.'
          : 'Choose a square to swap with.');
  else if (placing)
    hint = me === null ? 'Both armies are being arranged…' : `Waiting for ${table.name(them)}…`;
  else if (peek >= 0) hint = about(peek);
  else if (!table.active) hint = news || table.waiting;
  else if (sel.from !== null)
    hint = ABOUT[rankOf(v.board[sel.from])] ?? 'Choose a square to move or attack.';
  else if (v.quiet >= QUIET_LIMIT - 12) {
    const left = QUIET_LIMIT - v.quiet;
    hint = `Draw in ${left} move${left === 1 ? '' : 's'} unless someone attacks.`;
  } else if (news) hint = news;
  else if (!last) hint = `${table.turnOf(v.turn)} Find the flag in the far row.`;
  else hint = `${table.turnOf(v.turn)} Choose a piece.`;

  const cell = (i: number): Cell => {
    if (v.board[i] === LAKE) {
      const down = table.bottom === 1 ? -SIZE : SIZE;
      const join =
        v.board[i + down] === LAKE ? 'down' : v.board[i - down] === LAKE ? 'up' : undefined;
      return {
        label: `${G.name(i)}, lake`,
        className: 'la-lake',
        piece: false,
        disabled: !!result || placing,
        selected: peek === i || undefined,
        content: <Lake join={join} />,
      };
    }
    if (arranging) {
      const k = HOME[mine].indexOf(i);
      if (k < 0) return { disabled: true, label: `${G.name(i)}, empty` };
      const r = layout[k];
      const target = held >= 0 && !blocked(layout, held, k);
      return {
        label: `${G.name(i)}, ${r ? `Your ${nameOf(r)}` : 'empty'}${target ? ', swap here' : ''}`,
        selected: held === k || undefined,
        disabled: held < 0 && !r,
        mark: target && !r ? 'dot' : undefined,
        empty: !r,
        content: r ? <Piece seat={mine} rank={r} /> : null,
      };
    }
    const p = v.board[i];
    const c = sel.cell(i);
    const target = c.mark !== undefined;
    const recent = !!last && (last.from === i || last.to === i);
    // A fallen attacker lingers where it set out.
    const fell =
      !p && last?.fight && last.from === i && fight(last.fight[0], last.fight[1]) <= 0
        ? last.fight[0]
        : 0;
    if (fell)
      return {
        ...c,
        last: true,
        piece: false,
        label: `${G.name(i)}, empty${target ? ', move here' : ''}`,
        content: target ? null : (
          <span className="la-fell">
            <Piece seat={last.by} rank={fell} />
          </span>
        ),
      };
    if (!p)
      return {
        ...c,
        last: recent,
        label: `${G.name(i)}, empty${target ? ', move here' : ''}`,
      };
    const seat = sideOf(p);
    const r = rankOf(p);
    const seen = !v.over && seat === me && !!v.shown[i];
    const words = [G.name(i), `${table.whose(seat)} ${nameOf(r)}`];
    if (seen) words.push('revealed');
    if (r === HIDDEN && v.steps[i]) words.push('has moved');
    if (target) words.push('attack');
    return {
      ...c,
      disabled: c.disabled && (!!result || placing),
      selected: c.selected || peek === i || undefined,
      mark: target ? 'ring' : undefined,
      last: recent,
      won: v.over === 'flag' && last.to === i,
      label: words.join(', '),
      content: <Piece seat={seat} rank={r} seen={seen} moved={r === HIDDEN && v.steps[i] > 0} />,
    };
  };

  const counts = soldiers(v.lost);
  const lost = v.lost[them].slice();
  const roster = ARMY.map((r) => {
    const k = lost.indexOf(r);
    if (k >= 0) lost.splice(k, 1);
    return { r, gone: k >= 0 };
  });
  const slid = last && (!last.fight || fight(last.fight[0], last.fight[1]) > 0);

  return (
    <Board accent="stone" width={520} className="lattaque">
      <Seats
        scores={counts}
        notes={counts.map((n, s) =>
          placing
            ? v.ready[s]
              ? 'ready'
              : 'arranging'
            : n === 1
              ? 'soldier left'
              : 'soldiers left',
        )}
      />
      <Grid
        columns={SIZE}
        look="framed"
        gap={4}
        maxCell={72}
        label="Board"
        flip={table.bottom === 1}
        cell={cell}
        paths={slid ? [[last.from, last.to]] : []}
        onCell={press}
        onDrag={
          arranging
            ? (a, b, done) => {
                const x = HOME[mine].indexOf(a);
                const y = HOME[mine].indexOf(b);
                if (x < 0 || !layout[x]) return;
                if (!done) return setHeld(x);
                if (y < 0 || x === y) return setHeld(-1);
                trade(x, y);
              }
            : undefined
        }
        onKey={(k) => {
          if (k !== 'Escape' || (held < 0 && sel.from === null && peek < 0)) return false;
          setHeld(-1);
          setWhy('');
          setPeek(-1);
          sel.clear();
          return true;
        }}
      />
      <Status className="la-hint" turn={table.active && !placing && v.turn} done={!!result}>
        {hint}
      </Status>
      <div className="la-foot">
        {arranging ? (
          <Row>
            <Button
              onClick={() => {
                setDraft(shuffleLayout(dice));
                setHeld(-1);
                setWhy('');
              }}
            >
              Shuffle
            </Button>
            <Button primary onClick={() => send(() => move('deploy', layout))}>
              Start
            </Button>
          </Row>
        ) : (
          !placing && (
            <div className="la-army">
              <span aria-hidden="true">
                {me === null ? `${table.whose(them)} army` : 'Their army'}
              </span>
              <ul className="la-roster" aria-label={`${table.whose(them)} army`}>
                {roster.map(({ r, gone }, k) => (
                  <li
                    key={k}
                    data-gone={gone || undefined}
                    aria-label={`${walks(r) ? r : nameOf(r)}${gone ? ', lost' : ''}`}
                  >
                    <Piece seat={them} rank={r} size={28} />
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
      </div>
      <Reference title="Who beats whom">
        <ul className="la-key">
          <li>The higher number wins. Equal numbers both fall.</li>
          <li>A 1 that attacks the 6 wins.</li>
          <li>Traps (×) never move and stop every attacker.</li>
          <li>The flag hides in the back row. Capture it to win.</li>
          <li>No piece can enter a lake.</li>
          <li>A pale ? has moved, so it can't be a flag or a trap.</li>
          <li>An eye marks a piece of yours that has been seen.</li>
        </ul>
      </Reference>
    </Board>
  );
}

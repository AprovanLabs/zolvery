import { useRef } from 'react';
import {
  Board,
  defineGame,
  Grid,
  Seats,
  Status,
  Text,
  useBeat,
  useConfirm,
  useDraft,
  useDragDrop,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { count, NAMES, Pebble, tint } from './art';
import { choose } from './bot';
import {
  COMBO,
  type Drop,
  drop,
  type Last,
  OTHER,
  outcome,
  over,
  pileOf,
  type Rack,
  rowHope,
  rowScore,
  SAME,
  SIZE,
  start,
  TURNS,
  take,
  total,
  turnOf,
  turnsLeft,
  VARIED,
  worthOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Pebble Pantry',
  description: 'Scoop pebbles from shared bowls and drop them into your rack to fill rows.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => (over(s) ? [] : turnOf(s)),
  moves: {
    take(s, arg: { from: number; shape: number; col: number }, { seat, random }) {
      take(s, seat, arg, random);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['take', choose(s, seat, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const COLS = [0, 1, 2, 3];
const DOWN = [3, 2, 1, 0];
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const earned = (l: Last) => worthOf(l.rows) - l.spilled;
const rowAt = (r: Rack, y: number) => r.flatMap((c) => (y < c.length ? [c[y]] : []));
const describe = (r: Rack) =>
  r.every((c) => !c.length)
    ? 'empty'
    : r
        .map(
          (c, x) => `column ${x + 1} ${c.length ? c.map((k) => NAMES[k].one).join(', ') : 'empty'}`,
        )
        .join('; ');

/** Paths that let the pebbles above cleared rows fall. */
function falls(l: Last): number[][] {
  const out: number[][] = [];
  const by = l.rows.length;
  l.filled.forEach((c, x) => {
    for (let y = by; y < c.length; y++) out.push([x * SIZE + y, x * SIZE + y - by]);
  });
  return out;
}

const KEY = [
  { row: [0, 0, 0, 0], worth: SAME, label: '1 shape' },
  { row: [0, 1, 2, 0], worth: VARIED, label: '3 shapes' },
  { row: [0, 0, 1, 1], worth: OTHER, label: '2 shapes' },
];

function Key() {
  return (
    <ul className="pp-key" aria-label="Points for a full row">
      {KEY.map((k) => (
        <li key={k.worth} aria-label={`${k.label}: ${k.worth}`}>
          <Text look="label" align="start" className="pp-key-name">
            {k.label}
          </Text>
          <span className="pp-key-row">
            {k.row.map((shape, i) => (
              <Pebble key={i} shape={shape} />
            ))}
          </span>
          <b>{k.worth}</b>
        </li>
      ))}
      <li className="pp-key-combo" aria-label={`Two or more rows at once: ${COMBO} extra`}>
        <Text look="label" align="start" className="pp-key-name">
          2+ rows
        </Text>
        <b>{signed(COMBO)}</b>
      </li>
    </ul>
  );
}

export default function View({ state: s, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const root = useRef<HTMLDivElement>(null);
  const n = s.racks.length;
  const pile = pileOf(s);
  const last = s.last;

  const tell = (l: Last) => {
    const who = (plain: string, third: string) => table.say(l.seat, plain, third);
    const got = earned(l);
    if (l.rows.length)
      return `${who('clear', 'clears')} ${l.rows.length === 1 ? 'a row' : `${l.rows.length} rows`} for ${signed(got)}.`;
    if (l.spilled) return `${who('spill', 'spills')} ${l.spilled} for ${signed(got)}.`;
    return `${who('take', 'takes')} ${count(l.shape, l.count)}.`;
  };

  const beat = useBeat(s, (was, now) => {
    const l = now.last;
    if (!l || now.moves !== was.moves + 1) return null;
    if (!l.rows.length && !l.spilled) return null;
    return {
      by: l.seat,
      text: tell(l),
      detail:
        [l.rows.length > 1 && `Includes ${signed(COMBO)} bonus.`, l.refilled && 'Bowls refilled.']
          .filter(Boolean)
          .join(' ') || undefined,
      tone: earned(l) > 0 ? 'good' : 'bad',
    };
  });
  // Full rows stay in view for a moment before they clear.
  const showing = beat.busy && last?.rows.length ? last : null;

  const live = table.active && !beat.busy && !over(s);
  const now = turnOf(s);
  const home = table.shared
    ? beat.busy && last
      ? last.seat
      : over(s)
        ? (last?.seat ?? 0)
        : now
    : table.bottom;

  const [pick, setPick] = useDraft<number | null>(null);
  const [hover, setHover] = useDraft<number | null>(null);
  const play = (id: number, col: number) =>
    send(() => move('take', { from: Math.floor(id / 3), shape: id % 3, col }));
  const { held, press, clear } = useConfirm<number>((col) => {
    if (pick !== null) play(pick, col);
  });
  const rack = s.racks[home];
  const open = (col: number) => rack[col].length < SIZE;
  const drag = useDragDrop(root, live ? (id, col) => play(Number(id), Number(col)) : undefined, {
    accepts: (_, col) => open(Number(col)),
  });
  useKeepFocus(live && seq);

  const chosen = live ? (drag.held !== null ? Number(drag.held) : pick) : null;
  const from = chosen === null ? -1 : Math.floor(chosen / 3);
  const shape = chosen === null ? -1 : chosen % 3;
  const many = chosen === null ? 0 : s.bowls[from][shape];
  const aim =
    chosen === null
      ? null
      : drag.held !== null
        ? drag.over === null
          ? null
          : Number(drag.over)
        : (held ?? hover);
  const tries = COLS.map((x): Drop | null =>
    chosen !== null && open(x) ? drop(rack, x, shape, many) : null,
  );
  const tried = aim === null ? null : tries[aim];

  const select = (id: number, keyed: boolean) => {
    clear();
    setHover(null);
    setPick(pick === id ? null : id);
    if (keyed && pick !== id) {
      const x = COLS.find(open);
      requestAnimationFrame(() =>
        root.current?.querySelector<HTMLElement>(`[data-col="${x}"]`)?.focus(),
      );
    }
  };
  useKeys(
    live && pick !== null
      ? (k) => {
          if (k === 'Escape') {
            setPick(null);
            clear();
            root.current?.querySelector<HTMLElement>(`[data-grab="${pick}"]`)?.focus();
            return true;
          }
          const x = Number(k) - 1;
          if (/^[1-4]$/.test(k) && open(x)) {
            play(pick, x);
            return true;
          }
        }
      : undefined,
  );

  const rackOf = (seat: number) =>
    showing && showing.seat === seat ? showing.filled : s.racks[seat];
  const lit = (seat: number) => (showing && showing.seat === seat ? showing.rows.length : 0);
  const fresh = (seat: number, x: number, y: number) => {
    if (!last || last.seat !== seat || last.col !== x || result) return false;
    const top = last.filled[x].length;
    const base = top - (last.count - last.spilled);
    const at = showing ? y : y + last.rows.length;
    return at >= base && at < top;
  };
  const pathsFor = (seat: number) =>
    last && last.seat === seat && last.rows.length && !showing ? falls(last) : undefined;

  const group = (b: number, k: number) => {
    const c = s.bowls[b][k];
    if (!c) return null;
    const id = b * 3 + k;
    const on = chosen === id;
    return (
      <button
        key={k}
        type="button"
        className="pp-group"
        data-grab={live ? id : undefined}
        data-n={c}
        aria-pressed={on}
        aria-label={`${count(k, c)} from ${b === pile ? 'the pile' : `bowl ${b + 1}`}`}
        disabled={!live}
        onClick={(e) => select(id, e.detail === 0)}
      >
        <span className="pp-heap">
          {Array.from({ length: c }, (_, i) => (
            <Pebble key={i} shape={k} />
          ))}
        </span>
      </button>
    );
  };

  const shown = tried ? tried.filled : rackOf(home);
  const full = tried ? tried.rows.length : lit(home);
  const base = tried && aim !== null ? rack[aim].length : SIZE;

  let hint: string;
  const news = last ? `${tell(last)}${last.refilled ? ' Bowls refilled.' : ''}` : '';
  if (result && !beat.busy)
    hint = result.forfeit !== undefined ? 'The match ended early.' : 'The pantry is closed.';
  else if (!live) hint = news || table.waiting;
  else if (tried) {
    const parts: string[] = [];
    if (tried.rows.length)
      parts.push(
        `${tried.rows.length === 1 ? 'Clears a row' : `Clears ${tried.rows.length} rows`}`,
      );
    if (tried.spilled) parts.push(`${parts.length ? 'spills' : 'Spills'} ${tried.spilled}`);
    const bonus = tried.rows.length > 1 ? ` incl. ${signed(COMBO)} bonus` : '';
    const what = parts.length
      ? `${parts.join(' and ')}: ${signed(tried.gain)}${bonus}.`
      : 'Drops here.';
    hint = held !== null ? `${what} Tap again.` : what;
  } else if (chosen !== null) hint = `Drop ${count(shape, many)} in a column.`;
  else {
    const ask = turnsLeft(s, now) === 1 ? 'Last turn. Pick pebbles.' : 'Pick pebbles to take.';
    if (!last) hint = `${table.turnOf(now)} ${ask}`;
    else if (table.shared)
      hint = `${table.turnOf(now)} ${last.refilled ? 'Bowls refilled. ' : ''}${ask}`;
    else hint = `${news} ${ask}`;
  }

  const mine = last && last.seat === home && !result ? earned(last) : 0;
  const turnNo = Math.min(TURNS, Math.floor(s.moves / n) + 1);

  return (
    <Board accent="sea" width={520} className={`pebble-pantry pp-${n}`}>
      <Seats scores={s.scores} beat={beat} compact />
      <div className="pp-rivals">
        {s.racks.map((_, seat) => {
          if (seat === home)
            return (
              <div key={seat} className="pp-clock" style={tint(seat)}>
                <Text look="label">{over(s) ? 'Done' : 'Turn'}</Text>
                <b>
                  {turnNo}
                  <small>/{TURNS}</small>
                </b>
              </div>
            );
          const r = rackOf(seat);
          const gain = last && last.seat === seat ? earned(last) : 0;
          return (
            <div
              key={seat}
              className="pp-rival"
              style={tint(seat)}
              data-now={(!result && now === seat) || undefined}
              role="img"
              aria-label={`${table.whose(seat)} rack: ${describe(s.racks[seat])}`}
            >
              <Grid columns={SIZE} gap={1} className="pp-mini" motion="drop" paths={pathsFor(seat)}>
                {DOWN.flatMap((y) =>
                  COLS.map((x) => (
                    <span
                      key={x * SIZE + y}
                      className="pp-slot"
                      data-place={x * SIZE + y}
                      data-full={y < lit(seat) || undefined}
                      data-fresh={fresh(seat, x, y) || undefined}
                    >
                      {y < r[x].length && <Pebble shape={r[x][y]} piece />}
                    </span>
                  )),
                )}
              </Grid>
              {gain !== 0 && !result && (
                <b key={s.moves} className="pp-gain z-bump" data-bad={gain < 0 || undefined}>
                  {signed(gain)}
                </b>
              )}
            </div>
          );
        })}
      </div>

      <div className="pp-play" ref={root}>
        <div className="pp-bowls">
          {s.bowls.slice(0, pile).map((b, i) => (
            <section
              key={i}
              className="pp-bowl"
              aria-label={`Bowl ${i + 1}${total(b) ? '' : ', empty'}`}
              data-empty={!total(b) || undefined}
              data-used={(last?.from === i && !last.refilled && !result) || undefined}
              style={last ? tint(last.seat) : undefined}
            >
              <div className="pp-in">{b.map((_, k) => group(i, k))}</div>
            </section>
          ))}
        </div>
        <section className="pp-pile" aria-label="Shared pile">
          <Text look="label" className="pp-pile-name">
            Pile
          </Text>
          {[0, 1, 2].map((k) => (
            <div key={k} className="pp-bin">
              {group(pile, k)}
            </div>
          ))}
        </section>

        <div className="pp-home" style={tint(home)}>
          <Key />
          <fieldset
            className="pp-rack"
            aria-label={`${table.whose(home)} rack`}
            data-ready={chosen !== null || undefined}
          >
            <Grid
              key={home}
              columns={SIZE}
              gap={0}
              className="pp-cols"
              motion="drop"
              paths={pathsFor(home)}
            >
              {COLS.map((x) => {
                const t = tries[x];
                const can = live && !!t;
                const c = rack[x];
                let label = `Column ${x + 1}, ${c.length ? c.map((k) => NAMES[k].one).join(', ') : 'empty'}`;
                if (c.length >= SIZE) label += ', full';
                if (t && (t.rows.length || t.spilled)) label += `, ${signed(t.gain)}`;
                if (held === x && can) label += ', tap again to drop';
                return (
                  <button
                    key={x}
                    type="button"
                    className="pp-col"
                    data-col={x}
                    data-drop={live && open(x) ? x : undefined}
                    data-aim={(aim === x && can) || undefined}
                    aria-label={label}
                    aria-disabled={!can}
                    tabIndex={can ? 0 : -1}
                    onClick={() => can && press(x)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(x)}
                    onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
                    onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHover(x)}
                    onBlur={() => setHover(null)}
                  >
                    <span className="pp-tip" aria-hidden="true">
                      {t &&
                        (t.rows.length || t.spilled ? (
                          <b data-bad={t.gain < 0 || undefined}>{signed(t.gain)}</b>
                        ) : (
                          <i />
                        ))}
                    </span>
                    {DOWN.map((y) => {
                      const ghost = !!tried && x === aim && y >= base;
                      return (
                        <span
                          key={y}
                          className="pp-slot"
                          data-place={x * SIZE + y}
                          data-full={y < full || undefined}
                          data-ghosted={ghost || undefined}
                          data-fresh={(!tried && fresh(home, x, y)) || undefined}
                        >
                          {y < shown[x].length && <Pebble shape={shown[x][y]} piece={!ghost} />}
                        </span>
                      );
                    })}
                  </button>
                );
              })}
            </Grid>
            <div className="pp-worths" aria-hidden="true">
              <span className="pp-tip" />
              {DOWN.map((y) => {
                const row = rowAt(shown, y);
                return (
                  <span key={y} data-full={y < full || undefined}>
                    {row.length ? (y < full ? rowScore(row) : rowHope(row)) : ''}
                  </span>
                );
              })}
            </div>
            {mine !== 0 && chosen === null && (
              <b key={s.moves} className="pp-gain z-bump" data-bad={mine < 0 || undefined}>
                {signed(mine)}
              </b>
            )}
          </fieldset>
        </div>
      </div>
      <Status error={!!error} done={!!result && !beat.busy} turn={live && now} beat={beat}>
        {error || hint}
      </Status>
    </Board>
  );
}

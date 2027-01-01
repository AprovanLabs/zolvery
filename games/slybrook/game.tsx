import { type CSSProperties, useMemo, useRef } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  type Places,
  Seats,
  Status,
  Token,
  useBeat,
  useConfirm,
  useDraft,
  useKeepFocus,
  useRoom,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  FIELDS,
  fieldsLeft,
  flip,
  harvest,
  lockedGate,
  netOf,
  outcome,
  over,
  plant,
  roundOf,
  seatsOf,
  start,
  TURNS,
  water,
} from './rules';
import type { Valley } from './valley';
import './style.css';

export const game = defineGame({
  name: 'Slybrook',
  description: 'Flip the gates in a valley to pull the only river past your fields.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => s.turn,
  moves: {
    flip(s, gate: number) {
      flip(s, gate);
    },
    plant(s, plot: number) {
      plant(s, plot);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => choose(s, strength, random),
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

const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Everything about a valley that stays put for the whole match. */
function draw(v: Valley) {
  const net = netOf(v);
  const { at, channels } = v.river;
  const places: Places = {
    width: v.width,
    height: v.height,
    at: [...net.forks.map((f) => at[f]), ...v.plots.map(([, x, y]) => [x, y] as const)],
  };
  type P = readonly [number, number];
  const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const xy = (p: P) => `${r2(p[0])} ${r2(p[1])}`;
  const top: P = [at[0][0], 0];
  const foot = (m: number): P => [at[m][0], v.height];
  // Plain bends are rounded off. Forks and joins stay sharp.
  const bend = (i: number) => net.above(i).length <= 1 && net.below(i).length <= 1;
  const before = (i: number): P => (net.above(i).length ? at[channels[net.above(i)[0]][0]] : top);
  const after = (i: number): P =>
    net.below(i).length ? at[channels[net.below(i)[0]][1]] : foot(i);
  const mid = (a: P, c: P, b: P): P => mix(mix(a, c, 0.5), mix(c, b, 0.5), 0.5);
  const CUT = 0.3;
  const cut = (i: number, q: P) => mix(at[i], q, q[1] === 0 || q[1] === v.height ? 0.6 : CUT);
  const into = (i: number) => cut(i, before(i));
  const out = (i: number) => cut(i, after(i));
  const leave = (i: number) =>
    bend(i)
      ? `M${xy(mid(into(i), at[i], out(i)))}Q${xy(mix(at[i], out(i), 0.5))} ${xy(out(i))}`
      : `M${xy(at[i])}`;
  const reach = (i: number) =>
    bend(i)
      ? `L${xy(into(i))}Q${xy(mix(at[i], into(i), 0.5))} ${xy(mid(into(i), at[i], out(i)))}`
      : `L${xy(at[i])}`;
  const lines = channels.map(([a, b]) => leave(a) + reach(b));
  const spring = `M${xy(top)}${reach(0)}`;
  const mouths = net.mouths.map((m) => `${leave(m)}L${xy(foot(m))}`);
  // A short ditch ties each plot to its channel.
  const ditches = v.plots.map(([e, x, y]) => {
    const [a, b] = [at[channels[e][0]], at[channels[e][1]]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
    return `M${xy(mix(a, b, Math.max(CUT, Math.min(1 - CUT, t))))}L${x} ${y}`;
  });
  // Degrees clockwise from straight down, for each way out of each gate.
  const angles = net.forks.map((f) =>
    net.below(f).map((e) => {
      const [x, y] = at[channels[e][1]];
      return Math.round((Math.atan2(at[f][0] - x, y - at[f][1]) * 180) / Math.PI);
    }),
  );
  return { net, places, lines, spring, mouths, ditches, angles };
}

function Gate({ angle, locked }: { angle: number; locked: boolean }) {
  return (
    <span className="sb-gate" data-locked={locked || undefined}>
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <path d="M0 -6.5V6M-5 1.2 0 6.4 5 1.2" style={{ transform: `rotate(${angle}deg)` }} />
      </svg>
    </span>
  );
}

export default function View({ state: s, me, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const room = useRoom();
  const key = JSON.stringify(s.valley);
  const map = useMemo(() => draw(s.valley), [key]);
  const { net, places } = map;
  const gates = net.forks.length;
  const ratio = places.width / places.height;
  const n = seatsOf(s);
  const ended = over(s);
  const seat = me ?? -1;

  const beat = useBeat(
    s,
    (was, now) => {
      const l = now.last;
      if (!l || now.played <= was.played) return null;
      const did = l.gate >= 0 ? 'flipped a gate' : 'planted a field';
      return {
        by: l.seat,
        text: `${table.say(l.seat, did, did)}.`,
        detail: l.gain ? `+${points(l.gain)}.` : 'No points.',
        mark: l.gain ? `+${l.gain}` : undefined,
        sound: false,
        hold: l.seat !== seat || table.shared,
      };
    },
    s.played,
  );

  const active = table.active && seat >= 0 && !ended && !beat.busy;
  const confirm = useConfirm<number>((i) => {
    setAim(-1);
    send(() => (i < gates ? move('flip', net.forks[i]) : move('plant', i - gates)));
  });
  const [aim, setAim] = useDraft(-1);
  useKeepFocus(active && s.played + 1);

  const held = active ? confirm.held : null;
  const shown = active ? (held ?? aim) : -1;
  const lock = lockedGate(s);
  const left = seat >= 0 ? fieldsLeft(s, seat) : 0;
  const round = roundOf(s);
  const spent = ended || !!result || (seat >= 0 && left <= 0);

  const now = water(s);
  // Remembers the river before the latest flip, so new water runs downstream.
  const opened = useRef(s.played);
  const past = useRef({ played: s.played, wet: now, fresh: new Map<number, number>() });
  if (past.current.played !== s.played) {
    const fresh = new Map<number, number>();
    if (s.played > past.current.played)
      for (const e of net.flow(s.gates)) if (!past.current.wet[e]) fresh.set(e, fresh.size);
    past.current = { played: s.played, wet: now, fresh };
  }
  const fresh = past.current.fresh;

  const ways = s.gates.slice();
  if (shown >= 0 && shown < gates) {
    const f = net.forks[shown];
    ways[f] = ways[f] ? 0 : 1;
  }
  const wet = shown >= 0 && shown < gates ? water(s, ways) : now;
  const gain =
    shown < 0
      ? 0
      : harvest(s, seat, wet) + (shown >= gates && wet[s.valley.plots[shown - gates][0]] ? 1 : 0);

  const wetNow = (i: number) =>
    net.above(i).some((e) => wet[e]) || net.below(i).some((e) => wet[e]);
  const last = ended ? null : s.last;

  const cell = (i: number): Cell => {
    if (i < gates) {
      const f = net.forks[i];
      const locked = f === lock;
      const live = wetNow(f);
      // Facing down the valley, the left bank is on the right of the screen.
      const side = ways[f] ? 'left' : 'right';
      return {
        label: `Gate ${i + 1}, sends water ${side}${live ? '' : ', dry'}${locked ? ', resting this turn' : ''}`,
        className: `sb-cell${live ? ' sb-live' : ''}${i === held ? ' sb-held' : ''}`,
        content: <Gate angle={map.angles[i][ways[f]]} locked={locked} />,
        piece: false,
        disabled: !active || locked,
      };
    }
    const p = i - gates;
    const on = !!wet[s.valley.plots[p][0]];
    const by = s.owner[p] - 1;
    const where = on ? 'on the river' : 'dry';
    const cls = `sb-cell${on ? ' sb-live' : ''}${i === held ? ' sb-held' : ''}`;
    if (by >= 0) {
      const scored =
        shown < 0 &&
        !!last &&
        last.seat === by &&
        !!now[s.valley.plots[p][0]] &&
        opened.current < s.played;
      return {
        label: `${table.whose(by)} field, ${where}${last?.plot === p ? ', just planted' : ''}`,
        className: `${cls}${last?.plot === p ? ' sb-last' : ''}`,
        content: (
          <>
            <Token seat={by} shape="square" marked className="sb-field" />
            {scored && (
              <b key={s.played} className="sb-plus" aria-hidden="true">
                +1
              </b>
            )}
          </>
        ),
        won: !!result && on && result.winners.includes(by) && ended,
        disabled: true,
      };
    }
    const open = active && left > 0;
    if (i === shown)
      return {
        label: `Plot ${p + 1}, ${where}`,
        className: cls,
        content: <Token seat={seat} shape="square" marked className="sb-field sb-ghost" />,
        piece: false,
      };
    return {
      label: `Plot ${p + 1}, ${where}`,
      className: cls,
      content: <i className="sb-plot" data-off={spent || undefined} />,
      piece: false,
      disabled: !open,
    };
  };

  let hint = '';
  if (shown >= 0) {
    const dry = shown < gates && !wetNow(net.forks[shown]);
    hint = dry
      ? 'This gate is dry for now.'
      : `${shown < gates ? 'Flip' : 'Plant'} for ${points(gain)}.`;
  } else if (!active) hint = result ? '' : table.waiting;
  else if (round === TURNS)
    hint = left > 0 ? 'Last turn. Flip or plant.' : 'Last turn. Flip a gate.';
  else if (left <= 0) hint = 'Flip a gate.';
  else if (left === FIELDS) hint = 'Plant a field by the river.';
  else hint = 'Flip a gate or plant a field.';

  const flow = net.flow(ways);
  const mouth = net.mouths.indexOf(net.beside(flow[flow.length - 1])[1]);
  const course = [map.spring, ...flow.map((e) => map.lines[e]), map.mouths[mouth]];
  const delay = (e: number): CSSProperties | undefined => {
    const k = shown < 0 || shown >= gates ? fresh.get(e) : undefined;
    return k === undefined ? undefined : { animationDelay: `${k * 70}ms` };
  };
  const runs = (layer: string) => (
    <g className={layer}>
      <path d={map.spring} />
      {flow.map((e) => {
        const d = delay(e);
        return (
          <path
            key={d ? `${e}-${s.played}` : e}
            d={map.lines[e]}
            pathLength={d ? 1 : undefined}
            className={d ? 'sb-run' : undefined}
            style={d}
          />
        );
      })}
      <path d={map.mouths[mouth]} />
    </g>
  );
  const ditches = (on: boolean) =>
    map.ditches
      .filter((_, p) => !!wet[s.valley.plots[p][0]] === on && (!spent || s.owner[p]))
      .join('');
  const drained = net.edges.filter((e) => now[e] && !wet[e]).map((e) => map.lines[e]);
  const coming = flow.filter((e) => !now[e]).map((e) => map.lines[e]);

  const ground = (
    <g className="sb-ground">
      <path className="sb-bed" d={map.lines.join('') + map.mouths.join('')} />
      <path className="sb-ditch" d={ditches(false)} />
      {drained.length > 0 && <path className="sb-drained" d={drained.join('')} />}
      <path className="sb-ditch sb-ditch-wet" d={ditches(true)} />
      {runs('sb-bank')}
      {runs('sb-water')}
      <path className="sb-ripple" d={course.join('')} />
      {coming.length > 0 && <path className="sb-coming" d={coming.join('')} />}
    </g>
  );

  return (
    <Board accent="sea" width={480} fill={false} className="slybrook">
      <Seats
        compact
        beat={beat}
        scores={s.scores}
        notes={s.scores.map((_, i) => {
          if (ended) return `${harvest(s, i, now)} on river`;
          const k = fieldsLeft(s, i);
          return `${k} field${k === 1 ? '' : 's'}${n > 3 ? '' : ' left'}`;
        })}
      />
      <Grid
        label="Valley"
        places={places}
        ground={ground}
        cell={cell}
        maxCell={80}
        style={
          {
            '--sb-tall': `${Math.round(Math.max(380, room.height - 40) * ratio)}px`,
            '--sb-short': `${Math.round(Math.max(380, room.height - 170) * ratio)}px`,
          } as CSSProperties
        }
        motion="place"
        className="sb-valley"
        onCell={(i) => active && confirm.press(i)}
        onAim={(i) => setAim(i ?? -1)}
      />
      <div className="sb-foot">
        {held !== null ? (
          <div className="sb-row">
            <Button onClick={confirm.clear}>Cancel</Button>
            <Button primary onClick={confirm.confirm}>
              {held < gates ? 'Flip' : 'Plant'} for {points(gain)}
            </Button>
          </div>
        ) : (
          (!result || beat.now) && (
            <div className="sb-row">
              {!result && (
                <span className="sb-turn">
                  Turn {round} of {TURNS}
                </span>
              )}
              <Status className="sb-hint" turn={active && seat} beat={beat}>
                {hint}
              </Status>
            </div>
          )
        )}
      </div>
    </Board>
  );
}

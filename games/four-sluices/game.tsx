import {
  useState } from 'react';
import {
  Board,
  Button,
  Choice,
  Controls,
  Council,
  countVotes,
  defineGame,
  discussionSetting,
  type HistoryCell,
  Meter,
  Reference,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  type Stance,
  Talk,
  Tile,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecord,
  useSend,
  useStanceWords,
  useTable,
  type ViewProps,
  VoteHistory,
  type VoteRound,
  Steady,
  useBeat,
  useStanceBeat,
} from 'zolvery';
import { Current, Emblem, Gate } from './art';
import { choose } from './bot';
import {
  downstream,
  end,
  go,
  JAMS,
  jamOf,
  NAMES,
  passed,
  ROUNDS,
  type Role,
  type Round,
  SLUICES,
  score,
  setup,
  speak,
  suspects,
  tableFor,
  turn,
  view,
  vote,
  type Work,
  walks,
  work,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Four Sluices',
  description:
    'Split up around an island channel to let boats through. One of you is a pirate who secretly jams the sluices.',
  seats: [4, 6],
  serverHosted: true,
  settings: {
    talk: discussionSetting(),
    record: recordSetting(),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    go: (s, to: number, { seat }) => go(s, seat, to),
    work: (s, w: Work, { seat, random }) => work(s, seat, w, random),
    speak: (s, said: { stance?: Stance | null }, { seat }) => speak(s, seat, said),
    vote: (s, target: number, { seat }) => vote(s, seat, target),
  },
  view,
  end,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLE: Record<Role, string> = { keeper: 'Keeper', pirate: 'Pirate' };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const list = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
const told = (r: Round) => {
  const n = passed(r);
  const got = n ? `${plural(n, 'boat')} got through` : 'No boats got through';
  const j = jamOf(r);
  return j < 0 ? `${got}.` : `${got}, and ${NAMES[j]} was jammed.`;
};

interface Draft {
  at: number | null;
  who: number | null;
  stance: Stance | null;
}
const BLANK: Draft = { at: null, who: null, stance: null };

export default function View({
  state: v,
  me,
  result,
  move,
  myTurn,
  turn: now,
}: ViewProps<typeof game>) {
  const table = useTable();
  const cover = useCover();
  const record = useRecord();
  const words = useStanceWords();
  const t = tableFor(v.seats);
  const name = (i: number) => (i === me ? 'you' : table.name(i));
  const stanceBeat = useStanceBeat();
  const beat = useBeat(v, (a, b) => {
    if (a.lot !== b.lot) return null;
    const k = a.rounds.length - 1;
    const x = b.rounds[k];
    if (a.phase === 'go' && b.phase === 'work') {
      const groups = SLUICES.flatMap((s) => {
        const here = x.at.flatMap((at, i) => (at === s ? [table.name(i)] : []));
        return here.length ? [`${NAMES[s]}: ${here.join(', ')}`] : [];
      });
      const boats = SLUICES.filter((s) => x.boats[s]).map((s) => NAMES[s]);
      return {
        at: x.at.map((_, i) => i),
        text: `Everyone is in place. Boats wait at ${list(boats)}.`,
        detail: groups.join(' · '),
        long: true,
      };
    }
    if (a.phase === 'work' && x.out.length) {
      const near = suspects(x);
      const got = score(b.rounds);
      return {
        at: near,
        text: told(x),
        detail: near.length
          ? `${list(near.map(table.name))} could reach ${NAMES[jamOf(x)]}.`
          : `${got.boats} of ${t.goal} boats through.`,
        hit: 'Near jam',
        tone: near.length ? 'bad' : passed(x) ? 'good' : undefined,
        long: true,
      };
    }
    if (a.phase === 'talk' && a.turn !== me && (b.phase !== 'talk' || b.turn !== a.turn))
      return stanceBeat(a.turn, b.said[a.turn]);
    if (a.phase === 'vote' && b.phase === 'over')
      return {
        at: b.named,
        text: b.named === null ? 'The vote was tied.' : `The vote named ${name(b.named)}.`,
        detail: b.winner === 'keeper' ? 'The Pirate is caught.' : 'The Pirate escaped.',
        hit: 'Named',
        tone: b.winner === 'keeper' ? 'good' : 'bad',
        long: true,
      };
    return null;
  });
  const over = !!result && !beat.busy;

  // Each finished round stays on screen until this viewer moves on.
  const done = v.rounds.filter((r) => r.out.length);
  const [seen, setSeen] = useState({ lot: v.lot, n: done.length });
  const [look, setLook] = useDraft<number | null>(null, v.lot);
  const reviewing = !over && seen.lot === v.lot && seen.n < done.length;
  const k = over
    ? (look ?? Math.max(0, done.length - 1))
    : reviewing
      ? done.length - 1
      : v.rounds.length - 1;
  const r = v.rounds[k];
  const ended = r.out.length > 0;

  const key = `${v.lot}:${v.rounds.length}:${v.phase}:${v.turn}`;
  const [d, setD] = useDraft(BLANK, key);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const [error, setError] = useDraft('', key);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));

  const phase = reviewing ? 'review' : v.phase === 'over' && !over ? 'vote' : v.phase;
  const going = phase === 'go' && !over;
  const working = phase === 'work' && !over;
  const trial = (phase === 'talk' || phase === 'vote') && !over;
  const active = myTurn && !result && !beat.busy && !reviewing && me !== null;
  const role = me === null ? null : v.roles[me];
  const pirate = role === 'pirate';
  const open = cover.open || over;
  useKeepFocus((active || reviewing) && `${key}:${reviewing}`);

  const choices =
    active && going
      ? walks(v.rounds, me!)
      : active && working
        ? [r.at[me!], downstream(r.at[me!])]
        : [];
  const chosen = active ? d.at : going || working ? v.mine : null;
  const pick = (s: number) => set({ at: d.at === s ? null : s });
  useKeys((pressed, e) => {
    if (pressed === 'Escape') set({ at: null, who: null });
    const s = NAMES.findIndex((n) => n[0].toLowerCase() === pressed.toLowerCase());
    if (s >= 0 && !e.repeat && choices.includes(s)) {
      pick(s);
      return true;
    }
  });

  const tally = score(done);
  const waiting = `Waiting for ${plural(now.length, 'player')}…`;
  const near = ended ? suspects(r) : [];
  const culprit = (x: Round, i: number) =>
    x.to[i] != null &&
    x.to[i] === jamOf(x) &&
    v.roles[i] === 'pirate' &&
    (open || i !== me) &&
    (over || !result || i === me);
  const nearText = () => {
    const who = near.map((i, j) => (j ? name(i) : table.name(i)));
    return near.length === 1
      ? `Only ${name(near[0])} could reach ${NAMES[jamOf(r)]}.`
      : `${list(who)} could reach ${NAMES[jamOf(r)]}.`;
  };
  const stakes = 'Catch the Pirate and the Keepers win. Otherwise the Pirate wins.';

  let title = `Round ${k + 1} of ${ROUNDS}`;
  let news = '';
  let prompt = '';
  if (over) {
    const hid = v.roles.indexOf('pirate');
    if (!v.winner) {
      title = 'Game over';
      news = 'The game ended early.';
    } else {
      title = me === null ? 'All revealed' : result!.winners.includes(me) ? 'You win' : 'You lose';
      const was = `${table.say(hid, 'were', 'was')} the Pirate.`;
      if (!v.tried) news = `The Keepers got ${plural(tally.boats, 'boat')} through. ${was}`;
      else if (v.winner === 'keeper')
        news = `The vote caught ${name(hid)}, the Pirate. The Keepers win.`;
      else
        news = `${v.named === null ? 'The vote was tied.' : `The vote named ${name(v.named)}, a Keeper.`} ${was} The Pirate wins.`;
    }
  } else if (reviewing) {
    prompt = told(r);
    const after = v.tried
      ? tally.jams >= JAMS
        ? 'That was the fourth jam, so a vote decides.'
        : 'That was the last round, so a vote decides.'
      : tally.jams === JAMS - 1
        ? 'One more jam brings the vote.'
        : '';
    news =
      [near.length ? nearText() : '', after].filter(Boolean).join(' ') ||
      `The Keepers need ${plural(t.goal - tally.boats, 'more boat')}.`;
  } else if (going) {
    news = k
      ? `${t.boats === 2 ? 'Two' : 'Three'} new boats are waiting. Stay put or move one sluice along.`
      : `One of you is secretly the Pirate. ${t.boats === 2 ? 'Two' : 'Three'} boats wait each round.`;
    if (!active) prompt = waiting;
    else if (d.at === null) prompt = 'Choose a sluice to go to.';
    else
      prompt = `From ${NAMES[d.at]} you can help at ${NAMES[d.at]} or ${NAMES[downstream(d.at)]}.`;
  } else if (working) {
    news = 'Two hands open a sluice and let its boat through.';
    if (!active) prompt = waiting;
    else if (d.at === null)
      prompt = `Help here at ${NAMES[choices[0]]} or downstream at ${NAMES[choices[1]]}?`;
    else
      prompt = r.boats[d.at]
        ? `Lend a hand at ${NAMES[d.at]}?`
        : `No boat waits at ${NAMES[d.at]}. Lend a hand anyway?`;
  } else {
    title = phase === 'talk' ? 'Discussion' : 'Final vote';
    news = stakes;
    if (phase === 'talk') {
      if (!active) prompt = `${table.name(v.turn)} is speaking…`;
      else if (d.who !== null) prompt = `What do you make of ${name(d.who)}?`;
      else prompt = d.stance ? 'Ready to say it?' : 'Pick a player to speak about, or stay quiet.';
    } else if (active)
      prompt = d.who === null ? 'Who is the Pirate?' : `Vote that ${name(d.who)} is the Pirate?`;
    else prompt = waiting;
  }

  let secret = '';
  if (me !== null && !over) {
    const ballot = phase === 'vote' ? v.votes[me] : null;
    if (ballot !== null) secret = `You voted for ${name(ballot)}.`;
    else if (going) secret = `You spotted a boat at ${NAMES[r.boats.indexOf(true)]}.`;
    else if (working && v.mine !== null)
      secret = v.mineJam
        ? `You are jamming ${NAMES[v.mine]}.`
        : `You are helping at ${NAMES[v.mine]}.`;
    else if (working && pirate)
      secret = 'You may jam a sluice in reach. Anyone near it looks guilty.';
    else if (reviewing && r.to[me] != null)
      secret = culprit(r, me)
        ? `You jammed ${NAMES[r.to[me]!]}.`
        : `You helped at ${NAMES[r.to[me]!]}.`;
  }
  const goal = pirate
    ? `Keep the Keepers under ${t.goal} boats, then escape the vote.`
    : `Get ${t.goal} boats through, or catch the Pirate in the vote.`;

  const before = going && k > 0 ? v.rounds[k - 1].at : null;
  const from = going ? chosen : null;
  const ring = (
    <section className="fs-ring" aria-label="Sluices">
      <span className="fs-loop" aria-hidden="true" />
      {SLUICES.map((s) => (
        <span key={s} className="fs-flow" data-s={s} data-lit={from === s || undefined}>
          <Current turn={s * 90} />
        </span>
      ))}
      {SLUICES.map((s) => {
        const boat = going && !open ? null : r.boats[s];
        const out = ended ? r.out[s] : undefined;
        const here = (r.at.length ? r.at : (before ?? [])).flatMap((a, i) => (a === s ? [i] : []));
        if (me !== null && here.includes(me))
          here.sort((a, b) => Number(b === me) - Number(a === me));
        const can = choices.includes(s);
        const reach = from !== null && downstream(from) === s;
        const mineHere = me !== null && !going && r.at[me] === s;
        let state = boat
          ? going
            ? 'Spotted'
            : 'Boat waiting'
          : boat === null
            ? 'Unknown'
            : 'No boat';
        if (out === 'jammed') state = 'Jammed';
        else if (out === 'open') state = boat ? 'Boat through' : 'Opened empty';
        else if (out === 'shut') state = boat ? 'Boat stuck' : 'Shut';
        const tag = reach
          ? 'In reach'
          : working && mineHere
            ? 'You are here'
            : working && can
              ? 'Downstream'
              : before && here.includes(me!)
                ? 'You were here'
                : '';
        const label = [
          NAMES[s],
          going && boat ? 'you spotted a boat' : state.toLowerCase(),
          tag.toLowerCase(),
          here.length ? `${before ? 'last round: ' : ''}${here.map(table.name).join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <div
            key={s}
            className="fs-spot"
            data-s={s}
            data-out={out}
            data-boat={boat || undefined}
            data-secret={(going && boat) || undefined}
            data-reach={reach || undefined}
            data-off={(choices.length > 0 && !can) || undefined}
          >
            <Tile
              className="fs-sluice"
              label={label}
              selected={can || chosen === s ? chosen === s : undefined}
              disabled={choices.length > 0 && !can}
              onClick={choices.length ? () => pick(s) : undefined}
            >
              <span className="fs-in">
                <span className="fs-name">{NAMES[s]}</span>
                <Gate key={`${k}:${out ?? ''}`} boat={boat} out={out} />
                <span className="fs-state" key={`${k}:${state}`}>
                  {state}
                </span>
                <span className="fs-crew" data-past={before ? true : undefined}>
                  {here.map((i, j) => {
                    const to = ended && (over || (i === me && open)) ? r.to[i] : null;
                    return (
                      <span
                        key={`${k}:${i}:${before ? 1 : 0}`}
                        className={before ? 'fs-who' : 'fs-who z-rise'}
                        style={{ animationDelay: `${j * 50}ms` }}
                        data-me={i === me || undefined}
                        data-near={near.includes(i) || undefined}
                        data-culprit={(ended && culprit(r, i)) || undefined}
                      >
                        {table.name(i)}
                        {to != null && to !== s && <i> → {NAMES[to][0]}</i>}
                      </span>
                    );
                  })}
                </span>
              </span>
            </Tile>
            {tag && (
              <span className="fs-tag" aria-hidden="true">
                {tag}
              </span>
            )}
          </div>
        );
      })}
    </section>
  );

  const meters = (
    <div className="fs-meters">
      <div>
        <Meter
          bar
          tone="accent"
          label="Boats through"
          value={Math.min(tally.boats, t.goal)}
          max={t.goal}
        />
        <small>Keepers win at {t.goal}</small>
      </div>
      <div>
        <Meter bar label="Jams" value={tally.jams} max={JAMS} />
        <small>Vote after {JAMS}</small>
      </div>
    </div>
  );

  const seat = (i: number): RosterSeat => {
    if (over) {
      const known = v.roles[i];
      const n = countVotes(v.votes, i);
      return {
        color: known === 'pirate' ? 'dark' : 'light',
        role: known ? ROLE[known] : undefined,
        id: known ?? undefined,
        note:
          known === 'pirate' ? (tally.jams ? `Jammed ${tally.jams}×` : 'Never jammed') : undefined,
        mark: n ? plural(n, 'vote') : undefined,
        won: !!v.winner && !!result?.winners.includes(i),
      };
    }
    if (trial) {
      const st = v.said[i];
      return {
        role: st ? words(st) : undefined,
        now: phase === 'talk' && v.turn === i,
        done: phase === 'vote' && v.acted[i] && 'voted',
      };
    }
    return {
      note: reviewing ? (near.includes(i) ? `Near the jam` : `At ${NAMES[r.at[i]]}`) : undefined,
      done: !reviewing && v.acted[i] && 'chose',
    };
  };
  const roster = (
    <Roster
      seat={seat}
      beat={beat}
      picked={d.who}
      onPick={trial && active ? (i) => set({ who: d.who === i ? null : i }) : undefined}
      canPick={(i) => i !== me}
    />
  );

  const cell = (x: Round, i: number): HistoryCell => {
    const a = x.at[i];
    const to = over || (i === me && open) ? x.to[i] : null;
    const bad = culprit(x, i);
    const close = suspects(x).includes(i);
    const did = bad
      ? `, jammed ${NAMES[to!]}`
      : to != null
        ? `, helped at ${NAMES[to]}`
        : close
          ? ', near the jam'
          : '';
    return {
      show: (
        <span className="fs-cell" data-near={close || undefined}>
          {NAMES[a][0]}
          {to != null && to !== a ? `→${NAMES[to][0]}` : ''}
          {bad ? ' ×' : ''}
        </span>
      ),
      label: `at ${NAMES[a]}${did}`,
      tone: bad || (close && !over) ? 'soft' : undefined,
    };
  };
  const history: VoteRound[] = done.map((x, j) => ({
    title: j + 1,
    cells: x.at.map((_, i) => cell(x, i)),
    outcome: {
      tone: jamOf(x) >= 0 ? 'soft' : 'accent',
      text: told(x),
      art: <b>{jamOf(x) >= 0 ? `${passed(x)} ×` : passed(x)}</b>,
    },
    label: `Round ${j + 1}: ${told(x)}`,
  }));
  const log = record && !(result && !over) && (
    <div className="fs-log">
      <VoteHistory
        rounds={history}
        title="Past rounds"
        empty="Each round will show here."
        total="Boats"
      />
      {done.length > 0 && (
        <p className="fs-key">
          M, B, F, D: Mill, Bridge, Ferry, Dock. → helped downstream. × jammed.
        </p>
      )}
    </div>
  );

  const help = !over && (
    <Reference title="How it works">
      <ul className="fs-help">
        <li>
          <b>Keepers</b> win by getting {t.goal} boats through, or by catching the Pirate in the
          final vote. <b>The Pirate</b> wins by holding them back and escaping that vote.
        </li>
        <li>
          Each round {t.boats} boats wait at different sluices. Everyone spots one of them, and
          sightings are shared out evenly.
        </li>
        <li>
          Everyone secretly goes to a sluice. After the first round you stay put or move one sluice
          either way. Then all positions and boats are shown.
        </li>
        <li>
          Everyone secretly helps at their own sluice or the next one downstream. Two or more hands
          open a sluice.
        </li>
        <li>
          The Pirate may jam instead, which shuts that sluice. Only the outcome shows, so anyone
          standing there or just upstream could have done it.
        </li>
        <li>
          After the fourth jam or the sixth round, everyone votes. If the Pirate alone gets the most
          votes, the Keepers win. Otherwise the Pirate wins.
        </li>
      </ul>
    </Reference>
  );

  const header = (
    <RoleHeader
      title={title}
      prompt={prompt}
      error={error || null}
      active={active}
      beat={beat}
      news={news}
      secret={secret || undefined}
      goal={role ? goal : undefined}
      role={role ? ROLE[role] : null}
      art={role ? <Emblem of={role} /> : undefined}
      cover={cover}
    />
  );

  const act = (jam: boolean) => send(() => move('work', jam ? { to: d.at!, jam } : { to: d.at! }));
  const controls = (
    <Controls height={50}>
      {reviewing && !beat.busy && (
        <Button primary onClick={() => setSeen({ lot: v.lot, n: done.length })}>
          {v.tried ? (v.talk ? 'Go to discussion' : 'Go to the vote') : 'Next round'}
        </Button>
      )}
      {active && going && (
        <Button primary disabled={d.at === null} onClick={() => send(() => move('go', d.at!))}>
          {d.at === null
            ? 'Choose a sluice'
            : `${before?.[me!] === d.at ? 'Stay at' : 'Go to'} ${NAMES[d.at]}`}
        </Button>
      )}
      {active && working && (
        <>
          <Button primary disabled={d.at === null} onClick={() => act(false)}>
            {d.at === null ? 'Choose a sluice' : `Help at ${NAMES[d.at]}`}
          </Button>
          {pirate && open && (
            <Button disabled={d.at === null} onClick={() => act(true)}>
              {d.at === null ? 'Jam' : `Jam ${NAMES[d.at]}`}
            </Button>
          )}
        </>
      )}
      {active && phase === 'talk' && (
        <Talk
          about={d.who}
          stance={d.stance}
          onStance={(stance) => set({ stance, who: null })}
          said={d.stance ? `I ${d.stance.kind} ${table.name(d.stance.target)}.` : ''}
          onSay={(some) => send(() => move('speak', some ? { stance: d.stance } : {}))}
          onClear={() => setD(BLANK)}
        />
      )}
      {active && phase === 'vote' && (
        <Button primary disabled={d.who === null} onClick={() => send(() => move('vote', d.who!))}>
          {d.who === null ? 'Pick a player' : `Vote for ${table.name(d.who)}`}
        </Button>
      )}
    </Controls>
  );

  const board = (
    <>
      {meters}
      {over && done.length > 1 && (
        <div className="fs-look">
          <span aria-hidden="true">Round</span>
          <Choice
            label="Round"
            options={done.map((_, j) => ({
              value: j,
              label: (
                <>
                  <span className="z-hidden">Round </span>
                  {j + 1}
                </>
              ),
            }))}
            value={k}
            onChange={setLook}
          />
        </div>
      )}
      {(over || trial) && ended && <p className="fs-told">{told(r)}</p>}
      <Steady className="fs-hold">{ring}</Steady>
    </>
  );

  return (
    <Board accent="sea" width={1000} className="fs">
      {trial || over ? (
        <Council
          head={header}
          side={
            <>
              {board}
              {help}
            </>
          }
        >
          {roster}
          {controls}
          {log}
        </Council>
      ) : (
        <Council
          head={header}
          side={
            <>
              {roster}
              {log}
              {help}
            </>
          }
        >
          {board}
          {controls}
        </Council>
      )}
    </Board>
  );
}

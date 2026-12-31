import { useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Choice,
  Controls,
  Council,
  countVotes,
  defineGame,
  type HistoryCell,
  Meter,
  Reference,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  Steady,
  Tile,
  useBeat,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecord,
  useSend,
  useTable,
  type ViewProps,
  VoteHistory,
  type VoteRound,
} from 'zolvery';
import { Emblem, Scale, Scene } from './art';
import { choose } from './bot';
import {
  against,
  cast,
  crossed,
  favors,
  GOALS,
  kept,
  lean,
  type Report,
  ROLE_NAMES,
  type Round,
  SHAPES,
  score,
  setup,
  show,
  sumOf,
  tableFor,
  tied,
  turn,
  view,
  vote,
} from './rules';
import { phrase, ROUTES } from './valley';
import './style.css';

export const game = defineGame({
  name: 'On Balance',
  description:
    'Weigh each other’s reports to guide a convoy across a flooded valley. Hidden wreckers tell half the truth.',
  seats: [4, 7],
  serverHosted: true,
  settings: { record: recordSetting('Show past crossings during play') },
  setup: ({ seats, random }) => setup(seats, random),
  turn,
  moves: {
    show: (s, k: number, { seat }) => show(s, seat, k),
    vote: (s, route: number, { seat, random }) => vote(s, seat, route, random),
  },
  view,
  end: (s) => {
    if (!s.winner) return null;
    const one = tableFor(s.roles.length).wreckers === 1;
    return cast.win(
      s.roles,
      s.winner,
      s.winner === 'driver' ? 'The Drivers win' : one ? 'The Wrecker wins' : 'The Wreckers win',
    );
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const SIDES = [0, 1];
const nameOf = (r: Round, on: number) => ROUTES[r.routes[on]].name;
const words = (r: Round, s: Report) => phrase(r.routes[s.on], s.value, s.text);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const WORDS = ['no', 'one', 'two', 'three'];
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

/** How many players may be led astray, in words. */
function astrayWords(n: number) {
  const all = tableFor(n).astray;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const usual = [1, 2, 3].find((c) => all.filter((x) => x === c).length > all.length * 0.6);
  if (usual && hi - lo > 1)
    return `Usually ${WORDS[usual]} players get reports that favor the unsafe route, sometimes ${WORDS[lo]} or ${WORDS[hi]}.`;
  return `${cap(WORDS[lo])} or ${WORDS[hi]} players get reports that favor the unsafe route.`;
}

const Weight = ({ value }: { value: number }) => (
  <b className="ob-weight">
    <span className="z-hidden">worth </span>+{value}
  </b>
);

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const n = v.roles.length;
  const t = tableFor(n);
  const table = useTable();
  const cover = useCover();
  const open = cover.open;
  const record = useRecord();
  const verdict = (x: Round) => {
    const to = x.taken!;
    const yes = countVotes(x.votes, to);
    const how = tied(x.votes)
      ? `Tied ${yes}–${yes}, and ${x.leader === me ? 'your' : table.whose(x.leader)} vote decided.`
      : `Chosen ${yes}–${n - yes}.`;
    return crossed(x) ? how : `${how} The ${nameOf(x, x.safe!)} route was safe.`;
  };
  const outcome = (x: Round) =>
    crossed(x)
      ? `The convoy crossed safely on the ${nameOf(x, x.taken!)} route.`
      : `The convoy was wrecked on the ${nameOf(x, x.taken!)} route.`;
  const beat = useBeat(v, (a, b) => {
    if (a.lot !== b.lot) return null;
    const j = a.rounds.length - 1;
    const x = b.rounds[j];
    if (x.taken !== null && a.rounds[j].taken === null)
      return {
        text: outcome(x),
        detail: verdict(x),
        tone: crossed(x) ? 'good' : 'bad',
        long: true,
      };
    if (x.shown.length && !a.rounds[j].shown.length) {
      const sum = sumOf(x.shown);
      const d = lean(sum);
      const top = x.shown
        .map((s, i) => ({ s, i }))
        .filter(({ i }) => i !== me)
        .sort((p, q) => q.s.value - p.s.value)[0];
      return [
        top && {
          by: top.i,
          text: `${table.say(top.i, 'back', 'backs')} ${nameOf(x, top.s.on)} with +${top.s.value}.`,
          detail: `“${words(x, top.s)}”`,
        },
        {
          text:
            d === 0
              ? 'All reports are in, and they are level.'
              : `All reports are in. They favor ${nameOf(x, favors(sum))} by ${Math.abs(d)}.`,
          detail: `${nameOf(x, 0)} ${sum[0]}, ${nameOf(x, 1)} ${sum[1]}.`,
        },
      ];
    }
    return null;
  });
  const over = !!result && !beat.busy;

  // A finished crossing stays on screen until this viewer moves on.
  const now = v.rounds.length - 1;
  const [seen, setSeen] = useState({ lot: v.lot, k: now });
  const [look, setLook] = useDraft<number | null>(null, v.lot);
  const reviewing = !over && seen.lot === v.lot && seen.k < now;
  const done = v.rounds.filter((x) => x.taken !== null);
  const k = over ? (look ?? Math.max(0, done.length - 1)) : reviewing ? now - 1 : now;
  const r = v.rounds[k];
  const ended = r.taken !== null;
  const arguing = !ended && v.phase === 'argue';
  const voting = !ended && v.phase === 'vote';

  const key = `${v.lot}:${v.rounds.length}:${v.phase}`;
  const [pick, setPick] = useDraft<number | null>(null, key);
  const [error, setError] = useDraft('', key);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeys((pressed) => {
    if (pressed === 'Escape') setPick(null);
  });

  const role = me === null ? null : v.roles[me];
  const acting = myTurn && !result && !beat.busy && !reviewing && me !== null;
  const covered = acting && arguing && !open;
  useKeepFocus((acting || reviewing) && `${key}:${reviewing}`);

  const hand = me !== null && open ? r.hands[me] : null;
  const tally = score(v.rounds);
  const said = sumOf(r.shown);
  const ties = n % 2 === 0;
  const mate = role === 'wrecker' ? v.roles.findIndex((x, i) => i !== me && x === 'wrecker') : -1;
  const foe = t.wreckers === 1 ? 'The Wrecker' : 'Wreckers';
  const leads = ties ? ` ${table.whose(r.leader)} vote breaks a tie.` : '';

  let news = '';
  let prompt = '';
  const waiting = plural(v.ready.filter((x) => !x).length, 'player');
  if (over) {
    if (!v.winner) news = 'The game ended early.';
    else
      news =
        v.winner === 'driver'
          ? `${cap(WORDS[GOALS.driver])} safe crossings. The Drivers win.`
          : `${cap(WORDS[GOALS.wrecker])} wrecked crossings. ${t.wreckers === 1 ? 'The Wrecker wins' : 'The Wreckers win'}.`;
  } else if (reviewing) {
    prompt = outcome(r);
    news = verdict(r);
    if (!crossed(r) && tally.bad === GOALS.wrecker - 1)
      news += ` One more wreck and ${t.wreckers === 1 ? 'the Wrecker wins' : 'the Wreckers win'}.`;
  } else if (arguing) {
    news =
      k === 0
        ? `${t.wreckers === 1 ? 'One of you is' : 'Two of you are'} secretly a Wrecker. The route with the higher total is safe.`
        : 'The route with the higher total across all reports is safe.';
    if (me === null) prompt = 'Everyone is choosing a report to show…';
    else if (covered) prompt = 'Show your role to read your reports.';
    else if (!acting) prompt = `Waiting for ${waiting}…`;
    else if (pick !== null && hand) prompt = `Back ${nameOf(r, hand[pick].on)} with this report?`;
    else
      prompt =
        role === 'wrecker'
          ? 'Choose one report to show. The other stays hidden.'
          : 'Choose one report to show the convoy.';
  } else {
    const d = lean(said);
    news =
      (d === 0
        ? 'The reports shown are level.'
        : `The reports shown favor ${nameOf(r, favors(said))} by ${Math.abs(d)}.`) + leads;
    if (me === null) prompt = 'Everyone is voting…';
    else if (acting) prompt = 'Which route should the convoy take?';
    else prompt = `You voted for ${nameOf(r, v.mine ?? 0)}. Waiting for ${waiting}…`;
  }

  let secret = '';
  if (hand && !over) {
    const mine = sumOf(hand);
    const own = nameOf(r, favors(mine));
    const by = Math.abs(lean(mine));
    if (role === 'wrecker' && r.totals)
      secret = ended
        ? `True totals: ${nameOf(r, 0)} ${r.totals[0]}, ${nameOf(r, 1)} ${r.totals[1]}.`
        : `${nameOf(r, 1 - r.safe!)} is unsafe. True totals: ${nameOf(r, 0)} ${r.totals[0]}, ${nameOf(r, 1)} ${r.totals[1]}.`;
    else if (ended)
      secret =
        favors(mine) === r.safe
          ? 'Your reports pointed the right way.'
          : 'Your reports led you astray this time.';
    else if (arguing && v.mine !== null) secret = `You will show “${words(r, hand[v.mine])}”.`;
    else if (voting && against(hand, r.shown[me!]))
      secret = `You argued against your own reports, which favor ${own}.`;
    else secret = `Your reports favor ${own} by ${by}.`;
  }
  const goal =
    role === 'wrecker'
      ? `Wreck ${WORDS[GOALS.wrecker]} crossings.${mate >= 0 ? ` ${table.name(mate)} is with you.` : ''}`
      : `Make ${WORDS[GOALS.driver]} safe crossings.`;

  const title = !over
    ? `Crossing ${k + 1}`
    : !v.winner
      ? 'Game over'
      : !role
        ? v.winner === 'driver'
          ? 'Drivers win'
          : t.wreckers === 1
            ? 'Wrecker wins'
            : 'Wreckers win'
        : role === v.winner
          ? 'You win'
          : 'You lose';

  const seat = (i: number): RosterSeat => {
    if (over) {
      const known = v.roles[i];
      return {
        id: known ?? undefined,
        art: known ? <Emblem of={known} /> : undefined,
        color: known === 'wrecker' ? 'var(--z-bad)' : undefined,
        role: known ? ROLE_NAMES[known] : '',
        tone: known === 'wrecker' ? 'bad' : undefined,
        won: !!result?.winners.includes(i),
      };
    }
    return {
      secret: open && i === mate ? 'Wrecker' : '',
      done: v.ready[i] && 'chose',
      mark: ties && i === r.leader ? 'Lead' : undefined,
    };
  };

  const who = (i: number) => (
    <span className="ob-who">
      <span className="ob-name">{table.name(i)}</span>
      {ties && i === r.leader && <em>Lead</em>}
      {!over && open && i === mate && <em data-hush>Wrecker</em>}
      {over && v.roles[i] === 'wrecker' && <em data-bad>Wrecker</em>}
    </span>
  );

  const column = (on: number) => {
    const name = nameOf(r, on);
    const safe = ended ? r.safe === on : null;
    const taken = ended && r.taken === on;
    const backers = r.shown.flatMap((s, i) => (s.on === on ? [i] : []));
    const voters = r.votes.flatMap((x, i) => (x === on ? [i] : []));
    const held = hand ? hand.flatMap((s, j) => (s.on === on ? [j] : [])) : [];
    const back = hand && r.shown.length ? kept(hand, r.shown[me!]) : null;
    return (
      <section
        key={on}
        className="ob-route"
        aria-label={name}
        data-end={safe === null ? undefined : safe ? 'safe' : 'unsafe'}
        data-taken={taken || undefined}
      >
        <header className={taken && !safe ? 'ob-head z-shake' : 'ob-head'}>
          <Scene route={r.routes[on]} />
          <h3>{name}</h3>
          {ended && (
            <span className="ob-fate z-appear">
              <Badge tone={safe ? 'good' : 'bad'} figure={safe ? 'check' : 'cross'}>
                {safe ? 'Safe' : 'Unsafe'}
              </Badge>
              {taken && <b>Taken</b>}
            </span>
          )}
        </header>

        {arguing && me !== null && !over && (
          <div className="ob-hand">
            {!hand ? (
              <Tile empty className="ob-card" caption="Hidden" />
            ) : held.length ? (
              held.map((j) => {
                const s = hand[j];
                const chosen = (acting ? pick : v.mine) === j;
                return (
                  <Tile
                    key={j}
                    className="ob-card"
                    selected={chosen}
                    label={`${name} +${s.value}: ${words(r, s)}`}
                    onClick={acting ? () => setPick(pick === j ? null : j) : undefined}
                  >
                    <span className="ob-face">
                      <Weight value={s.value} />
                      <span>{words(r, s)}</span>
                    </span>
                  </Tile>
                );
              })
            ) : (
              <Tile empty className="ob-card" caption="No report for this route" />
            )}
          </div>
        )}

        {r.shown.length > 0 && (
          <ul className="ob-said" aria-label={`Reports for ${name}`}>
            {backers.map((i, at) => {
              const s = r.shown[i];
              const h = over && v.winner ? r.hands[i] : null;
              const other = h ? kept(h, s) : null;
              return (
                <li
                  key={i}
                  className="z-rise"
                  style={{ animationDelay: `${(at * 2 + on) * (beat.now ? 140 : 60)}ms` }}
                  data-me={i === me || undefined}
                  data-acted={beat.by === i || undefined}
                >
                  <Weight value={s.value} />
                  <span className="ob-text">
                    {who(i)}
                    <span>{words(r, s)}</span>
                    {other && (
                      <small data-against={against(h!, s) || undefined}>
                        Kept back {nameOf(r, other.on)} +{other.value}
                      </small>
                    )}
                    {ended && r.votes[i] !== on && (
                      <small data-switch>Voted for {nameOf(r, r.votes[i])}</small>
                    )}
                  </span>
                </li>
              );
            })}
            {!backers.length && <li data-none>Nobody argued for it</li>}
          </ul>
        )}

        {!over && back && back.on === on && (
          <p className="ob-kept">
            <Weight value={back.value} />
            <span className="ob-text">
              <span className="ob-who">You kept back</span>
              <span>{words(r, back)}</span>
            </span>
          </p>
        )}

        {voting && !over && me !== null && (
          <Button
            className="ob-vote"
            primary={v.mine === on}
            disabled={!acting && v.mine !== on}
            aria-disabled={!acting || undefined}
            onClick={() => acting && send(() => move('vote', on))}
          >
            {v.mine === on ? 'Your vote' : `Vote ${name}`}
          </Button>
        )}

        {ended && (
          <div className="ob-votes">
            <b>{plural(voters.length, 'vote')}</b>
            <span>{voters.map(table.name).join(', ')}</span>
          </div>
        )}
      </section>
    );
  };

  const cell = (x: Round, i: number): HistoryCell => {
    const s = x.shown[i];
    const h = open || i !== me ? x.hands[i] : null;
    const other = h ? kept(h, s) : null;
    const lied = !!h && against(h, s);
    const switched = x.votes[i] !== s.on;
    const mark = (on: number) => (on === x.safe ? '✓' : '✕');
    const way = (on: number) => `${nameOf(x, on)}, ${on === x.safe ? 'safe' : 'unsafe'}`;
    const label = [`showed +${s.value} for ${way(s.on)}`];
    if (other) label.push(`kept back +${other.value} for ${way(other.on)}`);
    if (lied) label.push('argued against their own reports');
    label.push(`voted for ${way(x.votes[i])}`);
    return {
      label: label.join('; '),
      tone: lied ? 'bad' : undefined,
      show: (
        <span className="ob-cell">
          <span>
            {mark(s.on)} +{s.value}
          </span>
          {other && (
            <small>
              ({mark(other.on)} +{other.value})
            </small>
          )}
          {switched && <small>vote {mark(x.votes[i])}</small>}
        </span>
      ),
    };
  };
  const past: VoteRound[] = done.map((x, j) => ({
    title: j + 1,
    label: `Crossing ${j + 1}: ${nameOf(x, 0)} or ${nameOf(x, 1)}. ${outcome(x)}`,
    cells: x.shown.map((_, i) => cell(x, i)),
    outcome: {
      tone: crossed(x) ? 'good' : 'bad',
      text: `${nameOf(x, x.taken!)}, ${crossed(x) ? 'safe' : 'wrecked'}`,
      art: <b>{crossed(x) ? '✓' : '✕'}</b>,
    },
  }));

  const showing = record && !(result && !over);
  const side = showing && (
    <div className="ob-past">
      <VoteHistory
        rounds={past}
        title="Past crossings"
        empty="What each player showed and how they voted will appear here."
      />
      {past.length > 0 && (
        <p className="ob-key">
          <span>✓ Safe route</span>
          <span>✕ Unsafe route</span>
          <span>( ) Kept back</span>
          <span>
            <i /> Against their own reports
          </span>
        </p>
      )}
    </div>
  );

  const weights = over && v.winner && r.totals ? r.totals : r.shown.length ? said : null;
  const split = SHAPES.filter((s) => s.lose.length);
  const single = SHAPES.filter((s) => !s.lose.length);

  return (
    <Board width={showing ? 1040 : 720} accent="stone" className="on-balance">
      <Council
        side={side}
        head={
          <RoleHeader
            title={title}
            prompt={prompt}
            error={error || null}
            active={acting}
            beat={beat}
            news={news}
            secret={secret}
            goal={goal}
            role={role && ROLE_NAMES[role]}
            art={role ? <Emblem of={role} /> : undefined}
            tone={role === 'wrecker' ? 'bad' : undefined}
            cover={cover}
          />
        }
      >
        {over && <Roster seat={seat} />}
        <div className="ob-score">
          <Meter
            label={`Drivers win: ${GOALS.driver} safe`}
            value={tally.good}
            max={GOALS.driver}
            tone="good"
          />
          <Meter
            label={`${t.wreckers === 1 ? 'Wrecker wins' : 'Wreckers win'}: ${GOALS.wrecker} wrecked`}
            value={tally.bad}
            max={GOALS.wrecker}
            tone="bad"
          />
        </div>
        {over && done.length > 1 && (
          <div className="ob-look">
            <span aria-hidden="true">Crossing</span>
            <Choice
              label="Crossing"
              options={done.map((_, j) => ({
                value: j,
                label: (
                  <>
                    <span className="z-hidden">Crossing </span>
                    {j + 1}
                  </>
                ),
              }))}
              value={k}
              onChange={setLook}
            />
          </div>
        )}
        {over && ended && (
          <p className="ob-verdict">
            <b>{outcome(r)}</b> {verdict(r)}
          </p>
        )}
        {(weights || !over) && (
          <div
            className="ob-balance"
            data-idle={!weights || undefined}
            role="img"
            aria-hidden={!weights || undefined}
            aria-label={
              weights
                ? `${over && v.winner ? 'True totals' : 'Reports shown'}: ${nameOf(r, 0)} ${weights[0]}, ${nameOf(r, 1)} ${weights[1]}`
                : undefined
            }
          >
            <Scale
              tilt={weights ? lean(weights) : 0}
              left={weights?.[0] ?? 0}
              right={weights?.[1] ?? 0}
            />
            {over && v.winner && <small>True totals</small>}
          </div>
        )}
        <Steady className="ob-table">
          <div
            key={k}
            className="ob-routes"
            data-phase={arguing ? 'argue' : voting ? 'vote' : 'done'}
            data-live={!over || undefined}
          >
            {SIDES.map(column)}
          </div>

          {(reviewing || covered || (arguing && !over && me !== null)) && (
            <Controls height={50}>
              {reviewing && !beat.busy && (
                <Button primary onClick={() => setSeen({ lot: v.lot, k: now })}>
                  Next crossing
                </Button>
              )}
              {covered && (
                <Button primary onClick={cover.show}>
                  Show my role
                </Button>
              )}
              {acting && arguing && open && (
                <Button
                  primary
                  disabled={pick === null}
                  onClick={() => send(() => move('show', pick!))}
                >
                  {pick === null || !hand
                    ? 'Choose a report'
                    : `Show report for ${nameOf(r, hand[pick].on)}`}
                </Button>
              )}
            </Controls>
          )}

          {arguing && !over && <Roster seat={seat} />}
        </Steady>

        {!over && (
          <Reference title="How reports are dealt">
            <div className="ob-ref">
              <p>
                {astrayWords(n)} At least one of them is a Driver. {foe} always{' '}
                {t.wreckers === 1 ? 'holds' : 'hold'} a report for the unsafe route.
              </p>
              <p>
                <b>One for each route:</b>{' '}
                {split.map((s) => `+${s.win[0]} and +${s.lose[0]}`).join(', ')}
              </p>
              <p>
                <b>Both for one route:</b>{' '}
                {single.map((s) => `+${s.win[0]} and +${s.win[1]}`).join(', ')}
              </p>
              <p>Nobody holds anything stronger than a +3.</p>
            </div>
          </Reference>
        )}
      </Council>
    </Board>
  );
}

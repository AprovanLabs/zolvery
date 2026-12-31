import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  botsFor,
  type GameDetail,
  hasAccount,
  offered,
  peopleNeeded,
  signInPath,
  type Table,
  type TableAction,
  tablePath,
  UNHURRIED_DAYS,
} from 'zolvery/platform';
import {
  allowsDirect,
  hasTables,
  type Manifest,
  ranks,
  type Strength,
  tableMinimum,
} from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, explain, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { names, plural } from '../app/format';
import { played, remember } from '../app/memory';
import { Slot, watchers } from '../app/registry';
import { navigate, type Params } from '../app/router';
import {
  Avatar,
  BarButton,
  Button,
  ButtonLink,
  ChoiceRow,
  Detail,
  Dialog,
  Load,
  More,
  Notice,
  Page,
  Problem,
  Section,
  Spinner,
  Strip,
  SwitchRow,
  TextButton,
} from '../app/ui';
import { type LiveHost, liveHost } from '../boards/live';
import { GuestJoin, joinsAsGuest } from '../guest';
import { About, BACK, GameLayout } from '../play/layout';
import { LEVELS, playPath } from '../play/model';
import { SettingsForm } from '../play/setup';
import { Stage } from '../play/stage';
import { type Connection, connect, type Link } from './connection';
import { canConnect, type Direct, directHost, newPeerId } from './direct';
import { handoff, passesTurns } from './handoff';
import { Invite } from './invites';
import {
  DirectNote,
  HELD,
  hostsTable,
  ONLINE,
  PaceRow,
  PlayerList,
  rankedHint,
  seats,
  setDirect,
  UNHURRIED,
  wantsDirect,
} from './parts';
import { PassAlong } from './turns';

interface Props {
  table: Table;
  game: GameDetail;
  me: string | null;
  busy: boolean;
  act: (action: TableAction, body?: object) => void;
  refresh: () => void;
  direct: boolean;
  setDirect: (on: boolean) => void;
}

const hostName = (t: Table) => t.players.find((p) => p.id === t.host)?.name ?? 'The host';

const inviter = (t: Table) => t.invitedBy ?? hostName(t);

function Join({
  direct,
  table,
  game,
  busy,
  act,
  label = 'Join table',
  compact,
}: Props & { label?: string; compact?: boolean }) {
  const { actor, signIn } = useSession();
  if (joinsAsGuest(actor, table))
    return (
      <GuestJoin
        path={`/tables/${encodeURIComponent(table.id)}/guest`}
        back={tablePath(table.id)}
        action={label}
        compact={compact}
        note={table.direct && <DirectNote manifest={game.manifest} connects={direct} />}
      />
    );
  if (offered(actor, 'table.join', { ...game, casual: !!table.guests }))
    return (
      <Button kind="primary" disabled={busy} onClick={() => act('join')}>
        {label}
      </Button>
    );
  if (actor.hidden)
    return <span className="table-wait">Online tables are off while your account is hidden.</span>;
  if (hasAccount(actor) || !signIn) return null;
  return (
    <ButtonLink to={signInPath(tablePath(table.id))}>
      {actor.guest ? 'Create an account to join' : 'Sign in to join'}
    </ButtonLink>
  );
}

/** What the choice of where a casual game runs means for its players. */
function runsNote(m: Manifest, direct: boolean, locked: boolean) {
  if (direct)
    return m.hasView
      ? `${HELD} Turn this off to keep that private.`
      : "Turn this off to keep everyone's IP address private.";
  const kept = m.hasView
    ? "Zolvery runs the game, so no player's device holds anything hidden."
    : "Zolvery runs the game, so devices don't connect to each other.";
  return locked ? `${kept} This can only be changed before others join.` : kept;
}

const DIRECT: Record<Direct, string> = {
  direct: 'Connected directly now.',
  connecting: 'Connecting…',
  server: 'Going through Zolvery for now.',
};

/** Whether a casual game runs between players' devices. Folded away, with its effect always said. */
function Wiring({ table, game, me, act, direct, setDirect, status }: Props & { status?: Direct }) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  const m = game.manifest;
  const seated = table.players.some((p) => p.id === me);
  const edits = allowsDirect(m) && table.status !== 'playing' && hostsTable(actor, table);
  if (!table.casual) return null;
  if (table.pace) return null;
  if (!table.direct && !edits)
    return table.status === 'waiting' ? <p className="hint">{runsNote(m, false, false)}</p> : null;
  if (!seated) return null;
  const locked = !table.direct && m.hasView && table.players.length > 1;
  const own = table.direct && canConnect();
  if (!edits && !own) return null;

  const summary = !table.direct
    ? runsNote(m, false, false)
    : [direct && canConnect() && 'Other players here can see your IP address.', m.hasView && HELD]
        .filter(Boolean)
        .join(' ') || "You play through Zolvery, so other players don't see your IP address.";
  if (!open)
    return (
      <div className="table-settings table-link">
        <p className="hint">{summary}</p>
        <More onClick={() => setOpen(true)}>Connection settings</More>
      </div>
    );
  return (
    <div className="table-settings options table-link">
      {edits &&
        (locked ? (
          <p className="hint">{runsNote(m, false, true)}</p>
        ) : (
          <SwitchRow
            label="Play between devices"
            hint={runsNote(m, table.direct, false)}
            on={table.direct}
            onChange={(on) => act('setup', { direct: on })}
          />
        ))}
      {own && (
        <SwitchRow
          label="Direct connection"
          hint={[
            status && DIRECT[status],
            direct
              ? 'Turn off to play through Zolvery and keep your IP address from other players.'
              : "You play through Zolvery, so other players don't see your IP address.",
            !direct &&
              m.hasView &&
              "Another player's device may still hold what's hidden in the game.",
          ]
            .filter(Boolean)
            .join(' ')}
          on={direct}
          onChange={setDirect}
        />
      )}
    </div>
  );
}

/** Casual or ranked, and the computer players that fill seats. */
function Setup({ table, game, me, act }: Props) {
  const { actor } = useSession();
  const m = game.manifest;
  const edits = table.status !== 'playing' && hostsTable(actor, table);
  const ranked = ranks(m, 'online');
  const seated = table.players.some((p) => p.id === me);
  const low = Math.max(2, m.seats.min);
  const bots = table.bots;
  const pace = table.pace && <Detail label="Pace">{UNHURRIED}</Detail>;
  if (!edits) {
    const kind = ranked && table.status === 'waiting';
    if (!kind && !pace) return null;
    return (
      <div className="table-settings">
        {pace}
        {kind && <Detail label="Ranked">{table.casual ? 'No' : 'Yes'}</Detail>}
      </div>
    );
  }
  const offersBots = table.casual && m.hasBot && seated;
  const guests = table.players.some((p) => p.guest);
  return (
    <div className="table-settings options">
      {table.pace && (table.players.length > 1 || actor.guest) ? (
        pace
      ) : (
        <PaceRow
          on={!!table.pace}
          onChange={(on) => act('setup', { pace: on ? 'unhurried' : 'live' })}
        />
      )}
      {ranked && !actor.guest && (
        <SwitchRow
          label="Ranked"
          hint={
            guests ? 'Everyone here needs an account to play ranked.' : rankedHint(m, table.casual)
          }
          disabled={guests}
          on={!table.casual}
          onChange={(on) => {
            remember('table.kind', on ? 'ranked' : 'casual');
            act('setup', { casual: !on });
          }}
        />
      )}
      {offersBots && (
        <ChoiceRow<Strength | 'off'>
          label="Computer players"
          value={bots?.strength ?? 'off'}
          options={[{ value: 'off', label: 'Off' }, ...LEVELS]}
          onChange={(s) =>
            act('setup', {
              bots:
                s === 'off'
                  ? null
                  : {
                      strength: s,
                      seats:
                        bots?.seats ??
                        Math.min(m.seats.max, Math.max(low, table.players.length + 1)),
                    },
            })
          }
        />
      )}
      {offersBots && bots && m.seats.max > low && (
        <ChoiceRow
          label="Players in total"
          value={bots.seats}
          options={Array.from({ length: m.seats.max - low + 1 }, (_, i) => ({
            value: low + i,
            label: String(low + i),
          }))}
          onChange={(n) => act('setup', { bots: { ...bots, seats: n } })}
        />
      )}
    </div>
  );
}

function Settings({ table, game, act }: Props) {
  const { actor } = useSession();
  const defs = game.manifest.settings;
  const ids = Object.keys(defs);
  if (!ids.length) return null;
  const edits = table.status !== 'playing' && hostsTable(actor, table);
  const shown = (table.status === 'playing' && table.match?.observation.settings) || table.settings;
  return (
    <div className={edits ? 'table-settings options' : 'table-settings'}>
      {edits ? (
        <SettingsForm
          open
          defs={defs}
          value={table.settings}
          onChange={(settings) => act('settings', { settings })}
        />
      ) : (
        ids.map((id) => {
          const d = defs[id];
          const v = shown[id] ?? d.default;
          return (
            <Detail key={id} label={d.label}>
              {d.type === 'choice'
                ? (d.options.find((o) => o.value === v)?.label ?? String(v))
                : d.type === 'toggle'
                  ? v
                    ? 'On'
                    : 'Off'
                  : String(v)}
            </Detail>
          );
        })
      )}
    </div>
  );
}

function Waiting(props: Props & { error: string | null }) {
  const { table, game, me, busy, act, error } = props;
  const { actor, signIn } = useSession();
  const { manifest } = game;
  const seated = table.players.some((p) => p.id === me);
  const host = hostsTable(actor, table);
  const need = peopleNeeded(manifest, table.bots) - table.players.length;
  const free = manifest.seats.max - table.players.length;
  const bots = botsFor(table.players.length, table.bots);
  const fixed = !table.bots && tableMinimum(manifest) === manifest.seats.max;
  const invited = !seated && free > 0;

  let title = `${inviter(table)} invited you`;
  let note = `Take a seat to play ${manifest.name}.`;
  if (joinsAsGuest(actor, table))
    note = `Choose a name to play ${manifest.name}. No account needed.`;
  else if (!actor.id && signIn)
    note = `Sign in or create a free account to play ${manifest.name}. You'll come right back here.`;
  if (seated) {
    title = need > 0 ? 'Waiting for players' : 'Ready to play';
    if (need > 0)
      note = table.pace
        ? fixed
          ? 'Send the link. You can leave now, and the game starts when everyone has joined.'
          : 'Send the link. You can come back and start once people have joined.'
        : fixed
          ? 'Send the link. The game starts when everyone is here.'
          : 'Send the link to the people you want to play with.';
    else
      note = host
        ? bots
          ? 'Start now with computer players, or wait for friends to take their seats.'
          : 'Start now, or wait for more players.'
        : `${hostName(table)} will start the game.`;
  } else if (free <= 0) {
    title = 'This table is full';
    note = 'You can watch once the game starts.';
  }

  return (
    <div className="table-room" data-invited={invited || undefined}>
      <header>
        {invited && <Avatar name={inviter(table)} large />}
        <h2>{title}</h2>
        <p role="status">{note}</p>
      </header>
      <section>
        <h3 className="section-title">
          Players
          <span>
            {table.players.length} of {manifest.seats.max}
          </span>
        </h3>
        <PlayerList table={table} me={me} changed={props.refresh} />
        {Array.from(
          { length: bots ? (invited ? 1 : 0) : Math.max(0, Math.min(free, Math.max(need, 1))) },
          (_, i) => (
            <div key={i} className="table-empty">
              <span />
              Open seat
            </div>
          ),
        )}
      </section>
      {seated && free > 0 && <Invite table={table} game={game} primary={need > 0 || !host} />}
      <div className="table-options">
        <Setup {...props} />
        <Settings {...props} />
        <Wiring {...props} />
        {seated && <Slot name="table.settings" props={{ table }} />}
      </div>
      <Problem>{error}</Problem>
      <div className="actions table-buttons">
        {seated ? (
          <>
            {host && !fixed && (
              <Button kind="primary" disabled={busy || need > 0} onClick={() => act('start')}>
                {need > 0
                  ? `Need ${need} more`
                  : bots
                    ? `Start with ${plural(bots, 'computer player')}`
                    : `Start with ${table.players.length} players`}
              </Button>
            )}
            <Button kind="quiet" disabled={busy} onClick={() => act('leave')}>
              {table.players.length > 1 ? 'Leave table' : 'Close table'}
            </Button>
          </>
        ) : (
          free > 0 && <Join {...props} />
        )}
      </div>
      {invited && table.direct && !joinsAsGuest(actor, table) && (
        <DirectNote manifest={manifest} connects={props.direct} />
      )}
    </div>
  );
}

/** What comes after a match: a rematch, a seat, or a new table. */
function Next(props: Props) {
  const { table, game, me, busy, act } = props;
  const mine = table.players.find((p) => p.id === me);
  const min = peopleNeeded(game.manifest, table.bots);
  const fresh = (
    <ButtonLink to={playPath(game.slug, ONLINE)} kind="secondary">
      Open a new table
    </ButtonLink>
  );
  if (!mine) {
    if (table.players.length >= game.manifest.seats.max) return fresh;
    return <Join {...props} label="Join the next game" compact />;
  }
  if (table.players.length < min) return fresh;
  const ready = table.players.filter((p) => p.ready);
  const rest = table.players.filter((p) => !p.ready && p.id !== me).map((p) => p.name);
  if (!mine.ready)
    return (
      <Button kind="primary" disabled={busy} onClick={() => act('rematch', { ready: true })}>
        {ready.length ? 'Accept rematch' : 'Rematch'}
      </Button>
    );
  return (
    <>
      <span className="table-wait">Waiting for {names(rest)}</span>
      {ready.length >= min && (
        <Button kind="primary" disabled={busy} onClick={() => act('start')}>
          Start without {rest.length === 1 ? rest[0] : 'them'}
        </Button>
      )}
      <Button kind="quiet" disabled={busy} onClick={() => act('rematch', { ready: false })}>
        Cancel
      </Button>
    </>
  );
}

function afterword({ table, game, me }: Props): string | null {
  const mine = table.players.find((p) => p.id === me);
  const uncounted = table.reset ? "Leaderboards were reset, so this game didn't count." : null;
  if (!mine) return uncounted;
  const gone = table.left;
  if (table.players.length < peopleNeeded(game.manifest, table.bots))
    return gone.length
      ? `${names(gone)} left the table.`
      : "There aren't enough players for another game.";
  const keen = table.players.filter((p) => p.ready && p.id !== me).map((p) => p.name);
  if (mine.ready || !keen.length) return uncounted;
  return `${names(keen)} ${keen.length === 1 ? 'wants' : 'want'} a rematch.`;
}

/** True once `at` has passed. */
function usePassed(at: number | undefined) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === undefined) return;
    const wait = at - Date.now();
    if (wait <= 0) return setNow(Date.now());
    const t = setTimeout(() => setNow(Date.now()), wait + 250);
    return () => clearTimeout(t);
  }, [at]);
  return at !== undefined && now >= at;
}

/** True once `on` has held for a moment, so brief blips stay quiet. */
function useSettled(on: boolean, ms = 1500) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!on) return setSettled(false);
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && settled;
}

function Banner({
  props,
  link,
  resume,
  status,
}: {
  props: Props;
  link: Link;
  resume: () => void;
  status?: Direct;
}) {
  const { table, game, me, busy, act } = props;
  const claimable = usePassed(table.claim?.at);
  const button = (label: string, onClick: () => void) => (
    <TextButton disabled={busy} onClick={onClick}>
      {label}
    </TextButton>
  );
  const seated = table.players.some((p) => p.id === me);
  const away = table.players.filter((p) => !p.here && p.id !== me).map((p) => p.name);
  const lost = useSettled(link === 'lost', 1000);
  const missing = useSettled(away.length > 0);
  let strip = null;
  if (lost)
    strip = (
      <Strip end={button('Try now', resume)}>
        {seated ? 'Reconnecting… Your seat is saved.' : 'Reconnecting…'}
      </Strip>
    );
  else if (link === 'elsewhere')
    strip = <Strip end={button('Play here', resume)}>You have too many tables open.</Strip>;
  else if (table.status === 'playing' && table.match) {
    const { observation: o, id } = table.match;
    const slow = table.players.find((p) => p.id === table.claim?.player);
    if (o.me === null) strip = <Strip end="Watching">This game is in progress</Strip>;
    else if (claimable && slow)
      strip = (
        <Strip
          end={button(o.seats.length === 2 ? 'Claim win' : 'End game', () =>
            act('claim', { match: id }),
          )}
        >
          {slow.name}{' '}
          {table.pace
            ? `hasn't moved in ${UNHURRIED_DAYS} days`
            : slow.here
              ? 'has been thinking a while'
              : 'is away'}
        </Strip>
      );
    else if (table.reset) {
      const m = game.manifest;
      const n = table.players.length;
      const again = hasTables(m) && ranks(m, 'online') && n >= tableMinimum(m) && n <= m.seats.max;
      const ready = table.players.some((p) => p.id === me && p.ready);
      const others = table.players.filter((p) => p.id !== me);
      const keen = others.filter((p) => p.ready).map((p) => p.name);
      if (!again)
        strip = <Strip end="Unranked">Leaderboards were reset, so this game won't count.</Strip>;
      else if (ready)
        strip = (
          <Strip end={button('Cancel', () => act('rematch', { ready: false }))}>
            Waiting for {names(others.filter((p) => !p.ready).map((p) => p.name))} to start a ranked
            game.
          </Strip>
        );
      else if (keen.length)
        strip = (
          <Strip end={button('Accept', () => act('rematch', { ready: true }))}>
            {names(keen)} {keen.length === 1 ? 'wants' : 'want'} to start over with a ranked game.
          </Strip>
        );
      else
        strip = (
          <Strip end={button('New ranked game', () => act('rematch', { ready: true }))}>
            Leaderboards were reset, so this game won't count.
          </Strip>
        );
    } else if (missing && !table.pace)
      strip = (
        <Strip end={away.length === 1 ? 'Their seat is saved' : 'Their seats are saved'}>
          {names(away)} {away.length === 1 ? 'is' : 'are'} away
        </Strip>
      );
  }
  return (
    <div className="play-top" data-direct={status}>
      <div className="play-banner">{strip}</div>
    </div>
  );
}

const quiet = () => () => {};

function Room({
  table,
  game,
  link,
  conn,
  direct,
  choose,
}: {
  table: Table;
  game: GameDetail;
  link: Link;
  conn: Connection;
  direct: boolean;
  choose: (on: boolean) => void;
}) {
  const { actor } = useSession();
  const me = actor.id;
  const { busy, error, run } = useAction();
  const [quitting, setQuitting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { match } = table;

  const casual = table.direct && !match?.ranked;
  const host = useMemo<LiveHost | ReturnType<typeof directHost> | null>(() => {
    if (!match) return null;
    const fail = (e: Error) => setFailed(explain(e));
    return casual && conn.peer && me && match.observation.me !== null
      ? directHost(match, conn, me, fail)
      : liveHost(match, fail);
  }, [match?.id, match?.observation.me, attempt, conn, casual, !!conn.peer]);
  const wire = host && 'start' in host ? host : null;
  useEffect(() => wire?.start(), [wire]);
  const status = useSyncExternalStore<Direct>(
    wire?.watch ?? quiet,
    wire?.direct ?? (() => 'server'),
  );
  const seen = useMemo(
    () => (host ? watchers.flatMap((w) => w(game, ONLINE) ?? []) : []),
    [host, game],
  );
  useEffect(() => {
    if (!host) return;
    const offs = seen.map((w) => w.open?.(host));
    return () => {
      for (const off of offs) off?.();
    };
  }, [host, seen]);
  useEffect(() => {
    if (match) host?.update(match);
  }, [host, match]);
  useEffect(() => {
    setFailed(null);
    setQuitting(false);
  }, [match?.id]);

  const seated = table.players.some((p) => p.id === me);
  useEffect(() => {
    if (seated) played(game.slug);
  }, [seated]);

  const act: Props['act'] = (action, body) =>
    void run(async () => {
      await conn.act(action, body);
      if (action === 'leave') navigate(playPath(game.slug, ONLINE));
    });
  const props: Props = {
    table,
    game,
    me,
    busy,
    act,
    refresh: conn.refresh,
    direct,
    setDirect: choose,
  };
  const slot: GameSlot = {
    game,
    host,
    mode: ONLINE,
    modes: [{ id: ONLINE, label: 'Multiplayer', ranks: 'online' }],
    setMode: (id) => navigate(playPath(game.slug, id)),
  };
  const playing = table.status === 'playing' && !!match && match.observation.me !== null;
  const boards = game.manifest.boards.length > 0;
  const note = table.status === 'over' ? afterword(props) : null;
  const two = match?.observation.seats.length === 2;
  const pass = handoff(table, game, me, location.origin);
  // At live tables, wait out a moment's absence.
  const settled = useSettled(!!pass);
  const passing = pass && (table.pace || settled) ? <PassAlong handoff={pass} /> : null;

  return (
    <GameLayout
      game={game}
      version={table.status !== 'waiting' ? match?.version : undefined}
      scores={boards && table.status !== 'waiting'}
      primary={
        playing && <BarButton icon="flag" label="Forfeit" onClick={() => setQuitting(true)} />
      }
      panel={
        <>
          {table.status !== 'waiting' && (
            <Section
              title="This table"
              aside={
                table.ranked
                  ? 'Ranked'
                  : table.reset
                    ? 'Unranked'
                    : table.casual && ranks(game.manifest, 'online')
                      ? 'Casual'
                      : seats(game.manifest)
              }
            >
              <PlayerList table={table} me={me} changed={conn.refresh} />
              <Setup {...props} />
              <Settings {...props} />
              <Wiring {...props} status={playing && direct ? status : undefined} />
              {seated && (
                <div className="table-settings">
                  <Slot name="table.settings" props={{ table }} />
                </div>
              )}
              {table.status === 'over' && seated && (
                <>
                  {table.players.length < game.manifest.seats.max && (
                    <Invite table={table} game={game} primary={false} />
                  )}
                  <Button className="table-leave" disabled={busy} onClick={() => act('leave')}>
                    Leave table
                  </Button>
                </>
              )}
            </Section>
          )}
          {boards && (
            <Slot key={`${game.version}:${table.reset}`} name="game.boards" props={slot} />
          )}
          <About game={game} actions={game.private && <Slot name="game.actions" props={slot} />}>
            <Slot name="game.about" props={slot} />
          </About>
        </>
      }
    >
      <Banner
        props={props}
        link={link}
        resume={conn.resume}
        status={playing ? status : undefined}
      />
      {table.status === 'waiting' ? (
        <Waiting {...props} error={error} />
      ) : host && match ? (
        <>
          <Stage
            src={match.frame}
            title={game.manifest.name}
            host={host}
            failed={failed}
            onFail={(reason) => {
              for (const w of seen) w.fail?.('view', new Error(reason), host);
              setFailed('Something went wrong showing this game.');
            }}
            onRetry={() => {
              setFailed(null);
              setAttempt((n) => n + 1);
            }}
            retryLabel="Try again"
            action={<Next {...props} />}
            below={
              <>
                {passing}
                {playing && seated && <Slot name="table.below" props={{ table }} />}
              </>
            }
            hold={passesTurns(table, me)}
            extra={
              <div className="table-after">
                {note && <p>{note}</p>}
                {passing}
                <Problem>{error}</Problem>
                {seated && <Slot name="game.result" props={{ ...slot, host }} />}
              </div>
            }
          />
          {table.status === 'playing' && <Problem>{error}</Problem>}
        </>
      ) : (
        <div className="table-room">
          <header>
            <h2>This game ended early</h2>
            <p role="status">{note ?? 'It was closed before anyone finished.'}</p>
          </header>
          <Problem>{error}</Problem>
          <div className="actions table-buttons">
            <Next {...props} />
          </div>
        </div>
      )}
      {quitting && playing && (
        <Dialog title="Forfeit this game?" onClose={() => setQuitting(false)}>
          <p className="table-note">
            {two
              ? `${match.observation.seats.find((s) => !s.local)?.name} wins and the game ends now.`
              : 'The game ends now for everyone at the table.'}
          </p>
          <div className="actions table-confirm">
            <Button onClick={() => setQuitting(false)}>Keep playing</Button>
            <Button
              kind="primary"
              onClick={() => {
                setQuitting(false);
                act('forfeit', { match: match.id });
              }}
            >
              Forfeit
            </Button>
          </div>
        </Dialog>
      )}
    </GameLayout>
  );
}

const Removed = () => (
  <Notice title="This game was removed" action={<ButtonLink to="/">See all games</ButtonLink>}>
    Its maker took it down, so this table has closed.
  </Notice>
);

interface Wired {
  conn: Connection;
  direct: boolean;
  choose: (on: boolean) => void;
}

function WithGame(props: Wired & { table: Table; link: Link }) {
  const { game: slug, version } = props.table;
  const path = `/games/${encodeURIComponent(slug)}`;
  const game = useLoad(`${path}@${version}`, () => api<GameDetail>(path), { keep: true });
  if (game.status === 'error' && game.error instanceof ApiFailure && game.error.status === 404)
    return (
      <Page back={BACK}>
        <Removed />
      </Page>
    );
  if (game.status !== 'ready')
    return (
      <Page back={BACK}>
        <Load of={game}>{() => null}</Load>
      </Page>
    );
  return <Room {...props} game={game.data} />;
}

function Connected(wired: Wired) {
  const { conn } = wired;
  const { table, link, error } = useSyncExternalStore(conn.subscribe, conn.get);
  if (table) return <WithGame table={table} link={link} {...wired} />;
  return (
    <Page back={BACK}>
      {error?.status === 410 ? (
        <Removed />
      ) : error?.status === 403 ? (
        <Notice
          title="You can't be at this table"
          action={<ButtonLink to="/">See all games</ButtonLink>}
        >
          {error.message}
        </Notice>
      ) : error?.status === 404 ? (
        <Notice
          title="This table has closed"
          action={<ButtonLink to="/">See all games</ButtonLink>}
        >
          Tables close when everyone leaves. Ask for a new link, or open your own.
        </Notice>
      ) : (
        <Load
          of={
            error
              ? { status: 'error', error, retry: conn.resume }
              : { status: 'loading', retry: conn.resume }
          }
        >
          {() => null}
        </Load>
      )}
    </Page>
  );
}

export function TablePage({ params }: { params: Params }) {
  const { actor } = useSession();
  const [conn, setConn] = useState<Connection | null>(null);
  const [direct, choose] = useState(wantsDirect);
  const peer = direct && !!actor.id && !actor.terms && canConnect();
  useEffect(() => {
    const c = connect(params.id, peer ? newPeerId() : undefined);
    setConn(c);
    return () => {
      c.close();
      setConn(null);
    };
  }, [params.id, actor.id]);
  useEffect(() => conn?.setPeer(peer ? newPeerId() : undefined), [conn, peer]);
  return conn ? (
    <Connected
      conn={conn}
      direct={direct}
      choose={(on) => {
        setDirect(on);
        choose(on);
      }}
    />
  ) : (
    <Page back={BACK}>
      <Spinner />
    </Page>
  );
}

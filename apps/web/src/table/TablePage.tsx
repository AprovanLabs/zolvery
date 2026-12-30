import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  can,
  type GameDetail,
  signInPath,
  type Table,
  type TableAction,
  tablePath,
} from 'zolvery/platform';
import { hasTables, ranks, tableMinimum } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { Slot, watchers } from '../app/registry';
import { navigate, type Params } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Detail,
  Dialog,
  Icon,
  Load,
  Notice,
  Page,
  Section,
  Spinner,
  Strip,
} from '../app/ui';
import { type LiveHost, liveHost } from '../boards/live';
import { About, BACK, GameLayout } from '../play/layout';
import { played } from '../play/memory';
import { playPath } from '../play/model';
import { SettingsForm } from '../play/setup';
import { CopyField } from '../play/share';
import { Stage } from '../play/stage';
import { type Connection, connect, type Link } from './connection';
import { names, ONLINE, PlayerList, Problem, seats } from './parts';

interface Props {
  table: Table;
  game: GameDetail;
  me: string | null;
  busy: boolean;
  act: (action: TableAction, body?: object) => void;
  refresh: () => void;
}

const hostName = (t: Table) => t.players.find((p) => p.id === t.host)?.name ?? 'The host';

function Invite({ table, game, primary }: { table: Table; game: GameDetail; primary: boolean }) {
  const url = location.origin + tablePath(table.id);
  const native = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  const title = `Play ${game.manifest.name} with me`;
  return (
    <div className="table-invite">
      <CopyField label="Invite link" value={url} primary={primary && !native} />
      {native && (
        <Button
          kind={primary ? 'primary' : 'secondary'}
          onClick={() => navigator.share({ title, url }).catch(() => {})}
        >
          <Icon name="share" />
          Share invite
        </Button>
      )}
    </div>
  );
}

function Join({ table, game, busy, act, label = 'Join table' }: Props & { label?: string }) {
  const { actor, signIn } = useSession();
  if (can(actor, 'table.join', game))
    return (
      <Button kind="primary" disabled={busy} onClick={() => act('join')}>
        {label}
      </Button>
    );
  if (actor.hidden)
    return <span className="table-wait">Online tables are off while your account is hidden.</span>;
  if (actor.id || !signIn) return null;
  return <ButtonLink to={signInPath(tablePath(table.id))}>Sign in to join</ButtonLink>;
}

function Settings({ table, game, act }: Props) {
  const { actor } = useSession();
  const defs = game.manifest.settings;
  const ids = Object.keys(defs);
  if (!ids.length) return null;
  const edits = table.status !== 'playing' && can(actor, 'table.host', { ownerId: table.host });
  const shown = (table.status === 'playing' && table.match?.observation.settings) || table.settings;
  return (
    <div className="table-settings">
      {edits ? (
        <SettingsForm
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
  const { actor } = useSession();
  const { manifest } = game;
  const seated = table.players.some((p) => p.id === me);
  const host = can(actor, 'table.host', { ownerId: table.host });
  const need = tableMinimum(manifest) - table.players.length;
  const free = manifest.seats.max - table.players.length;
  const fixed = tableMinimum(manifest) === manifest.seats.max;

  let title = `${hostName(table)} invited you`;
  let note = `Take a seat to play ${manifest.name}.`;
  if (seated) {
    title = need > 0 ? 'Waiting for players' : 'Ready to play';
    if (need > 0)
      note = fixed
        ? 'Send the link. The game starts when everyone is here.'
        : 'Send the link to the people you want to play with.';
    else
      note = host
        ? 'Start now, or wait for more players.'
        : `${hostName(table)} will start the game.`;
  } else if (free <= 0) {
    title = 'This table is full';
    note = 'You can watch once the game starts.';
  }

  return (
    <div className="table-room">
      <header>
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
        {Array.from({ length: Math.max(0, Math.min(free, Math.max(need, 1))) }, (_, i) => (
          <div key={i} className="table-empty">
            <span />
            Open seat
          </div>
        ))}
      </section>
      {seated && free > 0 && <Invite table={table} game={game} primary={need > 0 || !host} />}
      <Settings {...props} />
      <Problem text={error} />
      <div className="table-buttons">
        {seated ? (
          <>
            {host && !fixed && (
              <Button kind="primary" disabled={busy || need > 0} onClick={() => act('start')}>
                {need > 0 ? `Need ${need} more` : `Start with ${table.players.length} players`}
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
    </div>
  );
}

/** What comes after a match: a rematch, a seat, or a new table. */
function Next(props: Props) {
  const { table, game, me, busy, act } = props;
  const mine = table.players.find((p) => p.id === me);
  const min = tableMinimum(game.manifest);
  const fresh = (
    <ButtonLink to={playPath(game.slug, ONLINE)} kind="secondary">
      Open a new table
    </ButtonLink>
  );
  if (!mine) {
    if (table.players.length >= game.manifest.seats.max) return fresh;
    return <Join {...props} label="Join the next game" />;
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
  if (table.players.length < tableMinimum(game.manifest))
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

function Banner({ props, link, resume }: { props: Props; link: Link; resume: () => void }) {
  const { table, game, me, busy, act } = props;
  const claimable = usePassed(table.claim?.at);
  const button = (label: string, onClick: () => void) => (
    <button type="button" disabled={busy} onClick={onClick}>
      {label}
    </button>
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
          {slow.name} {slow.here ? 'has been thinking a while' : 'is away'}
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
    } else if (missing)
      strip = (
        <Strip end={away.length === 1 ? 'Their seat is saved' : 'Their seats are saved'}>
          {names(away)} {away.length === 1 ? 'is' : 'are'} away
        </Strip>
      );
  }
  return <div className="play-banner table-banner">{strip}</div>;
}

function Room({
  table,
  game,
  link,
  conn,
}: {
  table: Table;
  game: GameDetail;
  link: Link;
  conn: Connection;
}) {
  const { actor } = useSession();
  const me = actor.id;
  const { busy, error, run } = useAction();
  const [quitting, setQuitting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { match } = table;

  const host = useMemo<LiveHost | null>(
    () => (match ? liveHost(match, (e) => setFailed(e.message)) : null),
    [match?.id, match?.observation.me, attempt],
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
  const props: Props = { table, game, me, busy, act, refresh: conn.refresh };
  const slot: GameSlot = {
    game,
    host,
    mode: ONLINE,
    modes: [{ id: ONLINE, label: 'Online', ranks: 'online' }],
    setMode: (id) => navigate(playPath(game.slug, id)),
  };
  const playing = table.status === 'playing' && !!match && match.observation.me !== null;
  const boards = game.manifest.boards.length > 0;
  const note = table.status === 'over' ? afterword(props) : null;
  const two = match?.observation.seats.length === 2;

  return (
    <GameLayout
      game={game}
      scores={boards && table.status !== 'waiting'}
      primary={
        playing && <BarButton icon="flag" label="Forfeit" onClick={() => setQuitting(true)} />
      }
      panel={
        <>
          {table.status !== 'waiting' && (
            <Section
              title="This table"
              aside={table.ranked ? 'Ranked' : table.reset ? 'Unranked' : seats(game.manifest)}
            >
              <PlayerList table={table} me={me} changed={conn.refresh} />
              <Settings {...props} />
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
          <About game={game}>
            <Slot name="game.about" props={slot} />
          </About>
        </>
      }
    >
      <Banner props={props} link={link} resume={conn.resume} />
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
            extra={
              <div className="table-after">
                {note && <p>{note}</p>}
                <Problem text={error} />
                {seated && <Slot name="game.result" props={{ ...slot, host }} />}
              </div>
            }
          />
          {table.status === 'playing' && <Problem text={error} />}
        </>
      ) : (
        <div className="table-room">
          <header>
            <h2>This game ended early</h2>
            <p role="status">{note ?? 'It was closed before anyone finished.'}</p>
          </header>
          <Problem text={error} />
          <div className="table-buttons">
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
          <div className="table-confirm">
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

function WithGame(props: { table: Table; link: Link; conn: Connection }) {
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

function Connected({ conn }: { conn: Connection }) {
  const { table, link, error } = useSyncExternalStore(conn.subscribe, conn.get);
  if (table) return <WithGame table={table} link={link} conn={conn} />;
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
  useEffect(() => {
    const c = connect(params.id);
    setConn(c);
    return () => {
      c.close();
      setConn(null);
    };
  }, [params.id, actor.id]);
  return conn ? (
    <Connected conn={conn} />
  ) : (
    <Page back={BACK}>
      <Spinner />
    </Page>
  );
}

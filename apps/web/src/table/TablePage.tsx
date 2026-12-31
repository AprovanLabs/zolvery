import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  botsFor,
  type GameDetail,
  hasAccount,
  needsPlan,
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
  isVersus,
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
import { LEVELS, playPath, verdict } from '../play/model';
import { useIntro } from '../play/rules';
import { paced, SettingsForm, SpeedRow } from '../play/setup';
import { Stage } from '../play/stage';
import { type Connection, connect, type Link } from './connection';
import { canConnect, type Direct, type DirectHost, directHost, newPeerId } from './direct';
import { beforePlay, handoff, passesTurns } from './handoff';
import { Invite, inChat, SendAhead } from './invites';
import {
  AGAIN,
  connects,
  DirectNote,
  HELD,
  hostsTable,
  MORE_GAMES,
  ONLINE,
  offer,
  PaceDetail,
  PaceRow,
  PlayerList,
  planned,
  privy,
  rankedHint,
  SizeRow,
  seats,
  setDirect,
  Upgrade,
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
  /** True while a player who opted out earlier must agree to direct play again. */
  again: boolean;
}

const hostName = (t: Table) => t.players.find((p) => p.id === t.host)?.name ?? 'The host';

const inviter = (t: Table) => t.invitedBy ?? hostName(t);
// Display names are unique, so the name finds who invited among those seated.
const inviterId = (t: Table) =>
  t.invitedBy ? t.players.find((p) => p.name === t.invitedBy)?.id : t.host;

function Join({
  direct,
  setDirect,
  again,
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
        note={
          table.direct && (
            <DirectNote manifest={game.manifest} connects={direct} alone={!!table.device} />
          )
        }
      />
    );
  if (offered(actor, 'table.join', { ...game, casual: !!table.guests }))
    return again ? (
      <>
        <p className="hint">{AGAIN}</p>
        <Button
          kind="primary"
          disabled={busy}
          onClick={() => {
            setDirect(true);
            act('join');
          }}
        >
          Join and connect directly
        </Button>
      </>
    ) : (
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
  relayed: 'Going through Zolvery for now.',
  waiting: 'Waiting for another device.',
};

const SEEN = 'Other players here can see your IP address.';
const HIDDEN = "You play through Zolvery, so other players don't see your IP address.";

/** The same choice while plans decide who may keep casual play on Zolvery. */
function PlannedWiring({
  table,
  game,
  me,
  act,
  direct,
  setDirect,
  status,
}: Props & { status?: Direct }) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  const m = game.manifest;
  if (!table.casual || table.pace) return null;
  const seated = table.players.some((p) => p.id === me);
  if (!allowsDirect(m) || !seated)
    return table.status === 'waiting' && !table.direct ? (
      <p className="hint">{runsNote(m, false, false)}</p>
    ) : null;
  const hosts = hostsTable(actor, table);
  const live = isVersus(m);
  const edits = hosts && table.status !== 'playing' && !live;
  const may = privy(actor);
  const summary = !table.direct
    ? runsNote(m, false, false)
    : [direct && canConnect() ? SEEN : HIDDEN, m.hasView && HELD].filter(Boolean).join(' ');
  if (!may)
    return (
      <div className="table-settings table-link">
        <p className="hint">{summary}</p>
        {table.direct && needsPlan(actor, 'table.private') && (
          <Upgrade note={offer(hosts && !live)} />
        )}
      </div>
    );
  const own = table.direct && canConnect();
  if (!edits && !own) return null;
  const locked = !table.direct && m.hasView && table.players.length > 1;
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
            label="Private table"
            hint={
              table.direct
                ? "Turn this on to have Zolvery run the game and keep everyone's IP address private."
                : runsNote(m, false, false)
            }
            on={!table.direct}
            onChange={(on) => act('setup', { direct: !on })}
          />
        ))}
      {own && (
        <SwitchRow
          label="Hide my IP address"
          hint={[status && DIRECT[status], direct ? SEEN : HIDDEN].filter(Boolean).join(' ')}
          on={!direct}
          onChange={(on) => setDirect(!on)}
        />
      )}
    </div>
  );
}

/** How many more games Zolvery runs for this host today, once few are left. */
function Allowance({ table }: { table: Table }) {
  const q = table.allowance;
  if (!q || table.status === 'playing' || q.left > 5) return null;
  return (
    <div className="table-settings table-link">
      <p className="hint">
        {q.left
          ? `You can start ${plural(q.left, 'more game')} like this today.`
          : `You've started all ${q.most} of today's games that Zolvery runs. More are available tomorrow.`}
      </p>
      {!q.left && <Upgrade note={MORE_GAMES} />}
    </div>
  );
}

/** Whether a casual game runs between players' devices. Folded away, with its effect always said. */
function Wiring(props: Props & { status?: Direct }) {
  const { actor } = useSession();
  return planned(actor) ? (
    <>
      <PlannedWiring {...props} />
      <Allowance table={props.table} />
    </>
  ) : (
    <OpenWiring {...props} />
  );
}

function OpenWiring({
  table,
  game,
  me,
  act,
  direct,
  setDirect,
  status,
}: Props & { status?: Direct }) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  const m = game.manifest;
  const seated = table.players.some((p) => p.id === me);
  const edits =
    allowsDirect(m) && !isVersus(m) && table.status !== 'playing' && hostsTable(actor, table);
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
  const pace = table.pace && <PaceDetail />;
  if (!edits) {
    const kind = ranked && (table.status === 'waiting' || !!table.invitation?.open);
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
  // Without a plan, casual play here would move to devices after others sat down.
  const stuck =
    planned(actor) &&
    !privy(actor) &&
    !table.casual &&
    !table.pace &&
    allowsDirect(m) &&
    m.hasView &&
    table.players.length > 1;
  return (
    <div className="table-settings options">
      {isVersus(m) ? null : table.pace && (table.players.length > 1 || actor.guest || inChat()) ? (
        pace
      ) : (
        <PaceRow
          on={!!table.pace}
          onChange={(on) =>
            act(
              'setup',
              !on
                ? { pace: 'live' }
                : table.status === 'waiting'
                  ? {
                      pace: 'unhurried',
                      players: Math.max(tableMinimum(m), table.players.length),
                    }
                  : { pace: 'unhurried' },
            )
          }
        />
      )}
      {table.invitation && (
        <SizeRow
          manifest={m}
          value={table.invitation.players}
          least={table.players.length > 1 ? table.players.length + 1 : 0}
          onChange={(players) => act('setup', { players })}
        />
      )}
      {ranked && !actor.guest && (
        <SwitchRow
          label="Ranked"
          hint={
            guests
              ? 'Everyone here needs an account to play ranked.'
              : stuck
                ? `${rankedHint(m, false)} This can only be changed before others join.`
                : rankedHint(m, table.casual)
          }
          disabled={guests || stuck}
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
                        Math.min(
                          m.seats.max,
                          Math.max(low, table.players.length + 1, table.invitation?.players ?? 0),
                        ),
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
      {offersBots && bots && paced(m) && <SpeedRow />}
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
  const size = table.invitation?.players;
  const most = size ?? manifest.seats.max;
  const free = most - table.players.length;
  const bots = botsFor(table.players.length, table.bots);
  const fixed = !table.bots && tableMinimum(manifest) === most;
  const invited = !seated && free > 0;
  const moved = !!table.invitation?.open && table.mover !== undefined;

  let title = `${inviter(table)} invited you`;
  let note = `Take a seat to play ${manifest.name}.`;
  if (size) {
    title = `${inviter(table)} invited you to play ${manifest.name}`;
    note = moved
      ? `${hostName(table)} made the first move. Accept to take your turn.`
      : free === 1
        ? 'The game starts as soon as you accept.'
        : `The game starts once ${most} players are in.`;
  }
  if (joinsAsGuest(actor, table))
    note = size
      ? `${note} Just choose a name, no account needed.`
      : `Choose a name to play ${manifest.name}. No account needed.`;
  else if (!actor.id && signIn)
    note = `Sign in or create a free account to play ${manifest.name}. You'll come right back here.`;
  if (seated && size) {
    const alone = table.players.length === 1;
    title =
      free <= 0
        ? 'Ready to play'
        : !alone
          ? `Waiting for ${free} more`
          : size > 2
            ? 'Invite your friends'
            : 'Invite a friend';
    const how = inChat()
      ? 'Send the invite below.'
      : size > 2
        ? 'Send one invite to a group chat.'
        : 'Send the invite in any chat.';
    note =
      free <= 0
        ? host
          ? 'Everyone is in.'
          : `${hostName(table)} will start the game.`
        : host && need <= 0 && bots
          ? 'Start now with computer players, or wait for friends to accept.'
          : size > 2
            ? `${how} The game starts by itself once ${size} players are in.`
            : `${how} The game starts as soon as they accept.`;
  } else if (seated) {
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
    note = table.device ? 'Every seat is taken.' : 'You can watch once the game starts.';
  }

  const empty = bots
    ? invited
      ? 1
      : 0
    : Math.max(0, size ? Math.min(free, 5) : Math.min(free, Math.max(need, 1)));
  const early = host && !fixed && !!size && need <= 0 && (
    <Button
      kind={bots ? 'primary' : 'secondary'}
      disabled={busy || table.allowance?.left === 0}
      onClick={() => act('start')}
    >
      {bots
        ? `Start with ${plural(bots, 'computer player')}`
        : `Start now with ${table.players.length}`}
    </Button>
  );
  const send = seated && free > 0 && (
    <Invite
      table={table}
      game={game}
      primary={size ? !(early && bots) : need > 0 || !host}
      more={early}
    />
  );
  const accept = size && invited && (
    <>
      <Problem>{error}</Problem>
      <div className="actions table-buttons">
        <Join {...props} label="Accept invite" />
      </div>
    </>
  );

  return (
    <div className="table-room" data-invited={invited || undefined}>
      <header>
        {invited && <Avatar name={inviter(table)} player={inviterId(table)} large />}
        <h2>{title}</h2>
        <p role="status">{note}</p>
      </header>
      {size && send}
      {accept}
      <section>
        <h3 className="section-title">
          Players
          <span>
            {table.players.length} of {most}
          </span>
        </h3>
        <PlayerList table={table} me={me} changed={props.refresh} />
        {Array.from({ length: empty }, (_, i) => (
          <div key={i} className="table-empty">
            <span />
            {size && invited && i === 0 ? 'Your seat' : 'Open seat'}
          </div>
        ))}
        {size && !bots && free > empty && <p className="hint">And {free - empty} more seats</p>}
      </section>
      {!size && send}
      <div className="table-options">
        <Setup {...props} />
        <Settings {...props} />
        <Wiring {...props} />
        {seated && <Slot name="table.settings" props={{ table }} />}
      </div>
      {!accept && <Problem>{error}</Problem>}
      {!accept && (
        <div className="actions table-buttons">
          {seated ? (
            <>
              {host && size && free <= 0 && (
                <Button
                  kind="primary"
                  disabled={busy || table.allowance?.left === 0}
                  onClick={() => act('start')}
                >
                  Start game
                </Button>
              )}
              {host && !size && (!fixed || (planned(actor) && need <= 0)) && (
                <Button
                  kind="primary"
                  disabled={busy || need > 0 || table.allowance?.left === 0}
                  onClick={() => act('start')}
                >
                  {need > 0
                    ? `Need ${need} more`
                    : bots
                      ? `Start with ${plural(bots, 'computer player')}`
                      : `Start with ${table.players.length} players`}
                </Button>
              )}
              <Button kind="quiet" disabled={busy} onClick={() => act('leave')}>
                {table.players.length > 1 ? 'Leave table' : size ? 'Cancel invite' : 'Close table'}
              </Button>
            </>
          ) : (
            free > 0 && <Join {...props} />
          )}
        </div>
      )}
      {invited && table.direct && !joinsAsGuest(actor, table) && (
        <DirectNote
          manifest={manifest}
          connects={props.direct || props.again}
          alone={!!table.device}
        />
      )}
      {invited && table.device && privy(actor) && canConnect() && (
        <div className="options">
          <SwitchRow
            label="Hide my IP address"
            hint={props.direct ? SEEN : HIDDEN}
            on={!props.direct}
            onChange={(on) => props.setDirect(!on)}
          />
        </div>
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
  const stalled = useSettled(status === 'waiting' && !props.again, 2500);
  let strip = null;
  if (lost)
    strip = (
      <Strip end={button('Try now', resume)}>
        {seated ? 'Reconnecting… Your seat is saved.' : 'Reconnecting…'}
      </Strip>
    );
  else if (link === 'elsewhere')
    strip = <Strip end={button('Play here', resume)}>You have too many tables open.</Strip>;
  else if (table.status === 'playing' && table.match && !table.invitation?.open) {
    const { observation: o, id } = table.match;
    const slow = table.players.find((p) => p.id === table.claim?.player);
    if (o.me === null)
      strip = table.match.device ? null : <Strip end="Watching">This game is in progress</Strip>;
    else if (claimable && slow) {
      const past = table.claim?.carryOn;
      const held = past ? o.turn.map((s) => o.seats[s]).filter((s) => !s.bot) : [];
      const label = past ? 'Carry on' : o.seats.length === 2 ? 'Claim win' : 'End game';
      strip = (
        <Strip end={button(label, () => act('claim', { match: id }))}>
          {held.length > 1
            ? `${names(held.map((s) => s.name))} are taking a while`
            : `${slow.name} ${
                table.pace
                  ? `hasn't moved in ${UNHURRIED_DAYS} days`
                  : slow.here
                    ? 'has been thinking a while'
                    : 'is away'
              }`}
        </Strip>
      );
    } else if (table.reset) {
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
    } else if (stalled)
      strip = (
        <Strip end="Up to 3 minutes">
          Waiting for a player's device to carry on. Without one the game ends.
        </Strip>
      );
    else if (missing && !table.pace)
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
  const { actor, signIn } = useSession();
  const me = actor.id;
  const { busy, error, run } = useAction();
  const [quitting, setQuitting] = useState<false | 'cancel' | 'forfeit'>(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { match } = table;

  const casual = table.direct && !match?.ranked;
  const alone = !!match?.device;
  const host = useMemo<LiveHost | DirectHost | null>(() => {
    if (!match) return null;
    const fail = (e: Error) => setFailed(explain(e));
    return (alone || (casual && conn.peer)) && me && match.observation.me !== null
      ? directHost(match, conn, me, fail)
      : liveHost(match, fail);
  }, [match?.id, match?.observation.me, attempt, conn, alone || (casual && !!conn.peer)]);
  const wire = host && 'start' in host ? host : null;
  useEffect(() => wire?.start(), [wire]);
  const ready = useSyncExternalStore(wire?.watch ?? quiet, wire?.ready ?? (() => true));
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
  const mayJoin =
    joinsAsGuest(actor, table) ||
    offered(actor, 'table.join', { ...game, casual: !!table.guests }) ||
    (!actor.hidden && !hasAccount(actor) && !!signIn);
  // Read before this table counts as played.
  const intro = useIntro(game, {
    ready: beforePlay(table, game, me, mayJoin),
    begun: seated && !!match && table.mover !== undefined,
    action: 'Got it',
  });
  useEffect(() => {
    if (seated) played(game.slug);
  }, [seated]);

  const act: Props['act'] = (action, body) =>
    void run(async () => {
      await conn.act(action, body);
      if (action === 'leave') navigate(playPath(game.slug, ONLINE));
    });
  const again = !!table.device && planned(actor) && !privy(actor) && !direct;
  const props: Props = {
    again,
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
  const ahead = !!table.invitation?.open;
  // Whoever is invited to a game begun ahead of them answers first.
  const lobby = table.status === 'waiting' || (ahead && !seated);
  const boards = game.manifest.boards.length > 0;
  const note = table.status === 'over' ? afterword(props) : null;
  const two = match?.observation.seats.length === 2;
  const pass = handoff(table, game, me, location.origin);
  // At live tables, wait out a moment's absence.
  const settled = useSettled(!!pass);
  const passing =
    pass && !inChat() && (table.pace || settled) ? <PassAlong handoff={pass} /> : null;

  return (
    <GameLayout
      game={game}
      version={!lobby ? match?.version : undefined}
      scores={boards && !lobby}
      intro={intro}
      primary={
        playing && (
          <BarButton
            icon={ahead ? 'close' : 'flag'}
            label={ahead ? 'Cancel invite' : 'Forfeit'}
            onClick={() => setQuitting(ahead ? 'cancel' : 'forfeit')}
          />
        )
      }
      details={
        <>
          {!lobby && (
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
              {ahead && <Invite table={table} game={game} primary={false} people />}
              <Setup {...props} />
              <Settings {...props} />
              {playing && paced(game.manifest) && match.observation.seats.some((s) => s.bot) && (
                <div className="table-settings options">
                  <SpeedRow />
                </div>
              )}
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
              <Problem>{error}</Problem>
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
      {lobby ? (
        <Waiting {...props} error={error} />
      ) : again && playing ? (
        <div className="table-room">
          <header>
            <h2>Play between devices?</h2>
            <p role="status">{[AGAIN, game.manifest.hasView && HELD].filter(Boolean).join(' ')}</p>
          </header>
          <Upgrade note={offer(table.host === me)} />
          <div className="actions table-buttons">
            <Button kind="primary" onClick={() => choose(true)}>
              Connect directly
            </Button>
            <Button kind="quiet" onClick={() => setQuitting('forfeit')}>
              Forfeit
            </Button>
          </div>
        </div>
      ) : host && match && alone && (!wire || (!ready && table.status === 'over')) ? (
        <div className="table-room">
          <header>
            <h2>{table.status === 'over' ? verdict(host.get()) : 'This game is in progress'}</h2>
            <p role="status">
              {note ??
                (table.status === 'over'
                  ? 'This game was played between devices.'
                  : 'Games played between devices can only be seen by their players.')}
            </p>
          </header>
          <Problem>{error}</Problem>
          {table.status === 'over' && (
            <div className="actions table-buttons">
              <Next {...props} />
              {passing}
            </div>
          )}
        </div>
      ) : host && match ? (
        <>
          <Stage
            src={match.frame}
            title={game.manifest.name}
            host={ready ? host : null}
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
                {ahead && <SendAhead table={table} game={game} />}
                {passing}
                {playing && seated && <Slot name="table.below" props={{ table }} />}
              </>
            }
            hold={(ahead || passesTurns(table, me)) && !inChat()}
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
            <p role="status">
              {table.disputed
                ? "Players' devices disagreed about this game, so it stopped with no result."
                : (note ??
                  (table.device
                    ? 'It stopped before anyone finished, or no device was left to run it.'
                    : 'It was closed before anyone finished.'))}
            </p>
          </header>
          <Problem>{error}</Problem>
          <div className="actions table-buttons">
            <Next {...props} />
          </div>
        </div>
      )}
      {quitting === 'cancel' && playing && ahead && (
        <Dialog title="Cancel this invite?" onClose={() => setQuitting(false)}>
          <p className="table-note">The link stops working and this game is discarded.</p>
          <div className="actions table-confirm">
            <Button onClick={() => setQuitting(false)}>Keep it</Button>
            <Button
              kind="primary"
              onClick={() => {
                setQuitting(false);
                act('leave');
              }}
            >
              Cancel invite
            </Button>
          </div>
        </Dialog>
      )}
      {quitting === 'forfeit' && playing && !ahead && (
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
  /** Asks to take part in matches devices run even with direct connections off. */
  need: (on: boolean) => void;
  conn: Connection;
  direct: boolean;
  choose: (on: boolean) => void;
}

function WithGame(props: Wired & { table: Table; link: Link }) {
  const { game: slug, version } = props.table;
  const path = `/games/${encodeURIComponent(slug)}`;
  const game = useLoad(`${path}@${version}`, () => api<GameDetail>(path), { keep: true });
  const { need } = props;
  const live = game.status === 'ready' && isVersus(game.data.manifest);
  useEffect(() => need(live), [need, live]);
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
  // The choice belongs to the standing it was made in, since a plan may change meanwhile.
  const standing = planned(actor) ? (privy(actor) ? 'paid' : 'free') : '';
  const [choice, choose] = useState(() => ({ standing, on: connects(actor) }));
  const direct = choice.standing === standing ? choice.on : connects(actor);
  const able = !!actor.id && !actor.terms;
  // Under plans every device takes part, through Zolvery when it can't or won't connect directly.
  const shield = planned(actor) && privy(actor) && !direct;
  // Real-time tables run between devices even without plans.
  const [always, setAlways] = useState(false);
  const peer = planned(actor)
    ? able && (direct || shield)
    : always
      ? able
      : direct && able && canConnect();
  const via = shield
    ? 'shield'
    : planned(actor)
      ? canConnect()
        ? undefined
        : 'relay'
      : always && !(direct && canConnect())
        ? 'relay'
        : undefined;
  useEffect(() => {
    const c = connect(params.id, peer ? newPeerId() : undefined, via);
    setConn(c);
    return () => {
      c.close();
      setConn(null);
    };
  }, [params.id, actor.id]);
  useEffect(() => conn?.setPeer(peer ? newPeerId() : undefined, via), [conn, peer, via]);
  return conn ? (
    <Connected
      conn={conn}
      direct={direct}
      need={setAlways}
      choose={(on) => {
        setDirect(on);
        choose({ standing, on });
      }}
    />
  ) : (
    <Page back={BACK}>
      <Spinner />
    </Page>
  );
}

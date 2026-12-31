import { useState } from 'react';
import {
  type Actor,
  ALLOWANCES,
  billingOn,
  botName,
  botsFor,
  can,
  ENTITLEMENTS,
  type GameSummary,
  hasAccount,
  needsPlan,
  type OpenAsGuest,
  offered,
  PLAN_NAMES,
  profilePath,
  signInPath,
  type Table,
  type TableSummary,
  tablePath,
  UNHURRIED_DAYS,
} from 'zolvery/platform';
import { allowsDirect, hasTables, type Manifest, ranks, tableMinimum } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import type { GameSlot, Slots } from '../app/features';
import { names } from '../app/format';
import { recall, remember } from '../app/memory';
import { Slot, unlisted } from '../app/registry';
import { Link, navigate } from '../app/router';
import type { LobbyProps, LobbySource } from '../app/sources';
import {
  Avatar,
  Button,
  Detail,
  GameIcon,
  Problem,
  Row,
  Rows,
  Section,
  SwitchRow,
} from '../app/ui';
import { GuestJoin } from '../guest';
import { canPractice, levelName, players, playPath } from '../play/model';
import { Invitations } from './invites';
import { polled } from './polled';

export const ONLINE = 'online';

/** How many people a table seats. */
export const seats = (m: Manifest) =>
  players({ seats: { min: tableMinimum(m), max: m.seats.max } });

/** What the Ranked switch means at a table. */
export const rankedHint = (m: Manifest, casual: boolean) =>
  casual
    ? `Just for fun${m.hasBot ? ', with computer players if you like' : ''}.`
    : 'Results count on the leaderboard.';

/** How long a turn may wait at an unhurried table. */
export const UNHURRIED = `Up to ${UNHURRIED_DAYS} days a turn`;

/** Chooses between playing now and playing over days. */
export const PaceRow = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <SwitchRow
    label="Take your time"
    hint={
      on
        ? `Play whenever it suits you, with up to ${UNHURRIED_DAYS} days for each turn.`
        : 'Everyone plays together right now.'
    }
    on={on}
    onChange={(v) => {
      remember('table.unhurried', v);
      onChange(v);
    }}
  />
);

/** Whether the actor runs this table. */
export const hostsTable = (actor: Actor, t: Table) =>
  can(actor, 'table.host', { ownerId: t.host, casual: t.casual, unhurried: !!t.pace });

/** Bots at the table now, or those that will join the next match. */
function botsAt(table: Table, joining: boolean): string[] {
  if (table.status === 'playing')
    return table.match?.observation.seats.filter((s) => s.bot).map((s) => s.name) ?? [];
  // Someone about to join sees the seat they would take.
  const n = botsFor(table.players.length + (joining ? 1 : 0), table.bots);
  return Array.from({ length: n }, (_, i) => botName(i + 1, n));
}

export function PlayerList({
  table,
  me,
  changed,
}: {
  table: Table;
  me: string | null;
  changed: () => void;
}) {
  const { actor } = useSession();
  const together = table.players.some((p) => p.id === me);
  const hosts = hostsTable(actor, table);
  // Being away is expected where turns take days.
  const away = (p: Table['players'][number]) => !table.pace && !p.here && p.id !== me;
  const status = (p: Table['players'][number]) => {
    if (table.status !== 'waiting' && p.ready) return 'Ready';
    if (away(p)) return 'Away';
    if (table.status === 'waiting' && p.id === table.host) return 'Host';
    return '';
  };
  return (
    <ul className="table-players" aria-label="Players">
      {table.players.map((p) => (
        <li key={p.id} data-away={away(p) || undefined}>
          <Avatar name={p.name} />
          <Link to={profilePath(p.id)}>{p.id === me ? 'You' : p.name}</Link>
          <span>{[p.guest && 'Guest', status(p)].filter(Boolean).join(' · ')}</span>
          {p.id !== me && (
            <Slot
              name="table.player"
              props={{
                player: { id: p.id, name: p.name },
                together,
                playing: table.status === 'playing',
                changed,
                ...(hosts && p.guest
                  ? {
                      remove: () =>
                        api(`/tables/${encodeURIComponent(table.id)}/remove`, { player: p.id }),
                    }
                  : {}),
              }}
            />
          )}
        </li>
      ))}
      {botsAt(table, !together && table.status === 'waiting').map((b) => (
        <li key={b} data-bot>
          <Avatar name={b} />
          <span className="table-name">{b}</span>
          <span className="table-sent">
            {table.bots ? levelName(table.bots.strength) : 'Computer'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TableRows({
  tables,
  games,
  here,
}: {
  tables: TableSummary[];
  games: GameSummary[];
  /** True on the game's own page. */
  here?: boolean;
}) {
  return (
    <Rows>
      {tables.map((t) => {
        const g = games.find((x) => x.slug === t.game);
        if (!g) return null;
        const who = t.others.length ? `With ${names(t.others)}` : 'No one else yet';
        const waiting = t.pace && t.others.length ? 'Their turn' : 'In progress';
        return (
          <Row
            key={t.id}
            to={tablePath(t.id)}
            icon={here ? undefined : <GameIcon src={g.icon} name={g.manifest.name} />}
            title={here ? who : g.manifest.name}
            detail={here ? undefined : who}
            status={t.myTurn ? 'Your turn' : t.status === 'waiting' ? 'Waiting' : waiting}
            strong={t.myTurn}
          />
        );
      })}
    </Rows>
  );
}

/** The signed-in player's waiting and playing tables. */
export const myTables = polled<TableSummary>('/tables');

function Mine({ games, title, here }: { games: GameSummary[]; title: string; here?: boolean }) {
  const shown = myTables
    .use(useSession().actor.id)
    .filter((t) => games.some((g) => g.slug === t.game))
    .sort((a, b) => +b.myTurn - +a.myTurn);
  if (!shown.length) return null;
  return (
    <Section title={title}>
      <TableRows tables={shown} games={games} here={here} />
    </Section>
  );
}

/** Tables to return to, on the home page. */
export function HomeTables({ games }: Slots['home.sections']) {
  const { actor } = useSession();
  const more = useLoad(actor.id ?? '', async () => (actor.id ? unlisted(actor.id) : []));
  if (!actor.id) return null;
  const all = more.status === 'ready' && more.data.length ? [...games, ...more.data] : games;
  return (
    <>
      <Invitations games={all} />
      <Mine key={actor.id} games={all} title="Your tables" />
    </>
  );
}

/** Whether this device connects directly to other players at casual tables. */
export const wantsDirect = () => recall<boolean>('table.direct') !== false;
export const setDirect = (on: boolean) => remember('table.direct', on);

/** Whether plans decide who may keep casual play on Zolvery. */
export const planned = (actor: Actor) => billingOn(actor);
/** Whether this player may keep their connection and tables on Zolvery. */
export const privy = (actor: Actor) => can(actor, 'table.private');
/** Whether a player who turned direct play off must agree again before it is used. */
export const asksAgain = (actor: Actor) => planned(actor) && !privy(actor) && !wantsDirect();
/** Whether this device connects directly, given the player's plan. */
export const connects = (actor: Actor) =>
  !planned(actor)
    ? wantsDirect()
    : privy(actor)
      ? recall<boolean>('table.direct') === true
      : wantsDirect();

const PRO = `Zolvery ${PLAN_NAMES[ENTITLEMENTS['table.private']]}`;
/** What a plan offers someone hosting or joining a table between devices. */
export const offer = (hosting: boolean) =>
  hosting ? `Private tables come with ${PRO}.` : `With ${PRO}, you can hide your IP address.`;
export const MORE_GAMES = `With ${PRO}, you can start ${ALLOWANCES.tableMatches.paid} a day.`;

/** Offers the plan that keeps casual play on Zolvery. */
export const Upgrade = ({ note }: { note: string }) => (
  <p className="hint table-privacy table-upgrade">
    <Slot name="upgrade" props={{ action: 'table.private', note }} />
  </p>
);

export const AGAIN =
  'You turned direct connections off earlier. This game is played between devices, so other players at the table can see your IP address.';

export const HELD =
  "One player's device runs the game and holds everything hidden in it, such as cards or roles, so play with people you trust.";

/** What joining a casual table with direct play shares. */
export function DirectNote({
  manifest,
  connects = true,
  hosting = false,
  alone = false,
}: {
  manifest: Manifest;
  /** Whether this device will connect directly. */
  connects?: boolean;
  /** Whether the reader is about to open the table. */
  hosting?: boolean;
  /** Whether devices run the game alone, as free tables do under plans. */
  alone?: boolean;
}) {
  const { actor } = useSession();
  if (!allowsDirect(manifest) || (!connects && !manifest.hasView)) return null;
  const parts = [
    connects &&
      "This game connects players' devices directly, so other players at the table can see your IP address.",
    manifest.hasView && HELD,
    hosting && !alone && 'You can turn this off at the table.',
  ];
  return (
    <p className="hint table-privacy">
      {parts.filter(Boolean).join(' ')}{' '}
      {alone && needsPlan(actor, 'table.private') && (
        <>
          <Slot name="upgrade" props={{ action: 'table.private', note: offer(hosting) }} />{' '}
        </>
      )}
      <Link to="/privacy">Learn more</Link>
    </p>
  );
}

/** Invitations and tables of one game, on its setup screen. */
export function GameTables({ game }: GameSlot) {
  const { actor } = useSession();
  if (!actor.id || !hasTables(game.manifest)) return null;
  return (
    <>
      <Invitations games={[game]} />
      <Mine key={actor.id} games={[game]} title="Your tables" here />
    </>
  );
}

/** Opens a table from a game's setup screen. */
function Lobby({ game, setup, settings, primary }: LobbyProps) {
  const { actor, signIn } = useSession();
  const { busy, error, run } = useAction();
  const ranked = ranks(game.manifest, 'online');
  const [kind, setKind] = useState<'casual' | 'ranked'>(() =>
    recall<string>('table.kind') === 'ranked' ? 'ranked' : 'casual',
  );
  // Without an account, only casual tables where turns take days.
  const guest = !hasAccount(actor);
  const casual = guest || !ranked || kind === 'casual';
  const [slow, setUnhurried] = useState(() => recall<boolean>('table.unhurried') === true);
  const unhurried = guest || slow;
  const can = offered(actor, 'table.open', { ...game, casual, unhurried });
  const back = playPath(game.slug, ONLINE);
  const button = primary ? 'primary' : 'secondary';
  const free = planned(actor) && !privy(actor);
  const between = free && casual && !unhurried && allowsDirect(game.manifest);
  const [again, setAgain] = useState(() => asksAgain(actor));
  const open = () =>
    run(async () => {
      if (between && again) {
        setDirect(true);
        setAgain(false);
      }
      const t = await api<Table>('/tables', {
        game: game.slug,
        settings: setup.settings,
        casual,
        pace: unhurried ? 'unhurried' : 'live',
      });
      navigate(tablePath(t.id));
    });
  return (
    <>
      <p className="muted">
        {seats(game.manifest)}, each on their own device. Open a table and send the link.
        {casual && game.manifest.hasBot && !canPractice(game)
          ? ' Computer players can fill empty seats.'
          : ''}
      </p>
      {guest && !actor.hidden && (!actor.id || can) ? (
        <>
          <div className="options">
            {settings}
            <Detail label="Pace">{UNHURRIED}</Detail>
          </div>
          {can ? (
            <Button kind={button} disabled={busy} onClick={open}>
              Open a table
            </Button>
          ) : (
            <GuestJoin
              compact
              kind={button}
              path="/tables/guest"
              back={back}
              action="Open a table"
              confirm="Open table"
              doing="opening a table"
              more={{ game: game.slug, settings: setup.settings } satisfies Partial<OpenAsGuest>}
              then={(t: Table) => navigate(tablePath(t.id))}
            />
          )}
          {signIn && (
            <p className="hint table-guest">
              <Link className="text-link" to={signInPath(back)}>
                {actor.guest ? 'Create an account' : 'Sign in'}
              </Link>{' '}
              to host live{ranked ? ' or ranked' : ''} games.
            </p>
          )}
        </>
      ) : can ? (
        <>
          <div className="options">
            {settings}
            <PaceRow on={unhurried} onChange={setUnhurried} />
            {ranked && (
              <SwitchRow
                label="Ranked"
                hint={rankedHint(game.manifest, casual)}
                on={!casual}
                onChange={(on) => {
                  const k = on ? 'ranked' : 'casual';
                  setKind(k);
                  remember('table.kind', k);
                }}
              />
            )}
          </div>
          {between && again && <p className="hint">{AGAIN}</p>}
          <Button kind={button} disabled={busy} onClick={open}>
            {between && again ? 'Open a table and connect directly' : 'Open a table'}
          </Button>
        </>
      ) : actor.hidden ? (
        <p>Online tables are off while your account is hidden.</p>
      ) : (
        <p>Sign-in isn't available right now.</p>
      )}
      <Problem>{error}</Problem>
      {can &&
        casual &&
        !unhurried &&
        (planned(actor) ? (
          free && <DirectNote manifest={game.manifest} hosting alone />
        ) : (
          <DirectNote manifest={game.manifest} connects={wantsDirect()} hosting />
        ))}
    </>
  );
}

export const online: LobbySource = {
  id: ONLINE,
  label: 'Multiplayer',
  about: 'Invite friends online',
  ranks: 'online',
  offers: (game) => !game.hidden && hasTables(game.manifest),
  lobby: Lobby,
};

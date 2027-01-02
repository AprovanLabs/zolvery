import { type ReactNode, useState } from 'react';
import {
  type Actor,
  billingOn,
  can,
  type GameSummary,
  hasAccount,
  needsPlan,
  type OpenAsGuest,
  type OpenTable,
  offered,
  type Perk,
  playerCount,
  playersOf,
  signInPath,
  type Table,
  type TablePace,
  type TableSummary,
  tablePath,
  UNHURRIED_DAYS,
  upgradeFor,
  upgradeLimit,
  upgradeName,
} from 'zolvery/platform';
import {
  hasTables,
  isVersus,
  type Manifest,
  ranks,
  seatCounts,
  tableMinimum,
} from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, useApi, useLoad, useSession } from '../app/api';
import type { GameSlot, Slots } from '../app/features';
import { names } from '../app/format';
import { host } from '../app/host';
import { recall, remember } from '../app/memory';
import { Slot, unlisted } from '../app/registry';
import { Link, navigate } from '../app/router';
import type { LobbyProps, LobbySource } from '../app/sources';
import {
  Avatar,
  Button,
  ButtonLink,
  Cards,
  Detail,
  GameIcon,
  Icon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  Rows,
  Section,
  SelectRow,
  SwitchRow,
  WayOut,
} from '../app/ui';
import { GuestJoin } from '../guest';
import { type Ending, EndMenu } from '../play/ending';
import { BACK } from '../play/layout';
import { canPractice, playPath, SETUP } from '../play/model';
import { path } from './connection';
import { exitOf } from './exit';
import { Invitations, inviteTo, loadInbox, useInbox, useInvitee } from './invites';
import { polled } from './polled';

export const ONLINE = 'online';

/** How many people a table seats. */
export const seats = (m: Manifest) => playerCount(tableMinimum(m), playersOf(m).max);

/** What the Ranked switch means at a table. */
export const rankedHint = (m: Manifest, casual: boolean) =>
  casual
    ? `Just for fun${m.hasBot ? ', with computer players if you like' : ''}.`
    : 'Results count on the leaderboard.';

/** Says that a table is turn-based. */
export const PACED = `Turn-based · ${UNHURRIED_DAYS} days a move`;

export const PACES = [
  {
    value: 'live',
    label: 'Live',
    about: 'Everyone plays together at the same time.',
    icon: 'bolt',
  },
  {
    value: 'unhurried',
    label: 'Turn-based',
    about: `Play whenever you like. Up to ${UNHURRIED_DAYS} days a turn.`,
    icon: 'hourglass',
  },
] as const;

/** Says that a table is turn-based where that can't be changed. */
export const PaceDetail = () => (
  <Detail label="Pace">
    <span className="table-pace">
      <Icon name="hourglass" size={14} />
      {PACED}
    </span>
  </Detail>
);

/** Chooses between playing now and taking turns over days. Without `onChange`, only the second is open. */
export const PaceChoice = ({ on, onChange }: { on: boolean; onChange?: (on: boolean) => void }) => (
  <Cards<TablePace>
    label="When to play"
    value={on ? 'unhurried' : 'live'}
    options={onChange ? PACES : PACES.slice(1)}
    onChange={
      onChange &&
      ((v) => {
        if ((v === 'unhurried') === on) return;
        remember('table.unhurried', v === 'unhurried');
        onChange(v === 'unhurried');
      })
    }
  />
);

/** How many people an invitation is for. */
export function SizeRow({
  manifest,
  value,
  least = 0,
  onChange,
}: {
  manifest: Manifest;
  value: number;
  least?: number;
  onChange: (n: number) => void;
}) {
  const low = Math.max(tableMinimum(manifest), least);
  const high = manifest.seats.max;
  if (tableMinimum(manifest) >= high || low >= high) return null;
  return (
    <SelectRow
      label="Players"
      value={value}
      options={seatCounts(manifest)
        .filter((n) => n >= low)
        .map((n) => ({ value: n, label: String(n) }))}
      onChange={onChange}
    />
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
  const { actor } = useSession();
  // Inside a chat, the table's page tells the chat how a game ended.
  const ends = !host.talk && can(actor, 'table.leave', { casual: true });
  return (
    <Rows>
      {tables.map((t) => {
        const g = games.find((x) => x.slug === t.game);
        if (!g) return null;
        const who = t.others.length ? `With ${names(t.others)}` : 'No one else yet';
        const waiting = !t.pace ? 'In progress' : t.others.length ? 'Their turn' : 'Waiting';
        return (
          <Row
            key={t.id}
            to={tablePath(t.id)}
            icon={here ? undefined : <GameIcon src={g.icon} name={g.manifest.name} />}
            title={here ? who : g.manifest.name}
            detail={here ? undefined : who}
            status={t.myTurn ? 'Your turn' : t.status === 'waiting' ? 'Waiting' : waiting}
            strong={t.myTurn}
            actions={
              ends && (
                <EndMenu
                  of={`${g.manifest.name} table`}
                  title={g.manifest.name}
                  to={tablePath(t.id)}
                  open={t.status === 'waiting' ? 'Open table' : 'Continue'}
                  end={() => tableEnding(t.id, g.manifest, actor.id)}
                />
              )
            }
          />
        );
      })}
    </Rows>
  );
}

/** The signed-in player's waiting and playing tables. */
export const myTables = polled<TableSummary>('/tables');

/** Takes a table off that list at once. */
export function forgetTable(id: string) {
  const { who, list } = myTables.get();
  myTables.publish(
    who,
    list.filter((t) => t.id !== id),
  );
}

const stale = (e: unknown) => e instanceof ApiFailure && [403, 404, 409, 410].includes(e.status);

/** How to walk away from a listed table, as its page would offer now. */
async function tableEnding(id: string, m: Manifest, me: string | null): Promise<Ending | null> {
  const fresh = (e: unknown) => {
    if (stale(e)) myTables.refresh();
    throw e;
  };
  const exit = exitOf(await api<Table>(path(id)).catch(fresh), m, me);
  if (!exit) {
    myTables.refresh();
    return null;
  }
  const { label, icon, ask, action, body = {} } = exit;
  return {
    label,
    icon,
    ask,
    async run() {
      await api(`${path(id)}/${action}`, body).catch(fresh);
      forgetTable(id);
    },
  };
}

function Mine({
  games,
  title,
  here,
  after,
}: {
  games: GameSummary[];
  title: string;
  here?: boolean;
  after?: ReactNode;
}) {
  const shown = myTables
    .use(useSession().actor.id)
    .filter((t) => games.some((g) => g.slug === t.game))
    .sort((a, b) => +b.myTurn - +a.myTurn);
  if (!shown.length) return null;
  return (
    <Section title={title}>
      <TableRows tables={shown} games={games} here={here} />
      {after}
    </Section>
  );
}

/** The catalog with the games outside it that this player may open. */
function useAllGames(games: GameSummary[]) {
  const { actor } = useSession();
  const more = useLoad(actor.id ?? '', async () => (actor.id ? unlisted(actor.id) : []), {
    renew: 0,
  });
  return more.status === 'ready' && more.data.length ? [...games, ...more.data] : games;
}

/** Tables to return to, on the home page. */
export function HomeTables({ games }: Slots['home.sections']) {
  const { actor } = useSession();
  const all = useAllGames(games);
  const any = myTables.use(actor.id).some((t) => all.some((g) => g.slug === t.game));
  if (!actor.id) return null;
  const beside = <Slot name="tables.beside" props={{}} />;
  return (
    <>
      <Invitations games={all} after={!any && beside} />
      <Mine key={actor.id} games={all} title="Your tables" after={beside} />
    </>
  );
}

function AllTables({ games }: { games: GameSummary[] }) {
  const { actor } = useSession();
  const all = useAllGames(games);
  const known = (slug: string) => all.some((g) => g.slug === slug);
  const tables = myTables.use(actor.id).filter((t) => known(t.game));
  const invited = useInbox().some((i) => known(i.game));
  const mine = tables.filter((t) => t.myTurn);
  const rest = tables.filter((t) => !t.myTurn);
  const more = <Slot name="tables.more" props={{ games }} />;
  if (!tables.length && !invited)
    return (
      <>
        <Notice title="No games waiting" action={<WayOut />}>
          Invite a friend to a game, and it shows up here when it's your turn.
        </Notice>
        <div className="column tables-more">{more}</div>
      </>
    );
  const beside = <Slot name="tables.beside" props={{}} />;
  return (
    <main className="column">
      {mine.length > 0 && (
        <Section title="Your turn">
          <TableRows tables={mine} games={all} />
          {beside}
        </Section>
      )}
      <Invitations games={all} after={!mine.length && beside} />
      {rest.length > 0 && (
        <Section title="Other games">
          <TableRows tables={rest} games={all} />
          {!mine.length && !invited && beside}
        </Section>
      )}
      {more}
    </main>
  );
}

/** Every table this player is at, those waiting on them first. */
export function TablesPage() {
  const { actor } = useSession();
  const games = useApi<GameSummary[]>('/games');
  // The first answer decides whether the page is empty.
  const first = useLoad(actor.id ?? '', async () => {
    if (!actor.id) return;
    const [tables, invites] = await Promise.all([myTables.load(actor.id), loadInbox(actor.id)]);
    return [tables, invites];
  });
  return (
    <Page narrow title="Your games" back={BACK}>
      <Load of={games}>{(list) => <Load of={first}>{() => <AllTables games={list} />}</Load>}</Load>
    </Page>
  );
}

/** Whether this device connects directly to other players at casual tables. */
export const wantsDirect = () => recall<boolean>('table.direct') !== false;
export const setDirect = (on: boolean) => remember('table.direct', on);

/** Whether plans decide who may keep casual play on Zolvery. */
export const planned = (actor: Actor) => billingOn(actor, 'table.private');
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

/** What a plan offers someone hosting or joining a table between devices. */
export const offer = (actor: Actor, hosting: boolean, hides = false) => {
  const plan = upgradeName(actor, 'table.private');
  return !hosting
    ? `With ${plan}, you can hide your IP address.`
    : hides
      ? `With ${plan}, Zolvery runs the game and keeps what's hidden private.`
      : `Private tables come with ${plan}.`;
};

/** Offers the plan that keeps casual play on Zolvery, or gives more of `action`. */
export const Upgrade = ({ note, action = 'table.private' }: { note: string; action?: Perk }) => (
  <p className="hint table-privacy table-upgrade">
    <Slot name="upgrade" props={{ action, note }} />
  </p>
);

/** Offers more server-run table matches to someone who has none left today. */
export function MoreGames() {
  const { actor } = useSession();
  if (!upgradeFor(actor, 'tableMatches')) return null;
  const n = upgradeLimit(actor, 'tableMatches', 'tableMatches');
  const plan = upgradeName(actor, 'tableMatches');
  return (
    <Upgrade
      action="tableMatches"
      note={
        n === null
          ? `With ${plan}, there's no daily limit.`
          : `With ${plan}, you can start ${n} a day.`
      }
    />
  );
}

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
  if (!connects && !manifest.hasView) return null;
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
          <Slot
            name="upgrade"
            props={{ action: 'table.private', note: offer(actor, hosting, manifest.hasView) }}
          />{' '}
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
function Lobby({ game, setup, settings, primary, ...slot }: LobbyProps) {
  const { actor, signIn } = useSession();
  const { busy, error, run } = useAction();
  const ranked = ranks(game.manifest, 'online');
  const [kind, setKind] = useState<'casual' | 'ranked'>(() =>
    recall<string>('table.kind') === 'ranked' ? 'ranked' : 'casual',
  );
  // Without an account, only casual tables where turns take days.
  const guest = !hasAccount(actor);
  const casual = guest || !!host.chat || !ranked || kind === 'casual';
  const [slow, setUnhurried] = useState(() => recall<boolean>('table.unhurried') === true);
  const live = isVersus(game.manifest);
  const unhurried = !live && (guest || slow || !!host.chat);
  const [size, setSize] = useState(() => tableMinimum(game.manifest));
  const invite = unhurried ? { players: size } : {};
  const { who, loading } = useInvitee();
  const label = who ? (
    <>
      <Icon name="people" />
      <span data-replay="hide">Invite {who.name}</span>
    </>
  ) : !unhurried ? (
    <>
      <Icon name="people" />
      Open a table
    </>
  ) : (
    <>
      <Icon name="chat" />
      {size > 2 ? 'Invite friends' : 'Invite a friend'}
    </>
  );
  const starts =
    size > 2
      ? `${who ? `Invite ${size - 2} more at the table. ` : ''}The game starts as soon as ${size - 1} friends accept.${
          casual && game.manifest.hasBot && !canPractice(game)
            ? ' You can also fill seats with computer players.'
            : ''
        }`
      : `The game starts as soon as ${who ? 'they accept' : 'your friend accepts'}.`;
  const sizing = unhurried && <SizeRow manifest={game.manifest} value={size} onChange={setSize} />;
  const promise = unhurried && !host.chat && <p className="hint table-promise">{starts}</p>;
  const note = !unhurried && (
    <p className="hint table-promise">
      {seats(game.manifest)}, each on their own device.{' '}
      {who ? 'They get an invitation to join you now.' : 'Open a table and send the link.'}
      {casual && game.manifest.hasBot && !canPractice(game)
        ? ' Computer players can fill empty seats.'
        : ''}
    </p>
  );
  const can = offered(actor, 'table.open', { ...game, casual, unhurried });
  const back = playPath(game.slug, ONLINE);
  const button = primary ? 'primary' : 'secondary';
  const free = planned(actor) && !privy(actor);
  const between = free && casual && !unhurried;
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
        ...invite,
        ...(who ? { with: who.id } : {}),
      } satisfies OpenTable);
      if (who) await inviteTo(t.id, who);
      navigate(tablePath(t.id));
    });
  const others = !host.chat && (
    <Slot
      name="setup.lobby"
      props={{ game, pace: !guest && unhurried ? 'unhurried' : 'live', ranked: !casual }}
    />
  );
  return (
    <>
      {live && guest && !actor.hidden && signIn ? (
        <ButtonLink to={signInPath(back)} kind={button}>
          {actor.guest ? 'Create an account to host' : 'Sign in to host'}
        </ButtonLink>
      ) : guest && !live && !actor.hidden && (!actor.id || can) ? (
        <>
          <div className="options">
            {!host.chat && <PaceChoice on />}
            {sizing}
            {settings}
          </div>
          {can ? (
            <Button kind={button} disabled={busy} onClick={open}>
              {label}
            </Button>
          ) : (
            <GuestJoin
              compact
              icon="chat"
              kind={button}
              path="/tables/guest"
              back={back}
              action={size > 2 ? 'Invite friends' : 'Invite a friend'}
              confirm="Continue"
              doing="continuing"
              more={
                {
                  game: game.slug,
                  settings: setup.settings,
                  players: size,
                } satisfies Partial<OpenAsGuest>
              }
              then={(t: Table) => navigate(tablePath(t.id))}
            />
          )}
          {promise}
          {others}
          {signIn && !host.chat && (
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
          {who && (
            <p className="table-with" data-replay="hide">
              <Avatar name={who.name} player={who.id} />
              <span>
                Playing with <b>{who.name}</b>
              </span>
            </p>
          )}
          <div className="options">
            {!host.chat && !live && <PaceChoice on={unhurried} onChange={setUnhurried} />}
            {sizing}
            {settings}
            {ranked && !host.chat && (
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
            {casual && !host.chat && (
              <Slot name="game.preferences" props={{ ...slot, game, mode: SETUP }} />
            )}
          </div>
          {between && again && <p className="hint">{AGAIN}</p>}
          <Button kind={button} disabled={busy || loading} onClick={open}>
            {between && again ? 'Open a table and connect directly' : label}
          </Button>
          {promise || note}
        </>
      ) : actor.hidden ? (
        <p data-replay="hide">Online tables are off while your account is hidden.</p>
      ) : (
        <p>Sign-in isn't available right now.</p>
      )}
      {!can && note}
      <Problem>{error}</Problem>
      {can &&
        casual &&
        !unhurried &&
        (planned(actor) ? (
          free && <DirectNote manifest={game.manifest} hosting={!live} alone />
        ) : (
          <DirectNote manifest={game.manifest} connects={wantsDirect()} hosting />
        ))}
      {!guest && can && others}
    </>
  );
}

export const online: LobbySource = {
  id: ONLINE,
  label: 'Multiplayer',
  ranks: 'online',
  // Tables opened inside a chat wait for days.
  offers: (game) =>
    !game.hidden && hasTables(game.manifest) && !(host.chat && isVersus(game.manifest)),
  lobby: Lobby,
};

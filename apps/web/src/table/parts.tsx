import { useState } from 'react';
import {
  botName,
  botsFor,
  type GameSummary,
  offered,
  profilePath,
  signInPath,
  type Table,
  type TableSummary,
  tablePath,
} from 'zolvery/platform';
import { hasTables, type Manifest, ranks, tableMinimum } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useApi, useSession } from '../app/api';
import type { GameSlot, Slots, TableSetup } from '../app/features';
import { names } from '../app/format';
import { Slot } from '../app/registry';
import { Link, navigate } from '../app/router';
import type { LobbySource } from '../app/sources';
import {
  Avatar,
  Button,
  ButtonLink,
  GameIcon,
  Icon,
  Problem,
  Row,
  Rows,
  Section,
  Tabs,
} from '../app/ui';
import { recall, remember } from '../play/memory';
import { players, playPath } from '../play/model';
import { Invitations } from './invites';

export const ONLINE = 'online';

/** How many people a table seats. */
export const seats = (m: Manifest) =>
  players({ seats: { min: tableMinimum(m), max: m.seats.max } });

export const STRENGTH = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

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
  const together = table.players.some((p) => p.id === me);
  const status = (p: Table['players'][number]) => {
    if (table.status !== 'waiting' && p.ready) return 'Ready';
    if (!p.here && p.id !== me) return 'Away';
    if (table.status === 'waiting' && p.id === table.host) return 'Host';
    return '';
  };
  return (
    <ul className="table-players" aria-label="Players">
      {table.players.map((p) => (
        <li key={p.id} data-away={(!p.here && p.id !== me) || undefined}>
          <Avatar name={p.name} />
          <Link to={profilePath(p.id)}>{p.id === me ? 'You' : p.name}</Link>
          <span>{status(p)}</span>
          {p.id !== me && (
            <Slot
              name="table.player"
              props={{
                player: { id: p.id, name: p.name },
                together,
                playing: table.status === 'playing',
                changed,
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
            {table.bots ? STRENGTH[table.bots.strength] : 'Computer'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TableRows({ tables, games }: { tables: TableSummary[]; games: GameSummary[] }) {
  return (
    <Rows>
      {tables.map((t) => {
        const g = games.find((x) => x.slug === t.game);
        if (!g) return null;
        return (
          <Row
            key={t.id}
            to={tablePath(t.id)}
            icon={<GameIcon src={g.icon} name={g.manifest.name} />}
            title={g.manifest.name}
            detail={t.others.length ? `With ${names(t.others)}` : 'No one else yet'}
            status={t.myTurn ? 'Your turn' : t.status === 'waiting' ? 'Waiting' : 'In progress'}
            strong={t.myTurn}
          />
        );
      })}
    </Rows>
  );
}

function Mine({ games, title }: { games: GameSummary[]; title: string }) {
  const mine = useApi<TableSummary[]>('/tables');
  if (mine.status !== 'ready') return null;
  const shown = mine.data
    .filter((t) => games.some((g) => g.slug === t.game))
    .sort((a, b) => +b.myTurn - +a.myTurn);
  if (!shown.length) return null;
  return (
    <Section title={title}>
      <TableRows tables={shown} games={games} />
    </Section>
  );
}

/** Tables to return to, on the home page. */
export function HomeTables({ games }: Slots['home.sections']) {
  const { actor } = useSession();
  if (!actor.id) return null;
  return (
    <>
      <Invitations games={games} />
      <Mine key={actor.id} games={games} title="Your tables" />
    </>
  );
}

/** Whether this device connects directly to other players at casual tables. */
export const wantsDirect = () => recall<boolean>('table.direct') !== false;
export const setDirect = (on: boolean) => remember('table.direct', on);

export const HELD =
  "One player's device runs the game and holds everything hidden in it, such as cards or roles.";

/** What joining a casual table with direct play shares. */
export function DirectNote({
  manifest,
  connects = true,
  hosting = false,
}: {
  manifest: Manifest;
  /** Whether this device will connect directly. */
  connects?: boolean;
  /** Whether the reader is about to open the table. */
  hosting?: boolean;
}) {
  if (!connects && !manifest.hasView) return null;
  const parts = [
    connects &&
      "This game connects players' devices directly, so other players at the table can see your IP address.",
    manifest.hasView && HELD,
    hosting && "At the table you can have Zolvery's server run it instead.",
  ];
  return (
    <p className="hint table-privacy">
      {parts.filter(Boolean).join(' ')} <Link to="/privacy">Learn more</Link>
    </p>
  );
}

/** The Online mode of a game page. */
function Lobby({ game, setup }: GameSlot & { setup: TableSetup }) {
  const { actor, signIn } = useSession();
  const { busy, error, run } = useAction();
  const ranked = ranks(game.manifest, 'online');
  const [kind, setKind] = useState<'casual' | 'ranked'>(() =>
    recall<string>('table.kind') === 'ranked' ? 'ranked' : 'casual',
  );
  const casual = !ranked || kind === 'casual';
  const can = offered(actor, 'table.join', game);
  const open = () =>
    run(async () => {
      const t = await api<Table>('/tables', {
        game: game.slug,
        settings: setup.settings,
        casual,
      });
      navigate(tablePath(t.id));
    });
  return (
    <div className="table-lobby">
      {actor.id && <Invitations games={[game]} />}
      {actor.id && <Mine games={[game]} title="Your tables" />}
      <div className="table-intro">
        <span className="table-mark">
          <Icon name="people" size={24} />
        </span>
        <h2>Play with friends</h2>
        <p>
          Open a table and send the link. Everyone plays on their own device.
          {!casual && ' Results count on the leaderboard.'}
        </p>
        <small>{seats(game.manifest)}</small>
        {ranked && can && (
          <div className="table-kind">
            <Tabs
              label="Kind of table"
              segmented
              value={kind}
              tabs={[
                { id: 'casual', label: 'Casual' },
                { id: 'ranked', label: 'Ranked' },
              ]}
              onChange={(k) => {
                setKind(k);
                remember('table.kind', k);
              }}
            />
            <small>
              {casual
                ? `Just for fun${game.manifest.hasBot ? ', with bots if you like' : ''}. Doesn't count on the leaderboard.`
                : 'Run by Zolvery. Counts on the leaderboard.'}
            </small>
          </div>
        )}
        {can ? (
          <Button kind="primary" disabled={busy} onClick={open}>
            Open a table
          </Button>
        ) : actor.hidden ? (
          <p>Online tables are off while your account is hidden.</p>
        ) : signIn && !actor.id ? (
          <ButtonLink to={signInPath(playPath(game.slug, ONLINE))}>
            Sign in to play online
          </ButtonLink>
        ) : (
          <p>Sign-in isn't available right now.</p>
        )}
        <Problem>{error}</Problem>
        {can && casual && <DirectNote manifest={game.manifest} connects={wantsDirect()} hosting />}
      </div>
    </div>
  );
}

export const online: LobbySource = {
  id: ONLINE,
  label: 'Online',
  ranks: 'online',
  offers: (game) => !game.hidden && hasTables(game.manifest),
  lobby: Lobby,
};

import {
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
import { Avatar, Button, ButtonLink, GameIcon, Icon, Problem, Row, Rows, Section } from '../app/ui';
import { players, playPath } from '../play/model';

export const ONLINE = 'online';

/** How many people a table seats. */
export const seats = (m: Manifest) =>
  players({ seats: { min: tableMinimum(m), max: m.seats.max } });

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
  return actor.id ? <Mine key={actor.id} games={games} title="Your tables" /> : null;
}

/** The Online mode of a game page. */
function Lobby({ game, setup }: GameSlot & { setup: TableSetup }) {
  const { actor, signIn } = useSession();
  const { busy, error, run } = useAction();
  const open = () =>
    run(async () => {
      const t = await api<Table>('/tables', { game: game.slug, settings: setup.settings });
      navigate(tablePath(t.id));
    });
  return (
    <div className="table-lobby">
      {actor.id && <Mine games={[game]} title="Your tables" />}
      <div className="table-intro">
        <span className="table-mark">
          <Icon name="people" size={24} />
        </span>
        <h2>Play with friends</h2>
        <p>
          Open a table and send the link. Everyone plays on their own device.
          {ranks(game.manifest, 'online') && ' Results count on the leaderboard.'}
        </p>
        <small>{seats(game.manifest)}</small>
        {offered(actor, 'table.join', game) ? (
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

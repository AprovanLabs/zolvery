// Inviting people to a table, and answering invitations.
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  type GameDetail,
  type GameSummary,
  type Partner,
  type Table,
  type TableInvite,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { ago } from '../app/format';
import { Slot } from '../app/registry';
import { navigate, usePath } from '../app/router';
import {
  Avatar,
  Button,
  CopyField,
  GameIcon,
  Icon,
  Problem,
  Row,
  Rows,
  Section,
  TextButton,
} from '../app/ui';
import { path } from './connection';

const POLL_MS = 20_000;
const FEW = 4;

// One shared list of waiting invitations, refreshed while anything shows it.
let inbox: { who: string | null; list: TableInvite[] } = { who: null, list: [] };
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
let users = 0;

const publish = (who: string | null, list: TableInvite[]) => {
  if (inbox.who === who && JSON.stringify(inbox.list) === JSON.stringify(list)) return;
  inbox = { who, list };
  for (const l of listeners) l();
};
async function load(who: string) {
  if (document.hidden) return;
  try {
    publish(who, await api<TableInvite[]>('/table-invites'));
  } catch {}
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function watch(who: string) {
  if (users++ === 0) {
    const again = () => void load(who);
    const timer = setInterval(again, POLL_MS);
    document.addEventListener('visibilitychange', again);
    stop = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }
  void load(who);
  return () => {
    if (--users === 0) stop?.();
  };
}

function useInbox(): TableInvite[] {
  const { actor, offline } = useSession();
  const who = offline || actor.hidden ? null : actor.id;
  const now = useSyncExternalStore(subscribe, () => inbox);
  useEffect(() => (who ? watch(who) : undefined), [who]);
  return who && now.who === who ? now.list : [];
}

async function decline(i: TableInvite) {
  await api(`/table-invites/${encodeURIComponent(i.table)}/decline`, {});
  publish(
    inbox.who,
    inbox.list.filter((x) => x.table !== i.table),
  );
}

/** Invitations waiting for this player. */
export function Invitations({ games }: { games: GameSummary[] }) {
  const list = useInbox().filter((i) => games.some((g) => g.slug === i.game));
  const { busy, error, run } = useAction();
  if (!list.length) return null;
  return (
    <Section title="Invitations">
      <Rows>
        {list.map((i) => (
          <Row
            key={i.table}
            to={tablePath(i.table)}
            icon={
              <GameIcon src={games.find((g) => g.slug === i.game)?.icon ?? null} name={i.title} />
            }
            title={`${i.from.name} invited you`}
            detail={`${i.title} · ${ago(i.at)}`}
            actions={
              <>
                <Slot
                  name="table.player"
                  props={{
                    player: i.from,
                    together: false,
                    playing: false,
                    changed: () => inbox.who && void load(inbox.who),
                  }}
                />
                <Button
                  kind="quiet"
                  disabled={busy}
                  aria-label={`Decline ${i.from.name}'s invitation`}
                  onClick={() => run(() => decline(i))}
                >
                  Decline
                </Button>
              </>
            }
          />
        ))}
      </Rows>
      <Problem>{error}</Problem>
    </Section>
  );
}

const hidden = new Set<string>();

/** A passing notice of a new invitation on other pages. */
export function InviteNotice() {
  const list = useInbox();
  const here = usePath();
  const [, hide] = useState(0);
  if (here === '/' || here.startsWith('/table/') || here.startsWith('/embed/')) return null;
  const i = list.find((x) => !hidden.has(`${x.table}:${x.at}`));
  if (!i) return null;
  const close = () => {
    hidden.add(`${i.table}:${i.at}`);
    hide((n) => n + 1);
  };
  return (
    <aside className="table-toast" aria-label="Invitation">
      <Avatar name={i.from.name} />
      <p role="status">
        <b>{i.from.name}</b> invited you to play {i.title}
      </p>
      <Button
        kind="primary"
        onClick={() => {
          close();
          navigate(tablePath(i.table));
        }}
      >
        View
      </Button>
      <Button kind="quiet" className="bar-btn" aria-label="Dismiss invitation" onClick={close}>
        <Icon name="close" />
      </Button>
    </aside>
  );
}

function Partners({ table, title }: { table: Table; title: string }) {
  const seated = table.players.map((p) => p.id).join();
  const url = path(table.id);
  const loaded = useLoad(`${url}:${seated}`, () => api<Partner[]>(`${url}/partners`), {
    keep: true,
  });
  const [sent, setSent] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const { busy, error, run } = useAction();
  if (loaded.status !== 'ready' || !loaded.data.length) return null;
  const list = loaded.data.filter((p) => !table.players.some((x) => x.id === p.id));
  if (!list.length) return null;
  return (
    <section className="table-partners">
      <h3 className="section-title">{title}</h3>
      <ul className="table-players" aria-label={title}>
        {(all ? list : list.slice(0, FEW)).map((p) => (
          <li key={p.id}>
            <Avatar name={p.name} />
            <span className="table-name">{p.name}</span>
            {p.invited || sent.includes(p.id) ? (
              <span className="table-sent">
                <Icon name="check" size={14} /> Invited
              </span>
            ) : (
              <Button
                className="table-small"
                disabled={busy}
                aria-label={`Invite ${p.name}`}
                onClick={() =>
                  run(async () => {
                    await api(`${url}/invite`, { player: p.id });
                    setSent((s) => [...s, p.id]);
                  })
                }
              >
                Invite
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!all && list.length > FEW && (
        <TextButton onClick={() => setAll(true)}>Show {list.length - FEW} more</TextButton>
      )}
      <Problem>{error}</Problem>
    </section>
  );
}

/** Ways to bring someone to this table. */
export function Invite({
  table,
  game,
  primary,
}: {
  table: Table;
  game: GameDetail;
  primary: boolean;
}) {
  const { name } = game.manifest;
  return (
    <div className="table-invite">
      {game.private ? (
        <Slot name="game.share" props={{ game, table: table.id, primary }} />
      ) : (
        <CopyField
          label="Invite link"
          value={location.origin + tablePath(table.id)}
          primary={primary}
          share={{
            label: 'Share invite',
            title: `Play ${name} with me`,
            text: `Join my ${name} table on Zolvery`,
          }}
        />
      )}
      <Partners
        table={table}
        title={game.private ? 'People you can invite' : "People you've played with"}
      />
    </div>
  );
}

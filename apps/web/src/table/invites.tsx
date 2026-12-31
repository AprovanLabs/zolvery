// Inviting people to a table, and answering invitations.
import { type ReactNode, useState } from 'react';
import {
  type GameDetail,
  type GameSummary,
  type Partner,
  sharePath,
  type Table,
  type TableInvite,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { ago } from '../app/format';
import { host } from '../app/host';
import { recall, remember } from '../app/memory';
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
  ShareButton,
  TextButton,
} from '../app/ui';
import { path } from './connection';
import { invitation } from './handoff';
import { polled } from './polled';

const FEW = 4;
const inbox = polled<TableInvite>('/table-invites');

function useInbox(): TableInvite[] {
  const { actor, offline } = useSession();
  return inbox.use(offline || actor.hidden ? null : actor.id);
}

async function decline(i: TableInvite) {
  await api(`/table-invites/${encodeURIComponent(i.table)}/decline`, {});
  const { who, list } = inbox.get();
  inbox.publish(
    who,
    list.filter((x) => x.table !== i.table),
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
                    changed: inbox.refresh,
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
      <Avatar name={i.from.name} player={i.from.id} />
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
            <Avatar name={p.name} player={p.id} />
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

type Delivery = 'sent' | 'copied';
const SENT = 'table.sent';
/** Invitations sent from this device lately, newest last. */
const delivered = (): [string, Delivery][] => {
  const all = recall<[string, Delivery][]>(SENT);
  return Array.isArray(all) ? all : [];
};
function useDelivery(id: string): [Delivery | null, (how: Delivery) => void] {
  const [how, set] = useState<Delivery | null>(
    () => delivered().find(([t]) => t === id)?.[1] ?? null,
  );
  return [
    how,
    (next) => {
      remember(SENT, [...delivered().filter(([t]) => t !== id), [id, next]].slice(-20));
      set(next);
    },
  ];
}

/** The one action that sends an invitation to a chat. */
function SendInvite({
  table,
  game,
  primary,
  again,
  label = 'Send invite',
  onSent,
}: {
  table: Table;
  game: GameDetail;
  primary: boolean;
  again: boolean;
  label?: string;
  onSent: (how: Delivery) => void;
}) {
  const sheet = host.sheet();
  return (
    <ShareButton
      of={invitation(table, game, location.origin)}
      kind={primary && !again ? 'primary' : 'secondary'}
      icon={sheet ? 'chat' : 'copy'}
      onSent={onSent}
    >
      {sheet ? (again ? 'Send again' : label) : again ? 'Copy again' : 'Copy invite'}
    </ShareButton>
  );
}

/** Opens Messages on desktops that have it. */
function InMessages({
  table,
  game,
  onSent,
}: {
  table: Table;
  game: GameDetail;
  onSent: () => void;
}) {
  const to = host.sheet() ? null : host.message?.(invitation(table, game, location.origin));
  if (!to) return null;
  return (
    <a className="btn btn-secondary" href={to} onClick={onSent}>
      <Icon name="chat" />
      Messages
    </a>
  );
}

const said = (how: Delivery) =>
  how === 'copied' ? 'Invite copied. Paste it in any chat.' : 'Invite sent.';

/** Whether the app around this page sends invitations and moves itself. */
export const inChat = () => !!host.chat;

/** Under the board while the host plays ahead of whoever they invite. */
export function SendAhead({ table, game }: { table: Table; game: GameDetail }) {
  const [how, deliver] = useDelivery(table.id);
  const o = table.match?.observation;
  if (!o || o.me === null || host.chat) return null;
  const mine = o.turn.includes(o.me);
  const moved = o.seq > 0;
  const together = o.turn.length > 1;
  const title = how
    ? how === 'copied'
      ? 'Invite copied'
      : 'Invite sent'
    : mine
      ? moved && !together
        ? 'Finish your turn'
        : 'Make the first move'
      : 'Now invite a friend';
  const note = how
    ? how === 'copied'
      ? 'Paste it in any chat.'
      : 'They join as soon as they accept.'
    : mine
      ? 'Then send it to a friend.'
      : 'They play from here once they accept.';
  return (
    <section className="table-ahead" aria-label="Invite">
      <p role="status">
        <b>{title}</b>
        <span>{note}</span>
      </p>
      <div>
        <SendInvite
          table={table}
          game={game}
          primary={!mine}
          again={!!how}
          label={mine ? 'Invite now' : 'Send invite'}
          onSent={deliver}
        />
        <InMessages table={table} game={game} onSent={() => deliver('sent')} />
      </div>
    </section>
  );
}

/** Sends an invitation to a table that starts by itself. */
function Send({
  table,
  game,
  primary,
  more,
}: {
  table: Table;
  game: GameDetail;
  primary: boolean;
  more?: ReactNode;
}) {
  const [how, deliver] = useDelivery(table.id);
  if (host.chat) return more ? <div className="table-send">{more}</div> : null;
  return (
    <div className="table-send">
      {!primary && more}
      <SendInvite table={table} game={game} primary={primary} again={!!how} onSent={deliver} />
      <InMessages table={table} game={game} onSent={() => deliver('sent')} />
      {how && (
        <p className="hint" role="status">
          <Icon name="check" size={14} /> {said(how)}
        </p>
      )}
      {primary && more}
    </div>
  );
}

/** Ways to bring someone to this table. */
export function Invite({
  table,
  game,
  primary,
  people,
  more,
}: {
  table: Table;
  game: GameDetail;
  primary: boolean;
  /** Lists only people to invite, where the link is sent elsewhere. */
  people?: boolean;
  /** Another action beside sending an invitation. */
  more?: ReactNode;
}) {
  const { name } = game.manifest;
  return (
    <div className="table-invite">
      {people ? null : game.private ? (
        <>
          <Slot name="game.share" props={{ game, table: table.id, primary }} />
          {more && <div className="table-send">{more}</div>}
        </>
      ) : table.invitation ? (
        <Send table={table} game={game} primary={primary} more={more} />
      ) : (
        <CopyField
          label="Invite link"
          value={location.origin + sharePath(table.id)}
          primary={primary}
          share={{
            label: 'Share invite',
            title: name,
            text: `Play ${name}?`,
            table: { id: table.id },
          }}
        />
      )}
      {!(host.chat && table.invitation) && (
        <Partners
          table={table}
          title={game.private ? 'People you can invite' : "People you've played with"}
        />
      )}
    </div>
  );
}

// Inviting people to a table, and answering invitations.
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import {
  APP_PAGES,
  FRIENDS_FLAG,
  FRIENDS_PAGE,
  type Friend,
  type GameDetail,
  type GameSummary,
  INVITE_PARAM,
  type Partner,
  type Person,
  sharePath,
  type Table,
  type TableInvite,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, explain, shared, useLoad, useSession } from '../app/api';
import { ago } from '../app/format';
import { host } from '../app/host';
import { recall, remember } from '../app/memory';
import { leaves } from '../app/motion';
import { toldShared } from '../app/progress';
import { Slot } from '../app/registry';
import { navigate, usePath, useSearch } from '../app/router';
import { PLATFORM } from '../app/shell';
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
import { Seat, SeatGroup } from '../play/seats';
import { path } from './connection';
import { invitation } from './handoff';
import { polled } from './polled';

const FEW = 4;
const inbox = polled<TableInvite>('/table-invites');

export const loadInbox = (who: string) => inbox.load(who);

export function useInbox(): TableInvite[] {
  const { actor, offline } = useSession();
  return inbox.use(offline || actor.hidden ? null : actor.id);
}

/** The table as seen by its viewer, naming whoever invited them. Live updates leave that out. */
export function useInvited(table: Table): Table {
  const { actor, offline } = useSession();
  const outside = !offline && !actor.hidden && !table.players.some((p) => p.id === actor.id);
  const from = inbox.use(outside ? actor.id : null).find((i) => i.table === table.id)?.from;
  return from && !table.invitedBy ? { ...table, invitedBy: from.name } : table;
}

/** Turns down an invitation sent to this player. */
export async function decline(table: string) {
  await api(`/table-invites/${encodeURIComponent(table)}/decline`, {});
  const { who, list } = inbox.get();
  inbox.publish(
    who,
    list.filter((x) => x.table !== table),
  );
}

/** Invitations waiting for this player. `after` goes under them. */
export function Invitations({ games, after }: { games: GameSummary[]; after?: ReactNode }) {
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
            detail={[i.title, i.pace && 'Turn-based', ago(i.at)].filter(Boolean).join(' · ')}
            actions={
              <>
                <Button
                  kind="quiet"
                  disabled={busy}
                  aria-label={`Decline ${i.from.name}'s invitation`}
                  onClick={() => run(() => decline(i.table))}
                >
                  Decline
                </Button>
                <Slot
                  name="table.player"
                  props={{
                    player: i.from,
                    together: false,
                    playing: false,
                    changed: inbox.refresh,
                  }}
                />
              </>
            }
          />
        ))}
      </Rows>
      <Problem>{error}</Problem>
      {after}
    </Section>
  );
}

const hidden = new Set<string>();
const catalog = shared(
  async () => new Set((await api<GameSummary[]>('/games')).map((g) => g.slug)),
  60_000,
);

/** A passing notice of a new invitation on other pages. */
export function InviteNotice() {
  const all = useInbox();
  const here = usePath();
  const [, hide] = useState(0);
  const asks = !!PLATFORM && all.length > 0;
  const offered = useLoad(asks ? 'app' : '', () =>
    asks ? catalog.get('') : Promise.resolve(null),
  );
  if (
    here === '/' ||
    here === APP_PAGES.turns ||
    here.startsWith('/table/') ||
    here.startsWith('/embed/') ||
    host.talk
  )
    return null;
  const only = offered.status === 'ready' ? offered.data : null;
  const list = PLATFORM ? all.filter((x) => only?.has(x.game)) : all;
  const i = list.find((x) => !hidden.has(`${x.table}:${x.at}`));
  if (!i) return null;
  const close = () => {
    hidden.add(`${i.table}:${i.at}`);
    hide((n) => n + 1);
  };
  return (
    <aside ref={leaves} className="table-toast" aria-label="Invitation">
      <Avatar name={i.from.name} player={i.from.id} />
      <p role="status">
        <b>{i.from.name}</b> invited you to play {i.title}
        {i.pace && <small>Turn-based · play when you like</small>}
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

/** The friend this setup screen was opened to invite. */
export function useInvitee(): { who: Person | null; loading: boolean } {
  const { actor, flags } = useSession();
  const id = new URLSearchParams(useSearch()).get(INVITE_PARAM);
  const asks = !!id && !!actor.id && !!flags?.includes(FRIENDS_FLAG);
  const loaded = useLoad(asks ? `${actor.id}:${id}` : '', async () => {
    if (!asks) return null;
    const all = await api<Friend[]>(FRIENDS_PAGE).catch(() => []);
    return all.find((f) => f.id === id && f.tie === 'friends') ?? null;
  });
  if (!asks) return { who: null, loading: false };
  return {
    who: loaded.status === 'ready' ? loaded.data : null,
    loading: loaded.status === 'loading',
  };
}

const failed = new Map<string, string>();
/** Invites the friend a new table was opened for. The table says so when that fails. */
export async function inviteTo(table: string, who: Person) {
  try {
    await api(`${path(table)}/invite`, { player: who.id });
  } catch (e) {
    failed.set(table, `We couldn't invite ${who.name}. ${explain(e)}`);
    return;
  }
  failed.delete(table);
  remember(SENT, [...delivered().filter(([t]) => t !== table), [table, 'sent']].slice(-20));
  invited(table);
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
  const heading = list.some((p) => p.friend) ? 'People you can invite' : title;
  return (
    <section className="table-partners table-part">
      <h3 className="section-title">{heading}</h3>
      <SeatGroup label={heading}>
        {(all ? list : list.slice(0, FEW)).map((p) => (
          <Seat
            key={p.id}
            face={<Avatar name={p.name} player={p.id} />}
            name={<span>{p.name}</span>}
          >
            {p.invited || sent.includes(p.id) ? (
              <span className="table-sent">
                <Icon name="check" size={14} /> Invited
              </span>
            ) : (
              <Button
                small
                disabled={busy}
                aria-label={`Invite ${p.name}`}
                onClick={() =>
                  run(async () => {
                    await api(`${url}/invite`, { player: p.id });
                    setSent((s) => [...s, p.id]);
                    invited(table.id);
                  })
                }
              >
                Invite
              </Button>
            )}
          </Seat>
        ))}
      </SeatGroup>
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
const INVITED = 'table.invited';
const hearers = new Set<() => void>();
let latest: string[] = [];
/** Tables this device invited someone to lately, in any way. */
const invitedTo = (): string[] => {
  const all = recall<string[]>(INVITED);
  return Array.isArray(all) ? all : latest;
};
function invited(id: string) {
  if (invitedTo().includes(id)) return;
  latest = [...invitedTo(), id].slice(-20);
  remember(INVITED, latest);
  for (const h of hearers) h();
}
const hear = (h: () => void) => {
  hearers.add(h);
  return () => void hearers.delete(h);
};
/** Whether the player invited someone to this table from this device. */
export const useSentInvite = (id: string) =>
  useSyncExternalStore(hear, () => invitedTo().includes(id));

function useDelivery(id: string): [Delivery | null, (how: Delivery) => void] {
  const [how, set] = useState<Delivery | null>(
    () => delivered().find(([t]) => t === id)?.[1] ?? null,
  );
  return [
    how,
    (next) => {
      remember(SENT, [...delivered().filter(([t]) => t !== id), [id, next]].slice(-20));
      set(next);
      invited(id);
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
  const link = invitation(table, game, location.origin);
  const to = host.sheet() ? null : host.message?.(link);
  if (!to) return null;
  return (
    <a
      className="btn btn-secondary"
      href={to}
      onClick={() => {
        toldShared(link, 'messages');
        onSent();
      }}
    >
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
  const missed = how ? undefined : failed.get(table.id);
  return (
    <section className="table-ahead" aria-label="Invite">
      <span className="seat-disc" data-done={how ? true : undefined} aria-hidden="true">
        <Icon name={how ? 'check' : 'person'} />
      </span>
      <p role="status">
        <b>{missed ? 'Invite not sent' : title}</b>
        <span>{missed ?? note}</span>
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
function Send({ table, game, primary }: { table: Table; game: GameDetail; primary: boolean }) {
  const [how, deliver] = useDelivery(table.id);
  return (
    <div className="table-send">
      <div className="table-send-row">
        <SendInvite table={table} game={game} primary={primary} again={!!how} onSent={deliver} />
        <InMessages table={table} game={game} onSent={() => deliver('sent')} />
      </div>
      {how && (
        <p className="hint" role="status">
          <Icon name="check" size={14} /> {said(how)}
        </p>
      )}
    </div>
  );
}

/** Ways to bring someone to this table. */
export function Invite({
  table,
  game,
  primary,
  people,
  between,
  title,
}: {
  table: Table;
  game: GameDetail;
  primary: boolean;
  /** Lists only people to invite, where the link is sent elsewhere. */
  people?: boolean;
  /** What stands between the link and the people to invite. */
  between?: ReactNode;
  /** Heads the ways of sending the link. */
  title?: string;
}) {
  if (host.chat && table.invitation && !game.private) return between ?? null;
  // Inside a chat, the app around the page sends the link.
  const link =
    people || (host.chat && !game.private) ? null : game.private ? (
      <Slot name="game.share" props={{ game, table: table.id, primary }} />
    ) : table.invitation ? (
      <Send table={table} game={game} primary={primary} />
    ) : (
      <CopyField
        label="Invite link"
        value={location.origin + sharePath(table.id)}
        primary={primary}
        share={{ label: 'Share invite', ...invitation(table, game, location.origin) }}
        onSent={() => invited(table.id)}
      />
    );
  return (
    <div className="table-invite" data-gather={between ? true : undefined}>
      {!people && <Problem>{failed.get(table.id)}</Problem>}
      {link && title ? (
        <section className="table-part">
          <h3 className="section-title">{title}</h3>
          <div className="table-invite">{link}</div>
        </section>
      ) : (
        link
      )}
      {between}
      {!(host.chat && table.invitation) && (
        <Partners
          table={table}
          title={game.private ? 'People you can invite' : "People you've played with"}
        />
      )}
    </div>
  );
}

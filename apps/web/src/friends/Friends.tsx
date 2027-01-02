import { type FormEvent, useMemo, useState } from 'react';
import {
  type FindFriend,
  FRIENDS_PAGE,
  type Friend,
  type FriendSettings,
  type FriendTie,
  friendInvite,
  friendLink,
  type GameSummary,
  INVITE_PARAM,
  isPublic,
  offered,
  type Person,
  profilePath,
} from 'zolvery/platform';
import { hasTables } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, useLoad, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { ago, plural } from '../app/format';
import { host } from '../app/host';
import { Slot } from '../app/registry';
import { Link, type Params, usePath, wayBack } from '../app/router';
import {
  Avatar,
  Button,
  ButtonLink,
  CopyField,
  Dialog,
  Icon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  RowLink,
  Rows,
  SearchField,
  Section,
  SwitchRow,
  TextButton,
} from '../app/ui';
import type { GamePick } from '../discovery/rows';
import { Chooser, Skeleton, useGames } from '../home';
import { onBlocksChanged, useBlocks } from '../moderation/blocks';
import { BACK } from '../play/layout';
import { playPath } from '../play/model';
import { ONLINE } from '../table/parts';
import { polled } from '../table/polled';
import './friends.css';

const list = polled<Friend>(FRIENDS_PAGE);
onBlocksChanged(list.refresh);

const FEW = 5;
/** Lists longer than this can be searched. */
const MANY = 8;

function useFriends() {
  const { actor } = useSession();
  const me = actor.id!;
  const all = list.use(me);
  const of = (tie: FriendTie) => all.filter((f) => f.tie === tie);
  return {
    me,
    all,
    loaded: list.get().who === me,
    may: offered(actor, 'account.befriend'),
    friends: of('friends').sort((a, b) => a.name.localeCompare(b.name)),
    asking: of('asking'),
    asked: of('asked'),
    tie: (id: string): FriendTie => all.find((f) => f.id === id)?.tie ?? 'none',
  };
}

/** Loads the list for a page built on it. */
function useFirst() {
  const { actor } = useSession();
  return useLoad(`friends:${actor.id}`, () => list.load(actor.id!));
}

async function change(id: string, what: 'ask' | 'accept' | 'remove') {
  try {
    const now = await api<Friend>(`${FRIENDS_PAGE}/${encodeURIComponent(id)}/${what}`, {});
    const { who, list: all } = list.get();
    const rest = all.filter((f) => f.id !== id);
    list.publish(who, now.tie === 'none' ? rest : [now, ...rest]);
    return now;
  } catch (e) {
    list.refresh();
    throw e;
  }
}

const find = (who: string) => api<Friend>(`${FRIENDS_PAGE}/find`, { who } satisfies FindFriend);

/** One player the viewer could add, or null. */
const lookUp = (id: string) =>
  api<Friend>(`${FRIENDS_PAGE}/${encodeURIComponent(id)}`).catch((e) => {
    if (e instanceof ApiFailure && e.status === 404) return null;
    throw e;
  });

const SETTINGS = `${FRIENDS_PAGE}/settings`;
const CLOSED = "isn't accepting friend requests";

/** Whether the viewer takes friend requests. */
function useRequests(first: boolean) {
  const [set, setOn] = useState<boolean | null>(null);
  const on = set ?? first;
  const act = useAction();
  return {
    on,
    act,
    turn: (requests: boolean) =>
      act.run(async () => {
        setOn(requests);
        try {
          await api<FriendSettings>(SETTINGS, { requests } satisfies FriendSettings);
        } catch (e) {
          setOn(on);
          throw e;
        }
        if (!requests) {
          const { who, list: all } = list.get();
          list.publish(
            who,
            all.filter((f) => f.tie !== 'asking'),
          );
        }
      }),
  };
}

function Taking({ requests }: { requests: ReturnType<typeof useRequests> }) {
  const { asking } = useFriends();
  return (
    <div className="options friend-taking">
      <SwitchRow
        label="Allow friend requests"
        hint={
          asking.length
            ? 'Turning this off declines the requests waiting.'
            : 'You can still send requests when this is off.'
        }
        on={requests.on}
        disabled={requests.act.busy}
        onChange={requests.turn}
      />
      <Problem>{requests.act.error}</Problem>
    </div>
  );
}

const face = (p: Person) => <Avatar name={p.name} player={p.id} />;
const Options = ({ player }: { player: Person }) => (
  <Slot
    name="table.player"
    props={{
      player: { id: player.id, name: player.name },
      together: false,
      playing: false,
      changed: list.refresh,
    }}
  />
);
const Sent = ({ children = 'Requested' }: { children?: string }) => (
  <span className="friend-sent" role="status">
    <Icon name="check" size={14} /> {children}
  </span>
);

type Act = ReturnType<typeof useAction>;

function Answer({ f, act }: { f: Person; act: Act }) {
  return (
    <span className="friend-answer">
      <Button
        kind="quiet"
        small
        disabled={act.busy}
        aria-label={`Decline ${f.name}`}
        onClick={() => act.run(() => change(f.id, 'remove'))}
      >
        Decline
      </Button>
      <Button
        kind="primary"
        small
        disabled={act.busy}
        aria-label={`Accept ${f.name}`}
        onClick={() => act.run(() => change(f.id, 'accept'))}
      >
        Accept
      </Button>
    </span>
  );
}

function Requests({ asking, title }: { asking: Friend[]; title: string }) {
  const act = useAction();
  if (!asking.length) return <Problem>{act.error}</Problem>;
  return (
    <Section title={title} aside={asking.length > 1 ? asking.length : undefined}>
      <Rows>
        {asking.map((f) => (
          <Row
            key={f.id}
            to={profilePath(f.id)}
            icon={face(f)}
            title={f.name}
            detail={f.at ? `Asked ${ago(f.at)}` : undefined}
            actions={
              <>
                <Answer f={f} act={act} />
                <Options player={f} />
              </>
            }
          />
        ))}
      </Rows>
      <Problem>{act.error}</Problem>
    </Section>
  );
}

/** The one control that fits where the viewer stands with `p`. */
function Tie({ p, act, large }: { p: Person & { closed?: true }; act: Act; large?: boolean }) {
  const tie = useFriends().tie(p.id);
  const small = !large;
  if (tie === 'asking') return <Answer f={p} act={act} />;
  if (tie === 'asked') return <Sent />;
  if (tie === 'friends') return <Sent>Friends</Sent>;
  if (p.closed) return null;
  return (
    <Button
      small={small}
      kind={large ? 'primary' : 'secondary'}
      disabled={act.busy}
      aria-label={`Add ${p.name} as a friend`}
      onClick={() => act.run(() => change(p.id, 'ask'))}
    >
      <Icon name="plus" size={14} />
      {large ? 'Add friend' : 'Add'}
    </Button>
  );
}

function Finder() {
  const { tie } = useFriends();
  const [text, setText] = useState('');
  const [found, setFound] = useState<Friend | null>(null);
  const look = useAction();
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setFound(null);
    act.setError(null);
    void look.run(async () => setFound(await find(text)));
  };
  return (
    <div className="friend-find">
      <form onSubmit={submit}>
        <SearchField
          label="Name or friend link"
          maxLength={300}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          value={text}
          onChange={(v) => {
            setText(v);
            setFound(null);
            look.setError(null);
          }}
        />
        <Button type="submit" disabled={look.busy || !text.trim()}>
          Find
        </Button>
      </form>
      <Problem>{look.error ?? act.error}</Problem>
      {found && (
        <Rows>
          <Row
            to={profilePath(found.id)}
            icon={face(found)}
            title={found.name}
            detail={
              tie(found.id) === 'asking'
                ? 'Wants to be friends'
                : found.closed && tie(found.id) === 'none'
                  ? "Isn't accepting friend requests"
                  : undefined
            }
            actions={
              <>
                <Tie p={found} act={act} />
                <Options player={found} />
              </>
            }
          />
        </Rows>
      )}
    </div>
  );
}

function MyLink() {
  const { actor } = useSession();
  return (
    <div className="friend-link" data-replay="hide">
      <CopyField
        label="Your friend link"
        value={location.origin + friendLink(actor.id!)}
        share={{
          label: 'Share your link',
          title: 'Add me on Zolvery',
          text: `Add me as a friend on Zolvery. I'm ${actor.name}.`,
        }}
      />
      <p className="hint">
        Friends can also find you as <b>{actor.name}</b>.
      </p>
    </div>
  );
}

function Recent({ people }: { people: Friend[] }) {
  const { tie } = useFriends();
  const blocks = useBlocks();
  const act = useAction();
  const [all, setAll] = useState(false);
  // Those just added stay in place, so the list doesn't jump.
  const shown = people.filter((p) => !blocks.has(p.id) && tie(p.id) !== 'friends');
  if (!shown.length) return null;
  return (
    <Section title="People you've played with">
      <Rows>
        {(all ? shown : shown.slice(0, FEW)).map((p) => (
          <Row
            key={p.id}
            to={profilePath(p.id)}
            icon={face(p)}
            title={p.name}
            actions={
              <>
                <Tie p={p} act={act} />
                <Options player={p} />
              </>
            }
          />
        ))}
      </Rows>
      {!all && shown.length > FEW && (
        <TextButton className="text-link friend-more" onClick={() => setAll(true)}>
          Show {shown.length - FEW} more
        </TextButton>
      )}
      <Problem>{act.error}</Problem>
    </Section>
  );
}

function Adding({ open }: { open: boolean }) {
  const { me } = useFriends();
  const recent = useLoad(`recent:${me}`, () => api<Friend[]>(`${FRIENDS_PAGE}/recent`), {
    renew: 60_000,
  });
  return (
    <>
      <div className="friend-add">
        <Finder />
        {open && <MyLink />}
      </div>
      {recent.status === 'ready' && <Recent people={recent.data} />}
    </>
  );
}

function Mine({ friends }: { friends: Friend[] }) {
  const [q, setQ] = useState('');
  if (!friends.length) return null;
  const want = q.trim().toLowerCase();
  const shown = want ? friends.filter((f) => f.name.toLowerCase().includes(want)) : friends;
  return (
    <Section title="Your friends" aside={friends.length}>
      {friends.length > MANY && (
        <div className="friend-filter">
          <SearchField label="Search friends" value={q} onChange={setQ} />
        </div>
      )}
      {shown.length ? (
        <Rows>
          {shown.map((f) => (
            <Row
              key={f.id}
              to={profilePath(f.id)}
              icon={face(f)}
              title={f.name}
              actions={
                <>
                  <ButtonLink
                    small
                    kind="secondary"
                    to={friendInvite(f.id)}
                    label={`Invite ${f.name} to a game`}
                  >
                    Invite
                  </ButtonLink>
                  <Options player={f} />
                </>
              }
            />
          ))}
        </Rows>
      ) : (
        <p className="muted">No friends match that name.</p>
      )}
    </Section>
  );
}

function Waiting({ asked }: { asked: Friend[] }) {
  const act = useAction();
  if (!asked.length) return null;
  return (
    <Section title="Sent requests">
      <Rows>
        {asked.map((f) => (
          <Row
            key={f.id}
            to={profilePath(f.id)}
            icon={face(f)}
            title={f.name}
            detail={f.at ? `Sent ${ago(f.at)}` : undefined}
            actions={
              <Button
                kind="quiet"
                small
                disabled={act.busy}
                aria-label={`Cancel request to ${f.name}`}
                onClick={() => act.run(() => change(f.id, 'remove'))}
              >
                Cancel
              </Button>
            }
          />
        ))}
      </Rows>
      <Problem>{act.error}</Problem>
    </Section>
  );
}

const backHome = () =>
  wayBack(BACK, (path) =>
    path === '/'
      ? 'Games'
      : path === '/account'
        ? 'Account'
        : path.startsWith('/players/')
          ? 'Back'
          : null,
  );
const backHere = () =>
  wayBack({ to: FRIENDS_PAGE, label: 'Friends' }, (path) =>
    path === FRIENDS_PAGE ? 'Friends' : path.startsWith('/players/') ? 'Back' : null,
  );

export function FriendsPage() {
  const { actor } = useSession();
  const first = useLoad(`friends-page:${actor.id}`, async () => {
    const [, s] = await Promise.all([list.load(actor.id!), api<FriendSettings>(SETTINGS)]);
    return s.requests;
  });
  const { friends, asking, asked, may } = useFriends();
  const [adding, setAdding] = useState(false);
  const requests = useRequests(first.status !== 'ready' || first.data);
  const open = requests.on;
  const ready = first.status === 'ready';
  const some = friends.length > 0;
  return (
    <Page
      narrow
      title="Friends"
      back={backHome()}
      replay="show"
      actions={
        ready &&
        may &&
        some && (
          <Button small onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} />
            Add friend
          </Button>
        )
      }
    >
      <Load of={first}>
        {() => (
          <main className="column friends" data-replay="hide">
            {!may ? (
              <p className="muted friend-note">
                Adding friends is off while your account is hidden.
              </p>
            ) : (
              !some && (
                <header className="friend-head">
                  <h2>Add your friends</h2>
                  <p>
                    {open ? 'Find people by name or share your link' : 'Find people by name'}, then
                    invite them to a game in a tap.
                  </p>
                </header>
              )
            )}
            <Requests asking={asking} title="Requests" />
            <Mine friends={friends} />
            {may && !some && <Adding open={open} />}
            <Waiting asked={asked} />
            <Taking requests={requests} />
            <p className="hint friend-private">
              <Icon name="lock" size={13} /> Only you can see your friends list.
            </p>
          </main>
        )}
      </Load>
      {adding && (
        <Dialog title="Add a friend" onClose={() => setAdding(false)}>
          <div className="friends">
            <Adding open={open} />
          </div>
        </Dialog>
      )}
    </Page>
  );
}

/** Where a shared friend link leads. */
export function AddPage({ params }: { params: Params }) {
  const { me, tie, may } = useFriends();
  const own = params.id === me;
  const act = useAction();
  const loaded = useLoad(`add:${me}:${params.id}`, async () => {
    if (own || !may) return null;
    const [f] = await Promise.all([lookUp(params.id), list.load(me)]);
    return f;
  });
  const onward = (
    <ButtonLink kind="secondary" to={FRIENDS_PAGE}>
      See your friends
    </ButtonLink>
  );
  return (
    <Page narrow title="Add a friend" back={BACK} replay="show">
      <Load of={loaded}>
        {(f) => {
          if (own)
            return (
              <main className="column friends">
                <header className="friend-head">
                  <h2>This is your friend link</h2>
                  <p>Share it so friends can add you.</p>
                </header>
                <MyLink />
                <div className="actions">{onward}</div>
              </main>
            );
          if (!f)
            return (
              <Notice title="This link doesn't work" action={onward}>
                The player may have left Zolvery, or the link is incomplete.
              </Notice>
            );
          const now = tie(f.id);
          const shut = now === 'none' && !!f.closed;
          return (
            <main className="column friends">
              <div className="friend-card" data-replay="hide">
                <Avatar name={f.name} player={f.id} large />
                <h2>{f.name}</h2>
                <p role="status">
                  {now === 'friends'
                    ? `You and ${f.name} are friends.`
                    : now === 'asked'
                      ? `Request sent. ${f.name} joins your friends once they accept.`
                      : now === 'asking'
                        ? `${f.name} wants to be friends.`
                        : shut
                          ? `${f.name} ${CLOSED}.`
                          : `Add ${f.name} as a friend to invite each other to games.`}
                </p>
                <div className="actions">
                  {now === 'none' && <Tie p={f} act={act} large />}
                  {now === 'asking' && (
                    <>
                      <Button
                        kind="primary"
                        disabled={act.busy}
                        onClick={() => act.run(() => change(f.id, 'accept'))}
                      >
                        Accept
                      </Button>
                      <Button
                        kind="secondary"
                        disabled={act.busy}
                        onClick={() => act.run(() => change(f.id, 'remove'))}
                      >
                        Decline
                      </Button>
                    </>
                  )}
                  {now === 'friends' && (
                    <ButtonLink to={friendInvite(f.id)}>Invite to a game</ButtonLink>
                  )}
                  {now === 'asked' && (
                    <Button
                      disabled={act.busy}
                      onClick={() => act.run(() => change(f.id, 'remove'))}
                    >
                      Cancel request
                    </Button>
                  )}
                  {(now === 'asked' || now === 'friends' || shut) && onward}
                </div>
                <Problem>{act.error}</Problem>
                <div className="friend-card-foot">
                  <Link className="text-link" to={profilePath(f.id)}>
                    View profile
                  </Link>
                  <Options player={f} />
                </div>
              </div>
            </main>
          );
        }}
      </Load>
    </Page>
  );
}

/** Chooses a game to invite a friend to. */
export function InvitePage({ params }: { params: Params }) {
  const first = useFirst();
  const games = useGames();
  const { friends } = useFriends();
  const f = friends.find((x) => x.id === params.id);
  const pick = useMemo<GamePick>(
    () => ({ to: (g) => playPath(g.slug, ONLINE, { [INVITE_PARAM]: params.id }) }),
    [params.id],
  );
  const catalog = games.status === 'ready' ? games.data.data : null;
  const open = useMemo<GameSummary[]>(
    () => (catalog ?? []).filter((g) => isPublic(g) && hasTables(g.manifest)),
    [catalog],
  );
  return (
    <Page narrow title="Choose a game" back={backHere()} replay="show">
      <Load
        of={first}
        loading={
          <main className="column home topic">
            <Skeleton />
          </main>
        }
      >
        {() =>
          f ? (
            <main className="column home topic">
              <header className="topic-head">
                <h2 data-replay="hide">Play with {f.name}</h2>
                <p>Pick a game. You choose how to play next.</p>
              </header>
              <Load of={games} loading={<Skeleton />}>
                {() =>
                  open.length ? (
                    <Chooser games={open} pick={pick} />
                  ) : (
                    <Notice title="No games right now">
                      There are no multiplayer games to choose from. Check back soon.
                    </Notice>
                  )
                }
              </Load>
            </main>
          ) : (
            <Notice
              title="Not on your friends list"
              action={<ButtonLink to={FRIENDS_PAGE}>See your friends</ButtonLink>}
            >
              Add this player as a friend to invite them from here.
            </Notice>
          )
        }
      </Load>
    </Page>
  );
}

const requests = (n: number) => plural(n, 'friend request');

/** Pages whose top bar has room for the way to one's friends. */
const ENTRY = /^\/(?:$|browse(?:\/|$)|tables$|players\/)/;

export function HeaderFriends() {
  const n = useFriends().asking.length;
  if (!ENTRY.test(usePath())) return null;
  const label = n ? `Friends, ${requests(n)}` : 'Friends';
  return (
    <Link
      to={FRIENDS_PAGE}
      className="btn btn-quiet bar-btn friend-entry"
      aria-label={label}
      title="Friends"
    >
      <Icon name="people" />
      <span className="bar-label">Friends</span>
      {n > 0 && (
        <span className="friend-count" aria-hidden="true">
          {n > 9 ? '9+' : n}
        </span>
      )}
    </Link>
  );
}

const summary = (friends: number, asking: number) =>
  asking ? requests(asking) : friends ? plural(friends, 'friend') : 'Add friends';

export function HomeFriends() {
  const { friends, asking, loaded } = useFriends();
  return (
    <>
      <Requests asking={asking} title={asking.length > 1 ? 'Friend requests' : 'Friend request'} />
      {/* The root of a native app has no room for this in its top bar. */}
      {host.root && loaded && !asking.length && (
        <Section title="Friends">
          <Rows>
            <Row
              to={FRIENDS_PAGE}
              icon={<Icon name="people" />}
              title="Your friends"
              detail={summary(friends.length, 0)}
            />
          </Rows>
        </Section>
      )}
    </>
  );
}

export function AccountFriends() {
  const { friends, asking } = useFriends();
  return (
    <RowLink to={FRIENDS_PAGE}>
      <span className="friend-account">
        Friends
        {(asking.length > 0 || friends.length > 0) && (
          <span className="row-status" data-strong={asking.length > 0 || undefined}>
            {asking.length ? plural(asking.length, 'request') : friends.length}
          </span>
        )}
      </span>
    </RowLink>
  );
}

export function ProfileFriend({ profile }: Slots['profile.actions']) {
  const { me, tie, loaded, may } = useFriends();
  const blocks = useBlocks();
  const act = useAction();
  const now = tie(profile.id);
  const asks = profile.id !== me && !profile.guest && !profile.hidden && may && now === 'none';
  const other = useLoad(asks ? `takes:${me}:${profile.id}` : '', () =>
    asks ? lookUp(profile.id).catch(() => null) : Promise.resolve(null),
  );
  if (profile.id === me || profile.guest || profile.hidden || !loaded || !may) return null;
  if (blocks.has(profile.id)) return null;
  if (asks && (other.status !== 'ready' || other.data?.closed)) return null;
  return (
    <div className="friend-profile">
      <div className="actions">
        {now === 'friends' ? (
          <ButtonLink small to={friendInvite(profile.id)}>
            Invite to play
          </ButtonLink>
        ) : (
          <Tie p={profile} act={act} />
        )}
      </div>
      <Problem>{act.error}</Problem>
    </div>
  );
}

export function FriendOptions({ player, choice }: Slots['player.options']) {
  const { tie, loaded, may } = useFriends();
  const { id, name } = player;
  const asks = loaded && may && tie(id) === 'none';
  const other = useLoad(asks ? id : '', () =>
    asks ? lookUp(id).catch(() => null) : Promise.resolve(null),
  );
  if (!loaded) return null;
  const run = (what: 'ask' | 'accept' | 'remove') => () => change(id, what);
  switch (tie(id)) {
    case 'friends':
      return choice({
        icon: 'leave',
        label: 'Remove friend',
        hint: `Take ${name} off your friends list.`,
        run: run('remove'),
        confirm: {
          title: `Remove ${name}?`,
          text: `You leave each other's friends lists, and invitations waiting between you are withdrawn. We don't notify ${name}.`,
          action: 'Remove friend',
        },
      });
    case 'asked':
      return choice({
        icon: 'undo',
        label: 'Cancel friend request',
        hint: `Take back your request to ${name}.`,
        run: run('remove'),
      });
    case 'asking':
      return (
        <>
          {may &&
            choice({
              icon: 'check',
              label: 'Accept friend request',
              hint: `You and ${name} can invite each other to games.`,
              run: run('accept'),
            })}
          {choice({
            icon: 'close',
            label: 'Decline friend request',
            hint: `We don't tell ${name}.`,
            run: run('remove'),
          })}
        </>
      );
    case 'none':
      return asks && other.status === 'ready' && other.data && !other.data.closed
        ? choice({
            icon: 'plus',
            label: 'Add friend',
            hint: `Send ${name} a friend request.`,
            run: run('ask'),
          })
        : null;
  }
}

export function BlockingFriend({ player }: Slots['player.blocking']) {
  const tie = useFriends().tie(player.id);
  if (tie === 'none') return null;
  return tie === 'friends'
    ? " This also ends your friendship, and unblocking won't bring it back."
    : ' This also removes the friend request between you.';
}

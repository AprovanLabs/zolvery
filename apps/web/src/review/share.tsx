// Letting people into a private game.
import { useEffect, useState } from 'react';
import {
  type GameDetail,
  type GameInvitation,
  type GameInvites,
  type Joined,
  joinPath,
  offered,
  sharePath,
  signInPath,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, useLoad, useSession } from '../app/api';
import { ago } from '../app/format';
import { navigate, type Params, useSearch } from '../app/router';
import {
  Avatar,
  BarButton,
  Button,
  ButtonLink,
  CopyField,
  Dialog,
  GameIcon,
  Icon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  Rows,
  TextButton,
} from '../app/ui';
import { GuestJoin } from '../guest';
import { playPath } from '../play/model';
import { sharedGames } from './data';

const FEW = 5;

function useInvites(slug: string) {
  const path = `/games/${encodeURIComponent(slug)}/invites`;
  const loaded = useLoad(path, () => api<GameInvites>(path));
  const [next, setNext] = useState<GameInvites>();
  const act = useAction();
  const send = (to: string, body: object) =>
    act.run(async () => setNext(await api<GameInvites>(path + to, body)));
  return {
    loaded,
    now: next ?? (loaded.status === 'ready' ? loaded.data : null),
    act,
    link: (on: boolean) => send('/link', { on }),
    invite: (player: string) => send('', { player }),
    remove: (player: string) => send(`/${encodeURIComponent(player)}/remove`, {}),
  };
}

function LinkField({
  name,
  to,
  primary = true,
  table,
  text = `Try my private game ${name}`,
}: {
  name: string;
  to: string;
  primary?: boolean;
  table?: string;
  text?: string;
}) {
  return (
    <CopyField
      label="Invite link"
      value={location.origin + to}
      primary={primary}
      share={{
        label: 'Share invite',
        title: name,
        text,
        ...(table ? { table: { id: table } } : {}),
      }}
    />
  );
}

/** The maker's controls over who can play a private game. */
export function Invites({ slug, name }: { slug: string; name: string }) {
  const { loaded, now, act, link, invite, remove } = useInvites(slug);
  const [all, setAll] = useState(false);
  if (!now) return <Load of={loaded}>{() => null}</Load>;
  const full = now.players.length >= now.max;
  return (
    <div className="rv-stack">
      <div className="rv-group">
        {now.link ? (
          <>
            <LinkField name={name} to={joinPath(now.link)} />
            <p className="hint">
              Anyone with this link can join, up to {now.max} players. No account needed.
            </p>
            <div className="actions rv-quiet">
              <Button kind="quiet" disabled={act.busy} onClick={() => link(true)}>
                Replace link
              </Button>
              <Button kind="quiet" disabled={act.busy} onClick={() => link(false)}>
                Turn off link
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              Only you and the people you invite can play {name}. Up to {now.max} players can join.
            </p>
            <div className="actions">
              <Button kind="primary" disabled={act.busy} onClick={() => link(true)}>
                Create invite link
              </Button>
            </div>
          </>
        )}
        <Problem>{act.error}</Problem>
      </div>
      {now.players.length > 0 && (
        <section aria-label="Players with access">
          <h3 className="section-title">
            Players
            <span>
              {now.players.length} of {now.max}
            </span>
          </h3>
          <Rows>
            {now.players.map((p) => (
              <Row
                key={p.id}
                icon={<Avatar name={p.name} player={p.id} />}
                title={p.name}
                detail={`${p.guest ? 'Guest · ' : ''}Joined ${ago(p.at)}`}
                actions={
                  <Button
                    kind="quiet"
                    disabled={act.busy}
                    aria-label={`Remove ${p.name}`}
                    onClick={() => remove(p.id)}
                  >
                    Remove
                  </Button>
                }
              />
            ))}
          </Rows>
        </section>
      )}
      {now.partners.length > 0 && !full && (
        <section aria-label="People you've played with">
          <h3 className="section-title">People you've played with</h3>
          <Rows>
            {(all ? now.partners : now.partners.slice(0, FEW)).map((p) => (
              <Row
                key={p.id}
                icon={<Avatar name={p.name} player={p.id} />}
                title={p.name}
                actions={
                  <Button
                    className="rv-small"
                    disabled={act.busy}
                    aria-label={`Invite ${p.name}`}
                    onClick={() => invite(p.id)}
                  >
                    Invite
                  </Button>
                }
              />
            ))}
          </Rows>
          {!all && now.partners.length > FEW && (
            <TextButton onClick={() => setAll(true)}>
              Show {now.partners.length - FEW} more
            </TextButton>
          )}
        </section>
      )}
    </div>
  );
}

function MakerLink({
  game,
  table,
  primary,
}: {
  game: GameDetail;
  table: string;
  primary?: boolean;
}) {
  const { now, act, link } = useInvites(game.slug);
  if (!now) return null;
  if (now.link)
    return (
      <div className="rv-group">
        <LinkField name={game.manifest.name} to={joinPath(now.link, table)} primary={primary} />
        <p className="hint">This link also lets people into your private game.</p>
      </div>
    );
  return (
    <div className="rv-group">
      <p className="muted">This game is private. An invite link lets new people join it.</p>
      <div className="actions">
        <Button
          kind={primary ? 'primary' : 'secondary'}
          disabled={act.busy}
          onClick={() => link(true)}
        >
          Create invite link
        </Button>
      </div>
      <Problem>{act.error}</Problem>
    </div>
  );
}

/** The link to a table of a private game. */
export function TableLink({
  game,
  table,
  primary,
}: {
  game: GameDetail;
  table: string;
  primary?: boolean;
}) {
  const { actor } = useSession();
  if (offered(actor, 'game.invite', game))
    return <MakerLink game={game} table={table} primary={primary} />;
  if (game.unlisted)
    return (
      <div className="rv-group">
        <LinkField
          name={game.manifest.name}
          to={sharePath(table)}
          table={table}
          primary={primary}
          text={`Join my game of ${game.manifest.name}`}
        />
        <p className="hint">
          Only moderators{game.ownerId ? ` and ${game.author}` : ''} can join while this game is
          unlisted.
        </p>
      </div>
    );
  return (
    <div className="rv-group">
      <LinkField name={game.manifest.name} to={sharePath(table)} table={table} primary={primary} />
      <p className="hint">Only people {game.author} invited to this game can join.</p>
    </div>
  );
}

/** Gives up access to a game someone shared. */
export function Leave({ game }: { game: GameDetail }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <>
      <BarButton icon="close" label="Leave game" onClick={() => setOpen(true)} />
      {open && (
        <Dialog title="Leave this game?" onClose={() => setOpen(false)}>
          <p className="muted">
            It disappears from your home page. You'll need an invitation from {game.author} to play
            again.
          </p>
          <Problem>{error}</Problem>
          <Button
            kind="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api(`/shared/${encodeURIComponent(game.slug)}/leave`, {});
                sharedGames.forget();
                navigate('/');
              })
            }
          >
            Leave game
          </Button>
        </Dialog>
      )}
    </>
  );
}

function Invitation({ token, table }: { token: string; table: string | null }) {
  const { actor, signIn } = useSession();
  const path = `/join/${encodeURIComponent(token)}`;
  const back = joinPath(token, table ?? undefined);
  const loaded = useLoad(`${path}:${actor.id}`, () => api<GameInvitation>(path), { keep: true });
  const { busy, error, run } = useAction();
  const to = (slug: string) => (table ? tablePath(table) : playPath(slug));
  const inside = loaded.status === 'ready' && loaded.data.joined ? loaded.data.slug : null;
  useEffect(() => {
    if (!inside) return;
    sharedGames.forget();
    navigate(to(inside), true);
  }, [inside]);

  if (
    loaded.status === 'error' &&
    loaded.error instanceof ApiFailure &&
    loaded.error.status === 404
  )
    return (
      <Notice
        title="This invitation doesn't work"
        action={<ButtonLink to="/">See all games</ButtonLink>}
      >
        It may have expired or been turned off. Ask whoever sent it for a new link.
      </Notice>
    );
  return (
    <Load of={loaded}>
      {(i) =>
        i.joined ? null : (
          <div className="rv-join">
            <header>
              <GameIcon src={i.icon} name={i.name} size={72} />
              <p>{i.from} invited you to play</p>
              <h1 className="heading">{i.name}</h1>
              {i.description && <p>{i.description}</p>}
            </header>
            <p className="rv-private">
              <Icon name="lock" size={16} />
              <span>
                <b>Not reviewed.</b> This is a private game that Zolvery hasn't checked. Join only
                if you trust {i.from}.
              </span>
            </p>
            {i.full ? (
              <p className="muted" role="status">
                This game has as many players as it can hold. Ask {i.from} to make room.
              </p>
            ) : !actor.id ? (
              <GuestJoin path={`${path}/guest`} back={back} action="Join game" />
            ) : offered(actor, 'game.join') ? (
              <>
                <Problem>{error}</Problem>
                <Button
                  kind="primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { slug } = await api<Joined>(path, {});
                      sharedGames.forget();
                      navigate(to(slug), true);
                    })
                  }
                >
                  Join game
                </Button>
              </>
            ) : actor.hidden ? (
              <p className="muted">You can't join games while your account is hidden.</p>
            ) : (
              signIn && <ButtonLink to={signInPath(back)}>Sign in to join</ButtonLink>
            )}
          </div>
        )
      }
    </Load>
  );
}

export function JoinPage({ params }: { params: Params }) {
  const table = new URLSearchParams(useSearch()).get('table');
  return (
    <Page narrow back={{ to: '/', label: 'Games' }}>
      <main className="column">
        <Invitation key={params.token} token={params.token} table={table} />
      </main>
    </Page>
  );
}

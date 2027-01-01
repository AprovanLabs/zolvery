// Opens a table from a game's chat preset, skipping the setup screen.
import { useEffect, useRef, useState } from 'react';
import {
  chatPath,
  chatPreset,
  type GameDetail,
  hasAccount,
  type OpenAsGuest,
  type OpenTable,
  offered,
  type ResolvedPreset,
  signInPath,
  type Table,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useSession } from '../app/api';
import { host } from '../app/host';
import { navigate, type Params, useSearch } from '../app/router';
import { Absent, Button, ButtonLink, GameIcon, Load, Page, Problem, Spinner } from '../app/ui';
import { GuestJoin } from '../guest';
import { BACK } from '../play/layout';
import { playPath } from '../play/model';
import { ONLINE } from './parts';

/** Tables being opened, so a repeated effect opens one. */
const opening = new Map<string, Promise<Table>>();
function open(body: OpenTable) {
  const key = JSON.stringify(body);
  let p = opening.get(key);
  if (!p) {
    p = api<Table>('/tables', body).finally(() => opening.delete(key));
    opening.set(key, p);
  }
  return p;
}

const arrive = (t: Table) => navigate(tablePath(t.id), true);

function Start({
  game,
  preset,
  players,
}: {
  game: GameDetail;
  preset: ResolvedPreset;
  players: number;
}) {
  const { actor, signIn } = useSession();
  const { busy, error, run } = useAction();
  const [tried, setTried] = useState(false);
  const here = useRef(true);
  // A guest made by the form below arrives with a table already open.
  const [newcomer] = useState(!actor.id);
  const { name, description } = game.manifest;
  const body = { game: game.slug, preset: 'chat', players } satisfies OpenTable;
  const back = chatPath(game.slug, players === preset.players ? undefined : players);
  const may =
    !newcomer &&
    !!actor.id &&
    offered(actor, 'table.open', { ...game, casual: true, unhurried: true });
  const go = () =>
    run(async () => {
      setTried(true);
      const t = await open(body);
      if (here.current) arrive(t);
    });
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useEffect(() => {
    if (may) void go();
  }, [may]);

  if (may && (!tried || busy) && !error) return <Spinner />;
  return (
    <main className="table-start">
      <div className="table-room table-lobby" data-invited>
        <header>
          <GameIcon src={game.icon} name={name} size={56} />
          <h2>{name}</h2>
          <p>
            {newcomer
              ? 'Choose a name to start. No account needed.'
              : actor.hidden
                ? 'Online tables are off while your account is hidden.'
                : description}
          </p>
        </header>
        <div className="table-answer">
          <Problem>{error}</Problem>
          <div className="actions table-buttons">
            {newcomer ? (
              <GuestJoin
                path="/tables/guest"
                back={back}
                action="Start game"
                doing="continuing"
                more={body satisfies Partial<OpenAsGuest>}
                then={arrive}
              />
            ) : may ? (
              <Button kind="primary" disabled={busy} onClick={go}>
                Try again
              </Button>
            ) : (
              !actor.hidden &&
              !hasAccount(actor) &&
              signIn && <ButtonLink to={signInPath(back)}>Sign in to play</ButtonLink>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function Elsewhere({ slug }: { slug: string }) {
  useEffect(() => {
    if (!host.talk) navigate(playPath(slug, ONLINE), true);
  }, [slug]);
  return host.talk ? (
    <Absent reason="notInApp" title="Not in chat">
      This game can't be played in a chat.
    </Absent>
  ) : null;
}

export function ChatStart({ params }: { params: Params }) {
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  const asked = Number(new URLSearchParams(useSearch()).get('players'));
  return (
    <Page narrow back={BACK}>
      <Load of={game}>
        {(g) => {
          const preset = chatPreset(g);
          if (!preset) return <Elsewhere slug={g.slug} />;
          return (
            <Start
              game={g}
              preset={preset}
              players={preset.sizes.includes(asked) ? asked : preset.players}
            />
          );
        }}
      </Load>
    </Page>
  );
}

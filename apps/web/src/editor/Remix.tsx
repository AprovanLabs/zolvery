// What the editor adds to other features' pages.
import { useState } from 'react';
import { type Credit, can, type Draft, type GameDetail, type RemixInfo } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, shared, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { Link, navigate } from '../app/router';
import { BarButton, Button, Detail, Dialog, Problem } from '../app/ui';
import { playPath } from '../play/model';

const pathOf = (g: GameDetail) => `/remix/${encodeURIComponent(g.slug)}`;

// The details and the actions ask for the same thing at once.
const remixes = shared((key) => api<RemixInfo>(key.split(' ')[0]));

function useRemix(game: GameDetail): RemixInfo | null {
  const { actor } = useSession();
  const key = `${pathOf(game)} ${game.version}:${actor.id}`;
  const info = useLoad(key, () => remixes.get(key));
  return info.status === 'ready' ? info.data : null;
}

function Confirm({ game, onClose }: { game: GameDetail; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const remix = () =>
    run(async () => {
      const d = await api<Draft>(pathOf(game), {});
      navigate(`/make/${d.id}`);
    });
  return (
    <Dialog title={`Remix ${game.manifest.name}`} onClose={onClose}>
      <p className="muted">
        This copies the game into a new draft of yours. If you publish it, it credits {game.author}.
      </p>
      <Problem>{error}</Problem>
      <Button kind="primary" onClick={remix} disabled={busy}>
        {busy ? 'Copying…' : 'Start remixing'}
      </Button>
    </Dialog>
  );
}

export function RemixActions({ game }: GameSlot) {
  const { actor } = useSession();
  const info = useRemix(game);
  const [asking, setAsking] = useState(false);
  return (
    <>
      {info?.mine && <BarButton icon="edit" label="Edit" to={`/make/${info.mine}`} />}
      {info?.available && can(actor, 'game.remix', game) && (
        <BarButton icon="remix" label="Remix" onClick={() => setAsking(true)} />
      )}
      {asking && <Confirm game={game} onClose={() => setAsking(false)} />}
    </>
  );
}

export function CreditLine({ parent }: { parent: Credit }) {
  return (
    <Detail label="Remixed from">
      {parent.slug ? (
        <>
          <Link className="text-link" to={playPath(parent.slug)}>
            {parent.name}
          </Link>{' '}
          by {parent.author}
        </>
      ) : (
        'A removed game'
      )}
    </Detail>
  );
}

function RemixCount({ game }: { game: GameDetail }) {
  const info = useRemix(game);
  return info?.remixes ? <Detail label="Remixes">{info.remixes}</Detail> : null;
}

export function RemixCredit({ game }: GameSlot) {
  const { actor } = useSession();
  return (
    <>
      {game.parent && <CreditLine parent={game.parent} />}
      {can(actor, 'game.create') && <RemixCount game={game} />}
    </>
  );
}

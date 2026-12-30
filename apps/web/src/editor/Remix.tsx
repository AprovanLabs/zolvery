// What the editor adds to other features' pages.
import { useState } from 'react';
import { type Credit, can, type Draft, type GameDetail, type RemixInfo } from 'zolvery/platform';
import { api, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { Link, navigate } from '../app/router';
import { BarButton, Button, Detail, Dialog, Section } from '../app/ui';
import { playPath } from '../play/model';

const pathOf = (g: GameDetail) => `/remix/${encodeURIComponent(g.slug)}`;

// The top bar and the panel ask for the same thing at once.
let shared: { key: string; at: number; info: Promise<RemixInfo> } | null = null;

function useRemix(game: GameDetail): RemixInfo | null {
  const { actor } = useSession();
  const key = `${game.version}:${actor.id}`;
  const info = useLoad(key, () => {
    if (shared?.key !== key || Date.now() - shared.at > 2000)
      shared = { key, at: Date.now(), info: api<RemixInfo>(pathOf(game)) };
    return shared.info;
  });
  return info.status === 'ready' ? info.data : null;
}

function Confirm({ game, onClose }: { game: GameDetail; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remix = async () => {
    setBusy(true);
    setError('');
    try {
      const d = await api<Draft>(pathOf(game), {});
      navigate(`/make/${d.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Remix ${game.manifest.name}`} onClose={onClose}>
      <p className="panel-lead">
        This copies the game into a new draft of yours. If you publish it, it credits {game.author}.
      </p>
      {error && (
        <p className="remix-error" role="alert">
          {error}
        </p>
      )}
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
          <Link className="panel-author" to={playPath(parent.slug)}>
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

export function RemixCredit({ game }: GameSlot) {
  const info = useRemix(game);
  if (!game.parent && !info?.remixes) return null;
  return (
    <Section title="Remixes">
      {game.parent && <CreditLine parent={game.parent} />}
      {!!info?.remixes && <Detail label="Remixes published">{info.remixes}</Detail>}
    </Section>
  );
}

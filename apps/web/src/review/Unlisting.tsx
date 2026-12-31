// Moderators take games out of the catalog and put them back.
import { useState } from 'react';
import type { GameDetail, GameSummary } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { Button, Dialog, GameIcon, Load, Problem, Row, Rows, Section } from '../app/ui';
import { players, playPath } from '../play/model';
import { setUnlisted } from './data';

/** Asks before unlisting or relisting a game. */
export function UnlistDialog({
  game,
  onClose,
  done,
}: {
  game: GameDetail;
  onClose: () => void;
  done: () => void;
}) {
  const { busy, error, run } = useAction();
  const on = !game.unlisted;
  const name = game.manifest.name;
  return (
    <Dialog title={`${on ? 'Unlist' : 'Relist'} ${name}?`} onClose={onClose}>
      <p className="muted">
        {on
          ? `Only moderators${game.ownerId ? ` and ${game.author}` : ''} will be able to find or play it. Leaderboards, favorites, and games in progress are kept, and come back when you relist it.`
          : 'Everyone will be able to find and play it again, with its leaderboards and games in progress as they were.'}
      </p>
      <Problem>{error}</Problem>
      <Button
        kind="primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await setUnlisted(game.slug, on);
            done();
          })
        }
      >
        {on ? 'Unlist game' : 'Relist game'}
      </Button>
    </Dialog>
  );
}

/** Every unlisted game, on the moderation page. */
export function UnlistedGames() {
  const { actor } = useSession();
  const loaded = useLoad(actor.id ?? '', () => api<GameSummary[]>('/shared'), { keep: true });
  const [back, setBack] = useState<string[]>([]);
  const { busy, error, run } = useAction();
  const left = (all: GameSummary[]) => all.filter((g) => g.unlisted && !back.includes(g.slug));
  const count = loaded.status === 'ready' ? left(loaded.data).length : 0;
  return (
    <Section title="Unlisted games" aside={count || undefined}>
      <Load of={loaded}>
        {(all) =>
          count ? (
            <Rows>
              {left(all).map((g) => (
                <Row
                  key={g.slug}
                  to={playPath(g.slug)}
                  icon={<GameIcon src={g.icon} name={g.manifest.name} />}
                  title={g.manifest.name}
                  detail={`By ${g.author} · ${players(g.manifest)}`}
                  actions={
                    <Button
                      kind="quiet"
                      disabled={busy}
                      aria-label={`Relist ${g.manifest.name}`}
                      onClick={() =>
                        run(async () => {
                          await setUnlisted(g.slug, false);
                          setBack((b) => [...b, g.slug]);
                        })
                      }
                    >
                      Relist
                    </Button>
                  }
                />
              ))}
            </Rows>
          ) : (
            <p className="muted">
              No games are unlisted. To unlist one, open it and look under About.
            </p>
          )
        }
      </Load>
      <Problem>{error}</Problem>
    </Section>
  );
}

// Moderators take games out of the catalog and put them back.
import { useState } from 'react';
import { search } from 'zolvery/browse';
import { type GameSummary, playersOf } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { Empty, Stack, useSaid } from '../app/manage';
import {
  Button,
  Dialog,
  GameIcon,
  Load,
  Problem,
  Row,
  Rows,
  SearchField,
  Section,
} from '../app/ui';
import { playPath } from '../play/model';
import { setUnlisted } from './data';

/** Asks before unlisting or relisting a game. */
export function UnlistDialog({
  game,
  onClose,
  done,
}: {
  game: GameSummary;
  onClose: () => void;
  done: () => void;
}) {
  const { busy, error, run } = useAction();
  const on = !game.unlisted;
  return (
    <Dialog
      title={`${on ? 'Unlist' : 'Relist'} this game?`}
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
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
        </>
      }
    >
      <div className="featured-head">
        <GameIcon src={game.icon} name={game.manifest.name} />
        <b>{game.manifest.name}</b>
      </div>
      <p className="muted">
        {on
          ? `It leaves the home page for everyone. Only moderators${game.ownerId ? ` and ${game.author}` : ''} will be able to play it, and you'll find it under Catalog in Moderation. Leaderboards, favorites, and games in progress are kept, and come back when you relist it.`
          : 'Everyone will be able to find and play it again, with its leaderboards and games in progress as they were.'}
      </p>
      {!on && game.screened && (
        <p className="muted">
          Players share what they write here. New entries are screened, and those held wait for a
          moderator under Entries. Entries made before screening began aren't checked. If screening
          is turned off, the game is unlisted again.
        </p>
      )}
      <Problem>{error}</Problem>
    </Dialog>
  );
}

const GameRow = ({
  g,
  verb,
  disabled,
  onClick,
}: {
  g: GameSummary;
  /** Absent for a game the server holds, which moderators can't relist. */
  verb?: string;
  disabled?: boolean;
  onClick?: () => void;
}) => (
  <Row
    to={playPath(g.slug)}
    icon={<GameIcon src={g.icon} name={g.manifest.name} size={40} />}
    title={g.manifest.name}
    detail={
      g.heldForContent
        ? "Players' entries can't be public for now"
        : g.screened
          ? 'Can return with entry screening'
          : `By ${g.author} · ${playersOf(g.manifest).label}`
    }
    actions={
      verb && (
        <Button
          small
          disabled={disabled}
          aria-label={`${verb} ${g.manifest.name}`}
          onClick={onClick}
        >
          {verb}
        </Button>
      )
    }
  />
);

/** Most matches shown while looking for a game to unlist. */
const MATCHES = 6;

function Finder({ away, done }: { away: ReadonlySet<string>; done: (g: GameSummary) => void }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState(false);
  const [pick, setPick] = useState<GameSummary | null>(null);
  const games = useLoad(asked ? 'games' : '', () =>
    asked ? api<GameSummary[]>('/games') : Promise.resolve([]),
  );
  return (
    <Section title="Unlist a game">
      <Stack>
        <SearchField
          label="Find a game to unlist"
          value={q}
          onFocus={() => setAsked(true)}
          onChange={(v) => {
            setAsked(true);
            setQ(v);
          }}
        />
        {q.trim() ? (
          <Load of={games}>
            {(all) => {
              const found = search(
                all.filter((g) => !g.unlisted && !g.private && !away.has(g.slug)),
                q,
              ).slice(0, MATCHES);
              return found.length ? (
                <Rows>
                  {found.map((g) => (
                    <GameRow key={g.slug} g={g} verb="Unlist" onClick={() => setPick(g)} />
                  ))}
                </Rows>
              ) : (
                <p className="muted">No listed games match.</p>
              );
            }}
          </Load>
        ) : (
          <p className="hint">
            An unlisted game leaves the catalog for everyone, moderators included, until you relist
            it here. Its leaderboards are kept.
          </p>
        )}
      </Stack>
      {pick && (
        <UnlistDialog
          game={pick}
          onClose={() => setPick(null)}
          done={() => {
            setPick(null);
            setQ('');
            done(pick);
          }}
        />
      )}
    </Section>
  );
}

/** Every unlisted game, on the moderation page. */
export function UnlistedGames() {
  const { actor } = useSession();
  const loaded = useLoad(actor.id ?? '', () => api<GameSummary[]>('/unlisted'), { keep: true });
  const [back, setBack] = useState<string[]>([]);
  const [asked, setAsked] = useState<GameSummary | null>(null);
  const { busy, error, run } = useAction();
  const { say, toast } = useSaid();
  const left = (all: GameSummary[]) => all.filter((g) => !back.includes(g.slug));
  const list = loaded.status === 'ready' ? left(loaded.data) : [];
  const again = (g: GameSummary) => {
    setBack((b) => b.filter((s) => s !== g.slug));
    loaded.retry();
  };
  const returned = (g: GameSummary) => {
    setBack((b) => [...b, g.slug]);
    say(`${g.manifest.name} is back in the catalog`, () =>
      run(async () => {
        await setUnlisted(g.slug, true);
        again(g);
      }),
    );
  };
  return (
    <>
      <Section title="Unlisted games" aside={list.length || undefined}>
        <Load of={loaded}>
          {() =>
            list.length ? (
              <Rows>
                {list.map((g) =>
                  g.heldForContent ? (
                    <GameRow key={g.slug} g={g} />
                  ) : (
                    <GameRow
                      key={g.slug}
                      g={g}
                      verb="Relist"
                      disabled={busy}
                      onClick={() =>
                        g.screened
                          ? setAsked(g)
                          : run(async () => {
                              await setUnlisted(g.slug, false);
                              returned(g);
                            })
                      }
                    />
                  ),
                )}
              </Rows>
            ) : (
              <Empty icon="hidden" title="No games are unlisted.">
                Every approved game is in the catalog.
              </Empty>
            )
          }
        </Load>
        <Problem>{error}</Problem>
      </Section>
      {asked && (
        <UnlistDialog
          game={asked}
          onClose={() => setAsked(null)}
          done={() => {
            setAsked(null);
            returned(asked);
          }}
        />
      )}
      <Finder
        away={new Set(list.map((g) => g.slug))}
        done={(g) => {
          again(g);
          say(`${g.manifest.name} is unlisted`);
        }}
      />
      {toast}
    </>
  );
}

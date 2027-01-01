// Where moderators review favorites, look over a round's entries, and pause a game.
import { useState } from 'react';
import {
  type EntryDesk,
  type EntryPause,
  type EntryReview,
  type EntrySheet,
  profilePath,
  type ReviewedEntry,
  roundBefore,
  roundNow,
  roundOf,
  splitOf,
  verdict,
} from 'zolvery/platform';
import { platformDay, type VoteManifest } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { plural } from '../app/format';
import { Confirm, Empty, Item, Items, Quote, Stack, Tag, Toolbar, useSaid } from '../app/manage';
import { recount } from '../app/moderation';
import { Link } from '../app/router';
import { Avatar, Button, Icon, Load, Pick, Problem, SwitchRow, Tabs } from '../app/ui';
import { boardsPath } from '../boards/Board';
import { Entry } from '../boards/Entry';
import { roundLabel } from '../boards/format';
import { Prompt } from '../boards/Judging';
import { playPath } from '../play/model';

type Listed = EntrySheet['entries'][number];
type Game = EntryDesk['games'][number];

const review = (entries: string[], show: boolean) => {
  const body: EntryReview = { entries, show };
  return api('/showcase/review', body);
};

const outcome = (board: VoteManifest, e: Pick<Listed, 'votes' | 'sum'>) =>
  verdict(board, e.sum, e.votes);

function Whole({ board, e }: { board: VoteManifest; e: Pick<Listed, 'entry' | 'votes' | 'sum'> }) {
  return (
    <Quote>
      <Entry
        entry={e.entry}
        format={board.format}
        calm
        split={board.votes.style === 'split' && e.votes ? splitOf(e.sum, e.votes) : undefined}
      />
    </Quote>
  );
}

function Waiting({
  e,
  decide,
}: {
  e: ReviewedEntry;
  decide: (ids: string[], show: boolean) => Promise<unknown>;
}) {
  const { day } = useSession();
  const act = useAction();
  return (
    <Item
      article
      label={`${e.author}'s entry in ${e.name}`}
      icon={<Avatar name={e.author} player={e.player} />}
      title={e.name}
      to={playPath(e.game)}
      facts={[
        <>
          by{' '}
          <Link className="text-link" to={profilePath(e.player)}>
            {e.author}
          </Link>
        </>,
        roundLabel(e.board, e.day, day),
        outcome(e.board, e),
      ]}
      actions={
        <>
          <Problem>{act.error}</Problem>
          <div className="actions">
            <Button
              small
              kind="primary"
              disabled={act.busy}
              onClick={() => act.run(() => decide([e.id], true))}
            >
              Show
            </Button>
            <Button
              small
              kind="quiet"
              disabled={act.busy}
              onClick={() => act.run(() => decide([e.id], false))}
            >
              Leave out
            </Button>
          </div>
        </>
      }
    >
      <Whole board={e.board} e={e} />
    </Item>
  );
}

function Favorites({ waiting }: { waiting: ReviewedEntry[] }) {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const { say, toast } = useSaid();
  const left = waiting.filter((e) => !done.has(e.id));
  const decide = async (ids: string[], show: boolean) => {
    await review(ids, show);
    setDone((d) => new Set([...d, ...ids]));
    recount();
    const what = ids.length === 1 ? 'Entry' : plural(ids.length, 'entry', 'entries');
    say(show ? `${what} added to favorites` : `${what} left out`);
  };
  return (
    <>
      {left.length ? (
        <>
          <Toolbar>
            <p className="hint">
              Players see these top entries as past favorites only after you show them.
            </p>
            {left.length > 1 && (
              <Confirm
                icon="check"
                label={`Show all ${left.length}`}
                confirm={`Show ${left.length}`}
                note="Every entry listed here joins its game's favorites."
                run={() =>
                  decide(
                    left.map((e) => e.id),
                    true,
                  )
                }
              />
            )}
          </Toolbar>
          <Items label="Waiting for review">
            {left.map((e) => (
              <Waiting key={e.id} e={e} decide={decide} />
            ))}
          </Items>
        </>
      ) : (
        <Empty title="No favorites to review.">
          Top entries from finished rounds wait here before players see them.
        </Empty>
      )}
      {toast}
    </>
  );
}

function ListedEntry({
  game,
  board,
  e,
  over,
  changed,
}: {
  game: string;
  board: VoteManifest;
  e: Listed;
  over: boolean;
  changed: () => Promise<unknown>;
}) {
  const act = useAction();
  const run = (work: () => Promise<unknown>) =>
    act.run(async () => {
      await work();
      await changed();
      recount();
    });
  const offers = over && !!board.votes.showcase && !e.state && e.votes >= board.votes.minimum;
  return (
    <Item
      article
      label={`${e.author}'s entry`}
      icon={<Avatar name={e.author} player={e.player} />}
      title={e.author}
      to={profilePath(e.player)}
      facts={[outcome(board, e), offers && e.shown && 'Favorite']}
      end={
        (e.state || e.reports > 0) && (
          <>
            {e.reports > 0 && <Tag strong={e.reports > 1}>{plural(e.reports, 'report')}</Tag>}
            {e.state && <Tag strong>{e.state === 'held' ? 'Held for review' : 'Hidden'}</Tag>}
          </>
        )
      }
      actions={
        <>
          <Problem>{act.error}</Problem>
          <div className="actions">
            {offers && (
              <Button small disabled={act.busy} onClick={() => run(() => review([e.id], !e.shown))}>
                {e.shown ? 'Remove from favorites' : 'Add to favorites'}
              </Button>
            )}
            <Button
              small
              kind={e.state ? 'secondary' : 'quiet'}
              disabled={act.busy}
              onClick={() =>
                run(() =>
                  api(`${boardsPath(game)}/${board.id}/hide`, { entry: e.id, hidden: !e.state }),
                )
              }
            >
              {e.state === 'held' ? 'Put back' : e.state ? 'Restore' : 'Hide'}
            </Button>
          </div>
        </>
      }
    >
      <Whole board={board} e={e} />
    </Item>
  );
}

function Sheet({ of: { game, board } }: { of: Game }) {
  const { day: today } = useSession();
  const latest = roundNow(board, Date.now());
  const [day, setDay] = useState(latest?.day);
  const [fresh, setFresh] = useState<EntrySheet>();
  const path = `${boardsPath(game)}/${board.id}/sheet?day=${day}`;
  const loaded = useLoad(path, async () => (day ? api<EntrySheet>(path) : null));
  const round = day ? roundOf(board, day) : null;
  if (!round || !latest) return <Empty icon="clock" title="This game's season hasn't started." />;
  const before = roundBefore(board, round);
  const after = round.day < latest.day ? roundOf(board, platformDay(round.ends + 3600_000)) : null;
  const go = (to: string) => {
    setFresh(undefined);
    setDay(to);
  };
  return (
    <Stack>
      <div className="board-pager">
        <Button
          kind="quiet"
          aria-label="Earlier"
          disabled={!before}
          onClick={() => go(before!.day)}
        >
          <Icon name="prev" />
        </Button>
        <span>{roundLabel(board, round.day, today)}</span>
        <Button kind="quiet" aria-label="Later" disabled={!after} onClick={() => go(after!.day)}>
          <Icon name="next" />
        </Button>
      </div>
      <Load of={loaded}>
        {(first) => {
          const s = fresh?.day === round.day ? fresh : first;
          if (!s) return null;
          return (
            <>
              <Prompt prompt={s.prompt} compact />
              {s.entries.length ? (
                <Items label="Entries in this round">
                  {s.entries.map((e) => (
                    <ListedEntry
                      key={e.id}
                      game={game}
                      board={board}
                      e={e}
                      over={round.closes <= Date.now()}
                      changed={async () => setFresh(await api<EntrySheet>(path))}
                    />
                  ))}
                </Items>
              ) : (
                <Empty icon="edit" title="No entries in this round." />
              )}
              {s.more && (
                <p className="hint">
                  Showing {s.entries.length} entries, with reported and newest ones first.
                </p>
              )}
            </>
          );
        }}
      </Load>
    </Stack>
  );
}

function Rounds({ games }: { games: Game[] }) {
  const [slug, setSlug] = useState(games[0].game);
  const [paused, setPaused] = useState<Record<string, boolean>>({});
  const act = useAction();
  const game = games.find((g) => g.game === slug) ?? games[0];
  const isPaused = (g: Game) => paused[g.game] ?? g.paused;
  return (
    <Stack>
      {games.length > 1 && (
        <div>
          <Pick
            field
            label="Game"
            value={game.game}
            options={games.map((g) => ({
              value: g.game,
              label: isPaused(g) ? `${g.name} (paused)` : g.name,
            }))}
            onChange={(next) => {
              act.setError(null);
              setSlug(next);
            }}
          />
        </div>
      )}
      <div>
        <SwitchRow
          label={`Pause entries in ${game.name}`}
          hint="Players can still play, but new entries aren't kept and judging stops until you resume."
          on={isPaused(game)}
          disabled={act.busy}
          onChange={(next) =>
            act.run(async () => {
              const body: EntryPause = { paused: next };
              await api(`/games/${encodeURIComponent(game.game)}/pause`, body);
              setPaused((p) => ({ ...p, [game.game]: next }));
            })
          }
        />
        <Problem>{act.error}</Problem>
      </div>
      <Sheet key={game.game} of={game} />
    </Stack>
  );
}

export function ReviewDesk() {
  const [tab, setTab] = useState<'favorites' | 'rounds'>('favorites');
  const loaded = useLoad(`review@${tab}`, () => api<EntryDesk>('/showcase/review'), {
    keep: true,
  });
  return (
    <section className="section" aria-label="Entries">
      <Toolbar>
        <Tabs
          segmented
          label="Entries"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'favorites', label: 'Favorites' },
            { id: 'rounds', label: 'By round' },
          ]}
        />
      </Toolbar>
      <Load of={loaded}>
        {(d) =>
          tab === 'favorites' ? (
            <Favorites waiting={d.waiting} />
          ) : d.games.length ? (
            <Rounds games={d.games} />
          ) : (
            <Empty icon="edit" title="No games take entries yet." />
          )
        }
      </Load>
    </section>
  );
}

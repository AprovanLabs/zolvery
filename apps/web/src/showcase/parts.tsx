import { type ReactNode, useEffect, useId, useState } from 'react';
import {
  type Arrival,
  type ArrivalTotals,
  can,
  dailyAction,
  type GameDetail,
  isShareKind,
  offered,
  partsOf,
  profilePath,
  readEntryLink,
  roundNow,
  type SharedEntry,
  type ShareKind,
  type Showcase as Shown,
  type ShownEntry,
  sharedStanding,
  verdict,
} from 'zolvery/platform';
import { cadenceOf, type VoteManifest } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, outsideApp, useApi, useLoad, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { CADENCE, plural } from '../app/format';
import { marked } from '../app/memory';
import { Slot } from '../app/registry';
import { Link, type Params, useSearch, wayBack } from '../app/router';
import {
  Avatar,
  Button,
  ButtonLink,
  Icon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  RowButton,
  Rows,
  Section,
  Spinner,
} from '../app/ui';
import { keepArrival } from '../boards/arrivals';
import { boardsPath } from '../boards/Board';
import { Entry } from '../boards/Entry';
import { roundLabel, until } from '../boards/format';
import { Prompt, Split } from '../boards/Judging';
import { modeFor } from '../boards/shared';
import { TopLine } from '../boards/TopPlace';
import { boardsPage, playPath } from '../play/model';
import { challengePath, entryApi } from './paths';
import { ShareEntry } from './Share';
import './showcase.css';

/** Entries a showcase adds at a time. */
const FEW = 3;

const labelOf = (e: ShownEntry) => `${e.name}'s entry`;

/** One entry as the viewer left it after liking or answering. */
function useEntry<T extends ShownEntry>(given: T) {
  const [after, setAfter] = useState<{ from: T; now: T }>();
  const { busy, error, run } = useAction();
  const e = after?.from === given ? after.now : given;
  const send = (what: 'like' | 'answer', body: object) =>
    run(async () => {
      const now = await api<SharedEntry>(`${entryApi(e.link)}/${what}`, body);
      setAfter({ from: given, now: { ...e, ...now, liked: now.liked, link: e.link } });
    });
  return { e, busy, error, send };
}

function useMay(game: GameDetail, e: ShownEntry) {
  const { actor } = useSession();
  return {
    react: can(actor, 'entry.react', { ownerId: e.player, hidden: game.hidden }),
    play: !!e.playable && !game.hidden && offered(actor, dailyAction(actor), game),
  };
}

/** Where a visitor goes to make an entry of their own. */
function joinPath(game: GameDetail, board: VoteManifest) {
  const mode = modeFor(game, board);
  const now = Date.now();
  const open = (roundNow(board, now)?.ends ?? 0) > now;
  return mode && open ? playPath(game.slug, mode) : playPath(game.slug);
}

const joinLabel = (board: VoteManifest) =>
  board.votes.style === 'play' ? 'Play a full round' : 'Make yours';

/** Whether the viewer was dealt this entry in its round, so no challenge of it exists. */
const dealt = (e: ShownEntry) => !!e.played && e.mine !== null;

function Options({
  game,
  board,
  e,
  own,
  changed,
}: {
  game: GameDetail;
  board: VoteManifest;
  e: ShownEntry;
  own?: boolean;
  changed: () => void;
}) {
  return (
    <Slot
      name="board.entry"
      props={{
        game,
        board,
        day: e.day,
        entry: { ...e, rank: 0, value: 0 },
        ...(own ? { own: e.link } : {}),
        label: own ? 'your entry' : labelOf(e),
        changed,
        hide: () =>
          void api(`${boardsPath(game.slug)}/${board.id}/hide`, {
            entry: e.id,
            hidden: true,
          }).finally(changed),
      }}
    />
  );
}

/** The entry itself, with its answers when it is a split one. */
function Body({
  board,
  e,
  own,
  may,
  busy,
  answer,
  whole,
}: {
  board: VoteManifest;
  e: ShownEntry;
  own?: boolean;
  may: boolean;
  busy: boolean;
  answer: (value: number) => void;
  whole?: boolean;
}) {
  if (board.votes.style === 'split' && partsOf(e.entry).choices)
    return <Split entry={e} busy={busy} cast={may && !own ? answer : undefined} />;
  return (
    <Entry
      entry={e.entry}
      format={board.format}
      whole={whole}
      veiled={!own && !e.played && !e.playable}
    />
  );
}

/** How an entry did, in a few words. */
function told(board: VoteManifest, e: ShownEntry): string {
  if (!e.votes) return '';
  return board.votes.style === 'split'
    ? plural(e.votes, 'answer')
    : verdict(board, e.sum ?? 0, e.votes);
}

function Byline({
  board,
  e,
  own,
  children,
}: {
  board: VoteManifest;
  e: ShownEntry;
  own?: boolean;
  children?: ReactNode;
}) {
  const { day } = useSession();
  const face = (
    <>
      <Avatar name={e.name} player={e.player} />
      <span className="board-name">{own ? 'You' : e.name}</span>
    </>
  );
  return (
    <div className="shown-by">
      {own ? (
        <span className="board-who">{face}</span>
      ) : (
        <Link className="board-who" to={profilePath(e.player)}>
          {face}
        </Link>
      )}
      <small>{roundLabel(board, e.day, day)}</small>
      {children}
    </div>
  );
}

function Like({
  e,
  busy,
  send,
  compact,
  small,
}: {
  e: ShownEntry;
  small?: boolean;
  busy: boolean;
  send: (what: 'like', body: object) => void;
  compact?: boolean;
}) {
  const on = !!e.liked;
  const press = {
    'aria-pressed': on,
    'aria-disabled': busy || undefined,
    onClick: () => send('like', { on: !on }),
  };
  return compact ? (
    <RowButton icon="heart" label={`Like ${labelOf(e)}`} hint="Like" filled={on} {...press} />
  ) : (
    <Button small={small} {...press}>
      <Icon name="heart" filled={on} />
      {on ? 'Liked' : 'Like'}
    </Button>
  );
}

function Card({
  game,
  board,
  given,
  changed,
}: {
  game: GameDetail;
  board: VoteManifest;
  given: ShownEntry;
  changed: () => void;
}) {
  const { e, busy, error, send } = useEntry(given);
  const may = useMay(game, e);
  const split = board.votes.style === 'split';
  const said =
    told(board, e) ||
    (split && may.react && e.mine === null ? 'Choose one to see how others answered.' : '');
  return (
    <article className="board-card shown-card">
      <Byline board={board} e={e}>
        <Options game={game} board={board} e={e} changed={changed} />
      </Byline>
      <Body
        board={board}
        e={e}
        may={may.react}
        busy={busy}
        answer={(value) => send('answer', { value })}
      />
      <Problem>{error}</Problem>
      <div className="shown-foot">
        <small role="status">{said}</small>
        {may.play && !e.played && (
          <ButtonLink kind="secondary" small deeper to={challengePath(game.slug, e.link)}>
            Try it<span className="sr-only">: {labelOf(e)}</span>
          </ButtonLink>
        )}
        <span className="shown-tools">
          {may.react && <Like e={e} busy={busy} send={send} compact />}
          <ShareEntry game={game} board={board} link={e.id} over label={labelOf(e)} compact />
        </span>
      </div>
    </article>
  );
}

/** The best entries of finished rounds. */
export function Showcase({ game, board, inline }: Slots['board.showcase']) {
  const { actor, day } = useSession();
  const title = useId();
  const path = `${boardsPath(game.slug)}/${board.id}/showcase`;
  const loaded = useLoad(`${path}@${actor.id}.${day}`, () => api<Shown>(path), { keep: true });
  const [count, setCount] = useState(FEW);
  const all = loaded.status === 'ready' ? loaded.data.entries : [];
  if (!all.length) return null;
  const style = board.votes.style;
  return (
    <section
      className="board-votes judging showcase"
      data-inline={inline || undefined}
      aria-labelledby={title}
    >
      <div className="board-votes-head">
        <h2 id={title}>Favorites from past rounds</h2>
        {(style === 'split' || all[0].playable) && (
          <p className="muted">
            {style === 'split' ? 'Answer' : 'Play'} for fun. Results stay as they are.
          </p>
        )}
      </div>
      {all.slice(0, count).map((e) => (
        <Card key={e.id} game={game} board={board} given={e} changed={loaded.retry} />
      ))}
      {count < all.length && (
        <div className="actions board-next">
          <Button kind="quiet" onClick={() => setCount(count + FEW)}>
            More favorites
          </Button>
        </div>
      )}
    </section>
  );
}

/** Tells the server once that this tab arrived through a shared link. */
function useArrival(link: string, e: SharedEntry | undefined) {
  const ref = new URLSearchParams(useSearch()).get('ref');
  const game = e && !e.own ? e.game : null;
  useEffect(() => {
    if (!game) return;
    const keyed = !!readEntryLink(link)?.key;
    if (keyed) keepArrival(game, link);
    const kind = isShareKind(ref) ? ref : undefined;
    if ((!keyed && !kind) || marked(`came.${link}`, false)) return;
    marked(`came.${link}`, true);
    const body: Arrival = kind ? { ref: kind } : {};
    api(`${entryApi(link)}/arrive`, body).catch(() => {});
  }, [game, link, ref]);
}

function Shared({
  game,
  given,
  changed,
}: {
  game: GameDetail;
  given: SharedEntry;
  changed: () => void;
}) {
  const { e, busy, error, send } = useEntry(given);
  const { board, own } = e;
  const may = useMay(game, e);
  const split = board.votes.style === 'split';
  const place = e.place && sharedStanding(e.place.rank, e.place.total);
  const tries = may.play && !e.played;
  const said = told(board, e);
  const share = (
    <ShareEntry
      game={game}
      board={board}
      link={e.link}
      own={own}
      over={!e.round.sealed}
      label={labelOf(e)}
    />
  );
  const results = boardsPage(
    game.slug,
    board.id,
    !!e.round.sealed,
    e.round.sealed ? undefined : e.day,
  );
  return (
    <main className="column shared-entry">
      {place && (
        <TopLine>
          <b>{place}</b>
        </TopLine>
      )}
      <Prompt prompt={e.round.prompt} />
      <article className="board-card shown-card">
        <Byline board={board} e={e} own={own}>
          <Options game={game} board={board} e={e} own={own} changed={changed} />
        </Byline>
        <Body
          board={board}
          e={e}
          own={own}
          may={may.react}
          busy={busy}
          whole
          answer={(value) => send('answer', { value })}
        />
        <Problem>{error}</Problem>
        <div className="shown-foot">
          <small role="status">
            {said ||
              (split && may.react && e.mine === null
                ? 'Choose one to see how others answered.'
                : e.round.sealed
                  ? `Results ${until(e.round.closes)}`
                  : '')}
          </small>
          <span className="actions">
            {may.react && <Like e={e} busy={busy} send={send} small />}
            {share}
          </span>
        </div>
      </article>
      {own && !!e.likes && (
        <p className="muted shared-likes">
          <Icon name="heart" filled />
          {plural(e.likes, 'person', 'people')} liked this. Only you see that.
        </p>
      )}
      <div className="actions-even">
        {own ? (
          <ButtonLink kind="secondary" to={results}>
            {e.round.sealed ? 'See this round' : 'See results'}
          </ButtonLink>
        ) : tries ? (
          <ButtonLink to={challengePath(game.slug, e.link)}>Try it</ButtonLink>
        ) : (
          <>
            <ButtonLink to={joinPath(game, board)}>{joinLabel(board)}</ButtonLink>
            {may.play && !dealt(e) && (
              <ButtonLink kind="secondary" to={challengePath(game.slug, e.link)}>
                See how you did
              </ButtonLink>
            )}
          </>
        )}
      </div>
      {!own && (
        <p className="muted shared-about">
          {game.manifest.description}{' '}
          {tries ? (
            <Link className="text-link" to={joinPath(game, board)}>
              {joinLabel(board)}
            </Link>
          ) : (
            !e.round.sealed && (
              <Link className="text-link" to={results}>
                See all results
              </Link>
            )
          )}
        </p>
      )}
    </main>
  );
}

const Gone = () => (
  <Page narrow>
    <Notice title="That entry is gone" action={<ButtonLink to="/">See all games</ButtonLink>}>
      It may have been taken down, or the link is incomplete.
    </Notice>
  </Page>
);

export function EntryPage({ params: { link } }: { params: Params }) {
  const { actor } = useSession();
  const known = !!readEntryLink(link);
  const loaded = useLoad(
    `${link}@${actor.id}`,
    async () => {
      if (!known) return null;
      try {
        const e = await api<SharedEntry>(entryApi(link));
        const game = await api<GameDetail>(`/games/${encodeURIComponent(e.game)}`);
        return { e, game };
      } catch (err) {
        if (err instanceof ApiFailure && err.status === 404 && !outsideApp(err)) return null;
        throw err;
      }
    },
    { keep: true },
  );
  const found = loaded.status === 'ready' ? loaded.data : null;
  useArrival(link, found?.e);
  if (loaded.status === 'ready' && !found) return <Gone />;
  if (!found)
    return (
      <Page narrow>
        <Load of={loaded} loading={<Spinner />}>
          {() => null}
        </Load>
      </Page>
    );
  const { e, game } = found;
  const back = wayBack({ to: playPath(game.slug), label: 'Back to game' }, (path) =>
    /^\/(play|boards)\//.test(path) ? 'Back' : null,
  );
  return (
    <Page
      narrow
      title={game.manifest.name}
      icon={game.icon}
      // Someone who came from a chat sees where they landed.
      back={e.own || back.steps ? back : undefined}
    >
      <Shared key={e.id} game={game} given={e} changed={loaded.retry} />
    </Page>
  );
}

/** Under a finished challenge: what others made of the entry, and where to go next. */
export function AfterChallenge({ game }: Slots['game.result']) {
  const link = new URLSearchParams(useSearch()).get('entry') ?? '';
  const loaded = useApi<SharedEntry>(entryApi(link));
  if (loaded.status !== 'ready') return null;
  return <After game={game} given={loaded.data} />;
}

function After({ game, given }: { game: GameDetail; given: SharedEntry }) {
  const { e, busy, error, send } = useEntry(given);
  const may = useMay(game, e);
  const said = told(e.board, e);
  const now = CADENCE[cadenceOf(game.manifest)].own;
  const join = joinPath(game, e.board);
  // Whoever came from that match goes back to it.
  const came = !!wayBack({ to: '', label: '' }, (path) =>
    path === playPath(game.slug) ? 'Back' : null,
  ).to;
  return (
    <div className="board-outcome">
      <p className="muted">
        {said ? `${labelOf(e)} · ${said}` : 'This was just for fun. No results changed.'}
      </p>
      <Problem>{error}</Problem>
      <div className="actions-even">
        {!came && <ButtonLink to={join}>Play {now} game</ButtonLink>}
        {may.react && <Like e={e} busy={busy} send={send} />}
      </div>
    </div>
  );
}

const KINDS: Record<ShareKind, string> = {
  entry: 'shared after entering',
  result: 'shared with results',
  fan: 'shared by others',
};

/** Visits through shared links, for moderators. */
export function Arrivals() {
  const loaded = useApi<ArrivalTotals>('/arrivals');
  if (loaded.status !== 'ready' || !loaded.data.rows.length) return null;
  const { days, rows } = loaded.data;
  const games = new Map<string, { name: string; visits: number; parts: string[] }>();
  for (const r of rows) {
    const g = games.get(r.game) ?? { name: r.name, visits: 0, parts: [] };
    g.visits += r.visits;
    g.parts.push(`${r.visits} ${KINDS[r.kind] ?? r.kind}`);
    games.set(r.game, g);
  }
  return (
    <Section title="Visits from shared entries" aside={`Last ${days} days`}>
      <Rows>
        {[...games]
          .sort((a, b) => b[1].visits - a[1].visits)
          .map(([slug, g]) => (
            <Row
              key={slug}
              to={boardsPage(slug)}
              title={g.name}
              detail={g.parts.join(' · ')}
              status={plural(g.visits, 'visit')}
            />
          ))}
      </Rows>
    </Section>
  );
}

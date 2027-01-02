// Lists of entries and the mode that plays them, for any kind of series.
import { useState, useSyncExternalStore } from 'react';
import {
  type Entitlement,
  type GameDetail,
  offered,
  plansOf,
  type SeriesEntry,
  type SeriesPage,
  type StartReplay,
  signInPath,
  upgradeFor,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, shared, useApi, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { Slot } from '../app/registry';
import { Link, type Params } from '../app/router';
import { previews } from '../app/shell';
import { type HostSource, Unavailable } from '../app/sources';
import { Button, Icon, Load, Notice, Page, Problem, Row, Rows, Section, Strip } from '../app/ui';
import { SignIn } from '../boards/Board';
import { liveHost, liveOf, needsTerms, start } from '../boards/live';
import { discarding, EndMenu } from '../play/ending';
import { playPath } from '../play/model';
import { ResumeList, ResumeRow } from '../play/resume';
import { entryStatus, groupBy, type SeriesView } from './entries';
import './archive.css';

const FEW = 5;
const PAGE = 28;

const offers = (view: SeriesView, game: GameDetail, actor: Parameters<HostSource['offers']>[1]) =>
  view.exists(game) && offered(actor, 'game.rank', game);

/** The mode that plays entries of a series. `opened` hears which entry each match plays. */
function entrySource(view: SeriesView, opened: (match: string, key: string) => void): HostSource {
  const { words } = view;
  return {
    id: view.id,
    label: view.label,
    exists: view.exists,
    offers: (game, actor) => offers(view, game, actor),
    linked: (game) => ({ to: view.page(game.slug), label: words.title, more: words.more }),
    async ahead(game, { query }) {
      const key = query.get(view.param);
      if (!key || !view.valid(key)) return 'closed';
      const { entries } = await view.load(game.slug, 1, view.from(key));
      const entry = entries.find((e) => e.key === key);
      if (entry?.played || entry?.replay) return 'begun';
      return entry && !entry.locked ? 'new' : 'closed';
    },
    async open(game, { fresh, query, onError }) {
      const key = query.get(view.param);
      const missing = () => new Unavailable(...words.missing);
      if (!key || !view.valid(key)) throw missing();
      try {
        const body: StartReplay = { fresh };
        const m = await start(body, view.api(game.slug, key));
        opened(m.id, key);
        return { host: liveHost(m, onError, undefined, true), frame: m.frame, version: m.version };
      } catch (e) {
        if (e instanceof ApiFailure && e.code === 'terms') throw needsTerms(words.terms);
        if (e instanceof ApiFailure && e.status === 404) throw missing();
        // The upgrade slot explains this one.
        if (e instanceof ApiFailure && e.code === 'plan' && view.unlock)
          throw new Unavailable(words.locked[0], '', undefined, view.unlock);
        if (e instanceof ApiFailure && e.status === 403) throw new Unavailable(...words.locked);
        throw e;
      }
    },
  };
}

interface Props {
  view: SeriesView;
  game: GameDetail;
}

/** Discards the unfinished replay of `key`. */
const discard = (view: SeriesView, game: GameDetail, key: string, then: () => void) =>
  discarding(
    view.label.toLowerCase(),
    `You'll lose your progress in this ${view.label.toLowerCase()}. You can start it again anytime.`,
    async () => {
      await api(view.api(game.slug, key), {}, 'DELETE');
      then();
    },
  );

function Entries({
  view,
  game,
  entries,
  grouped = false,
  onDiscard,
}: Props & {
  entries: SeriesEntry[];
  grouped?: boolean;
  /** Offers to discard unfinished replays, and hears which one went. */
  onDiscard?: (key: string) => void;
}) {
  const { actor, signIn, day: today } = useSession();
  const can = offers(view, game, actor);
  return (
    <Rows>
      {entries.map((e) => {
        const { detail, status, strong } = entryStatus(e, game.manifest, view.words.finished);
        const to = view.play(game.slug, e.key);
        const open = can ? to : !actor.hidden && signIn ? signInPath(to) : undefined;
        return (
          <Row
            key={e.key}
            to={e.locked ? undefined : open}
            icon={view.tile(e.key)}
            title={e.title ?? view.name(e.key, today, grouped)}
            detail={
              e.title ? (
                <>
                  {view.name(e.key, today, grouped)}
                  {detail && ` · ${detail}`}
                </>
              ) : (
                detail
              )
            }
            status={
              e.locked ? (
                <span className="archive-locked">
                  <Icon name="lock" size={13} />
                  {status}
                </span>
              ) : (
                status
              )
            }
            strong={strong}
            actions={
              onDiscard &&
              can &&
              !e.locked &&
              e.replay?.status === 'open' && (
                <EndMenu
                  of={`${view.label.toLowerCase()} from ${view.short(e.key)}`}
                  title={view.words.banner(view.short(e.key))}
                  to={to}
                  end={discard(view, game, e.key, () => onDiscard(e.key))}
                />
              )
            }
          />
        );
      })}
    </Rows>
  );
}

const AccessNote = ({ note, unlock }: { note?: string; unlock?: Entitlement }) =>
  note ? (
    <p className="hint archive-note">
      {note}
      {unlock && (
        <>
          {' '}
          <Slot name="upgrade" props={{ action: unlock }} />
        </>
      )}
    </p>
  ) : null;

/** Whether the offer stands where the locked entries begin. */
function useInline({ note, unlock }: SeriesPage) {
  const { actor } = useSession();
  return (
    !!note &&
    !!unlock &&
    previews() &&
    plansOf(actor).upsells.archive &&
    !!upgradeFor(actor, unlock)
  );
}

function List({ view, game, first }: Props & { first: SeriesPage }) {
  const [entries, setEntries] = useState(first.entries);
  const [next, setNext] = useState(first.next);
  const { busy, error, run } = useAction();
  const { words, group } = view;
  const inline = useInline(first);
  if (!entries.length) return <Notice title={words.empty[0]}>{words.empty[1]}</Notice>;
  const dropped = (key: string) =>
    setEntries((all) => all.map((e) => (e.key === key ? { ...e, replay: undefined } : e)));
  const more = () =>
    run(async () => {
      const page = await view.load(game.slug, PAGE, next!);
      setEntries([...entries, ...page.entries]);
      setNext(page.next);
    });
  const list = (some: SeriesEntry[], under?: string) =>
    group ? (
      groupBy(some, (e) => group(e.key)).map((g, i) => {
        const rows = (
          <Entries
            key={g.title}
            view={view}
            game={game}
            entries={g.items}
            grouped
            onDiscard={dropped}
          />
        );
        return i === 0 && g.title === under ? (
          rows
        ) : (
          <Section key={g.title} title={g.title}>
            {rows}
          </Section>
        );
      })
    ) : (
      <Entries view={view} game={game} entries={some} onDiscard={dropped} />
    );
  const cut = inline && first.unlock ? entries.findIndex((e) => e.locked) : -1;
  const plain = <AccessNote note={first.note} unlock={first.unlock} />;
  return (
    <>
      <h2 className="heading">{words.title}</h2>
      <p className="muted">{words.about}</p>
      <SignIn label="Sign in">You need an account to play these.</SignIn>
      {cut < 0 && plain}
      {cut < 0 ? (
        list(entries)
      ) : (
        <>
          {list(entries.slice(0, cut))}
          <Slot
            name="upgrade"
            props={{
              action: first.unlock!,
              at: 'archive',
              card: words.offer,
              note: first.note,
              otherwise: plain,
            }}
          />
          {list(entries.slice(cut), cut > 0 ? group?.(entries[cut - 1].key) : undefined)}
        </>
      )}
      <Problem>{error}</Problem>
      {next && (
        <Button className="archive-more" disabled={busy} onClick={more}>
          {words.next}
        </Button>
      )}
    </>
  );
}

function Loaded({ view, game }: Props) {
  const { actor, day } = useSession();
  const loaded = useLoad(`${view.page(game.slug)} ${actor.id} ${actor.plan} ${day}`, () =>
    view.load(game.slug, PAGE),
  );
  return <Load of={loaded}>{(first) => <List view={view} game={game} first={first} />}</Load>;
}

/** Everything the web app shows for one kind of series. */
export function seriesParts(view: SeriesView) {
  // One match is on screen at a time.
  let shown = { match: '', key: '' };
  const source = entrySource(view, (match, key) => {
    shown = { match, key };
  });
  const { words } = view;

  // Both parts of the setup screen share one request.
  const latest = shared<SeriesPage>((key) => view.load(key.split(' ')[0], FEW), 500);
  // Discarding a replay has both read again.
  let changes = 0;
  const hearing = new Set<() => void>();
  const hear = (l: () => void) => {
    hearing.add(l);
    return () => void hearing.delete(l);
  };
  const changed = () => {
    latest.forget();
    changes++;
    for (const l of hearing) l();
  };
  function useLatest(game: GameDetail) {
    const { actor, day } = useSession();
    const n = useSyncExternalStore(hear, () => changes);
    const key = `${game.slug} ${actor.id} ${actor.plan} ${day}`;
    return useLoad(`${key} ${n}`, () => latest.get(key), { keep: true });
  }

  function Recent({ game }: { game: GameDetail }) {
    const loaded = useLatest(game);
    // A server without this series, or a game without entries, shows nothing here.
    if (loaded.status !== 'ready' || !loaded.data.entries.length) return null;
    const { entries, next, note, unlock } = loaded.data;
    return (
      <Section
        title={words.title}
        aside={
          next && (
            <Link className="text-link" to={view.page(game.slug)}>
              See all
            </Link>
          )
        }
      >
        <Entries view={view} game={game} entries={entries} />
        <AccessNote note={note} unlock={unlock} />
      </Section>
    );
  }

  function Waiting({ game }: { game: GameDetail }) {
    const loaded = useLatest(game);
    const key = loaded.status === 'ready' ? loaded.data.unfinished : undefined;
    if (!key) return null;
    return (
      <ResumeList label={words.waiting}>
        <ResumeRow
          to={view.play(game.slug, key)}
          what={view.label.toLowerCase()}
          about={[words.resume(view.short(key))]}
          end={discard(view, game, key, changed)}
        />
      </ResumeList>
    );
  }

  const More = ({ game }: GameSlot) => (view.exists(game) ? <Recent game={game} /> : null);

  function Resume({ game }: GameSlot) {
    const { actor } = useSession();
    return source.offers(game, actor) ? <Waiting game={game} /> : null;
  }

  function Banner({ host }: GameSlot) {
    const live = liveOf(host);
    if (!live?.archived || live.id !== shown.match) return null;
    const name = words.banner(view.short(shown.key));
    return (
      <Strip end="Not ranked">{live.info?.title ? `${name} · ${live.info.title}` : name}</Strip>
    );
  }

  function SeriesList({ params }: { params: Params }) {
    const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
    const back = { to: playPath(params.slug), label: 'Back to game' };
    if (game.status !== 'ready')
      return (
        <Page narrow back={back}>
          <Load of={game}>{() => null}</Load>
        </Page>
      );
    const g = game.data;
    return (
      <Page narrow title={g.manifest.name} icon={g.icon} back={back}>
        {view.exists(g) ? (
          <main className="column archive">
            <Loaded view={view} game={g} />
          </main>
        ) : (
          <Notice title={words.none[0]}>{words.none[1]}</Notice>
        )}
      </Page>
    );
  }

  return { source, More, Resume, Banner, SeriesList };
}

// The page where players say what they'd like to play and wait for others.
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  type GameSummary,
  hasAccount,
  MATCHMAKING_LIMITS as L,
  LENGTHS,
  MATCH_SIZES,
  MATCH_SKILLS,
  MATCHMAKING_PATH,
  type MatchPace,
  type MatchSearch,
  type MatchSkill,
  type MatchWishes,
  matchBots,
  matchmakingPath,
  needsPlan,
  signInPath,
  suitsMatch,
  tablePath,
  usedUpWords,
  type WaitingRoom,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, explain, useLoad, useSession } from '../app/api';
import { useUsage } from '../app/entitlements';
import { names, plural } from '../app/format';
import { recall } from '../app/memory';
import { Slot } from '../app/registry';
import { navigate, useSearch } from '../app/router';
import { readyCue } from '../app/sound';
import {
  Button,
  ButtonLink,
  Cards,
  ChipsRow,
  Choosing,
  Detail,
  Dialog,
  GameIcon,
  Icon,
  Load,
  Notice,
  optionsOf,
  Page,
  Problem,
  Row,
  Rows,
  Section,
  SelectRow,
  Spinner,
  Strip,
  SwitchRow,
  TextButton,
  WayOut,
} from '../app/ui';
import { type GamePick, GameRows } from '../discovery/rows';
import { Chooser, useGames } from '../home';
import { useAlerts } from '../notifications/state';
import { backFromHere } from '../play/layout';
import { LOCAL } from '../play/local';
import { playPath } from '../play/model';
import { PACES } from '../table/parts';
import { Offer, useNow } from './around';
import {
  aboutGame,
  anyPick,
  clock,
  ENDS,
  fitting,
  gamesWords,
  type Listed,
  lengthsFor,
  lifeOf,
  looking,
  meanwhile,
  opening,
  poolOf,
  rankedFor,
  realtimeFor,
  type Shelf,
  shelfOf,
  sizesFor,
  slowFor,
  tidy,
  wider,
  wishRows,
} from './model';
import { ask, leave, look, useSearchHeld, useSeeker, WISHES } from './store';
import './matchmaking.css';

const TITLE = 'Find players';
const ROOM_MS = 15_000;

export function Room() {
  const { actor, signIn } = useSession();
  const who = useSeeker();
  const query = useSearch();
  const back = useMemo(backFromHere, []);
  return (
    <Page narrow title={TITLE} back={back} replay="show">
      {who && needsPlan(actor, 'table.seek') ? (
        <Slot name="upgrade" props={{ action: 'table.seek', as: 'page' }} />
      ) : who ? (
        <Seated key={who} who={who} />
      ) : !hasAccount(actor) && !actor.hidden && signIn ? (
        <Notice
          title="Sign in to find players"
          action={
            <ButtonLink to={signInPath(MATCHMAKING_PATH + query)}>
              {actor.guest ? 'Create an account' : 'Sign in'}
            </ButtonLink>
          }
        >
          Everyone you get matched with has an account. You can block or report anyone you play
          with.
        </Notice>
      ) : (
        <Notice title="Finding players is off" action={<WayOut />}>
          {actor.hidden
            ? "You can't look for players while your account is hidden."
            : "You can't look for players right now."}
        </Notice>
      )}
    </Page>
  );
}

function Seated({ who }: { who: string }) {
  const games = useGames();
  const held = useSearchHeld(who);
  const room = useLoad(`room:${who}`, () => api<WaitingRoom>('/matchmaking/room'), {
    keep: true,
    renew: 0,
  });
  const { retry } = room;
  const kind = held.search?.state.kind;
  useEffect(() => {
    if (kind !== 'idle' && kind !== 'waiting') return;
    const t = setInterval(() => !document.hidden && retry(), ROOM_MS);
    return () => clearInterval(t);
  }, [kind, retry]);

  if (!held.search)
    return held.error ? (
      <Notice
        title="That didn't load"
        action={<Button onClick={() => void ask(who)}>Try again</Button>}
      >
        {explain(held.error)}
      </Notice>
    ) : (
      <Spinner />
    );
  const search = held.search;
  return (
    <Load of={games}>
      {({ data }) => (
        <Flow
          games={data}
          search={search}
          at={held.at}
          lost={held.lost}
          room={room.status === 'ready' ? room.data : null}
        />
      )}
    </Load>
  );
}

function Flow({
  games,
  search,
  at,
  lost,
  room,
}: {
  games: GameSummary[];
  search: MatchSearch;
  at: number;
  lost: boolean;
  room: WaitingRoom | null;
}) {
  const shelf = useMemo(() => shelfOf(games), [games]);
  const query = useSearch();
  const from = useMemo(() => {
    const q = new URLSearchParams(query);
    return { game: q.get('game'), pace: q.get('pace'), ranked: q.get('ranked') === '1' };
  }, [query]);
  const [draft, setDraft] = useState<MatchWishes | null>(null);
  const [editing, setEditing] = useState(false);
  const s = search.state;
  const wishes = search.wishes;
  useEffect(() => {
    if (s.kind !== 'waiting') setEditing(false);
  }, [s.kind]);

  const start = async (w: MatchWishes) => {
    readyCue();
    setDraft(w);
    // A match found at once leads away, so the address is settled first.
    if (query) navigate(MATCHMAKING_PATH, true);
    const { state } = await look(w);
    setEditing(false);
    if (state.kind === 'matched') return;
    scrollTo(0, 0);
  };
  const offline = lost && <Strip end="">Reconnecting…</Strip>;

  if (s.kind === 'offer')
    return (
      <main className="column seek seek-middle">
        {offline}
        <Offer offer={s.offer} at={at} />
      </main>
    );

  if (s.kind === 'waiting' && wishes) {
    if (editing)
      return (
        <Form
          shelf={shelf}
          room={room}
          value={draft ?? wishes}
          onChange={setDraft}
          onStart={start}
          onCancel={() => setEditing(false)}
        />
      );
    const other =
      from.game &&
      (wishes.games.length
        ? !wishes.games.includes(from.game)
        : !wishes.realtime && shelf.get(from.game)?.match.realtime);
    return (
      <Waiting
        games={games}
        shelf={shelf}
        wishes={wishes}
        s={s}
        at={at}
        offline={offline}
        extra={other ? shelf.get(from.game!) : undefined}
        onChange={start}
        onEdit={() => {
          setDraft(tidy(shelf, wishes));
          setEditing(true);
        }}
      />
    );
  }

  const first = opening(shelf, (!from.game && wishes) || recall(WISHES), from);
  const ended = s.kind === 'idle' && s.ended;
  return (
    <Form
      shelf={shelf}
      room={room}
      value={draft ?? first}
      onChange={setDraft}
      onStart={start}
      top={
        s.kind === 'matched' ? (
          <Section title="Your last match">
            <Rows>
              <Row
                to={tablePath(s.table)}
                icon={<GameIcon src={s.game.icon} name={s.game.title} />}
                title={s.game.title}
                detail={`With ${names(s.others.map((p) => p.name))}`}
                status="Open"
                strong
                hideDetail
              />
            </Rows>
          </Section>
        ) : (
          ended && (
            <Strip
              end={<TextButton onClick={() => void leave().catch(() => {})}>Dismiss</TextButton>}
            >
              {ENDS[ended]}
            </Strip>
          )
        )
      }
    />
  );
}

const PACE_NOTES: Record<MatchPace, string> = {
  live: `You'll have ${L.acceptMs / 1000} seconds to accept when players are found.`,
  unhurried: `The game starts as soon as players are found, even while you're away. Make your first move within a day.`,
  either: `We'll try live first. A turn-based game starts right away, even while you're away.`,
};

function Form({
  shelf,
  room,
  value,
  onChange,
  onStart,
  onCancel,
  top,
}: {
  shelf: Shelf;
  room: WaitingRoom | null;
  value: MatchWishes;
  onChange: (w: MatchWishes) => void;
  onStart: (w: MatchWishes) => Promise<void>;
  onCancel?: () => void;
  top?: ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const [base, setBase] = useState<MatchPace>(value.pace === 'unhurried' ? 'unhurried' : 'live');
  const { busy, error, setError, run } = useAction();
  const w = tidy(shelf, value);
  const set = (more: Partial<MatchWishes>) => {
    setError(null);
    onChange(tidy(shelf, { ...w, ...more }));
  };
  const pool = poolOf(shelf, w);
  const picked = w.games.length ? pool : [];
  const slow = slowFor(pool);
  const sizes = sizesFor(pool, w.pace);
  const lengths = lengthsFor(pool, w.pace);
  const fit = fitting(shelf, w);
  const fits = fit.length;
  const fast = fit.some((g) => g.match.realtime);
  const only = picked.length === 1 ? picked[0].game.manifest : null;
  const bots =
    only && fast
      ? only.squad
        ? 'Computer teammates fill out both teams.'
        : matchBots(only)
          ? 'Computer players join the two of you.'
          : null
      : null;
  const refusal = onCancel ? null : room?.refusal;
  const quota = useUsage('table.matched');
  const spent =
    !!quota && quota.used >= quota.most && refusal === usedUpWords('table.matched', quota.most);
  const card = w.pace === 'either' ? base : w.pace;

  const wanted = (room?.wanted ?? [])
    .filter((x) => {
      const g = shelf.get(x.slug);
      return g && !w.games.includes(x.slug) && suitsMatch(x.slug, g.match, anyPick(w));
    })
    .slice(0, 3);

  const cards = PACES.map((p) => {
    const n = room?.waiting[p.value] ?? 0;
    return n ? { ...p, about: `${p.about} ${n} looking now.` } : p;
  });

  return (
    <main className="column seek">
      <header className="seek-head">
        <h2>{onCancel ? 'Change your search' : 'Find someone to play with'}</h2>
        <p>
          {onCancel
            ? 'You keep your place in line.'
            : "Tell us what you're up for and we'll match you with other players."}
        </p>
      </header>
      {top}

      <Section title="When to play">
        <div className="options">
          {slow ? (
            <>
              <Cards
                label="When to play"
                value={card}
                options={cards}
                onChange={(pace) => {
                  setBase(pace);
                  if (pace !== card) set({ pace });
                }}
              />
              <SwitchRow
                label={card === 'live' ? 'Turn-based is fine too' : 'Live is fine too'}
                on={w.pace === 'either'}
                onChange={(on) => set({ pace: on ? 'either' : card })}
              />
            </>
          ) : (
            <Cards
              label="When to play"
              value="live"
              options={[
                {
                  ...PACES[0],
                  about: `${picked.length === 1 ? 'This game is' : 'These games are'} played live, with everyone there at the same time.`,
                },
              ]}
            />
          )}
        </div>
      </Section>

      <Section
        title="Games"
        aside={
          picked.length > 0 && (
            <TextButton onClick={() => set({ games: [] })}>Play any game</TextButton>
          )
        }
      >
        {picked.length ? (
          <ul className="seek-picked" aria-label="Chosen games">
            {picked.map(({ game: g }) => (
              <li key={g.slug}>
                <GameIcon src={g.icon} name={g.manifest.name} size={26} />
                <span>{g.manifest.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${g.manifest.name}`}
                  onClick={() => set({ games: w.games.filter((x) => x !== g.slug) })}
                >
                  <Icon name="close" size={13} />
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="seek-add" onClick={() => setPicking(true)}>
                <Icon name="plus" size={14} />
                Add games
              </button>
            </li>
          </ul>
        ) : (
          <button type="button" className="seek-any" onClick={() => setPicking(true)}>
            <span className="seek-stack" aria-hidden="true">
              {fitting(shelf, w)
                .sort((a, b) => a.match.order - b.match.order)
                .slice(0, 3)
                .map(({ game: g }) => (
                  <GameIcon key={g.slug} src={g.icon} name={g.manifest.name} size={36} />
                ))}
            </span>
            <span className="seek-any-text">
              <b>Any game</b>
              <small>The quickest way to a match</small>
            </span>
            <span className="seek-choose">Choose</span>
          </button>
        )}
        {!picked.length && realtimeFor(shelf, w) && (
          <div className="options seek-fast">
            <SwitchRow
              label="Include real-time games"
              hint="Fast games like sports and races. Stay until the end."
              on={!!w.realtime}
              onChange={(on) => set({ realtime: on || undefined })}
            />
          </div>
        )}
        {picked.length === 1 && (
          <p className="hint seek-hint">
            {bots && `${bots} `}Add a few more games to find players sooner.
          </p>
        )}
        {wanted.length > 0 && (
          <div className="seek-wanted">
            <p className="hint">Others are looking for</p>
            <ul className="seek-picked" aria-label="Games others are looking for">
              {wanted.map((x) => {
                const g = shelf.get(x.slug)!.game;
                return (
                  <li key={x.slug}>
                    <button
                      type="button"
                      className="seek-add"
                      aria-label={`Add ${g.manifest.name}`}
                      onClick={() => set({ games: [...w.games, x.slug] })}
                    >
                      <GameIcon src={g.icon} name={g.manifest.name} size={22} />
                      {g.manifest.name}
                      <Icon name="plus" size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Section>

      <Section title="Preferences">
        <div className="options">
          {sizes.length > 1 && (
            <ChipsRow
              label="Players"
              options={sizes.map((v) => ({ value: v, label: MATCH_SIZES[v].label }))}
              value={w.sizes}
              onChange={(sizes) => set({ sizes })}
            />
          )}
          {lengths.length > 1 && (
            <ChipsRow
              label="Game length"
              options={optionsOf(LENGTHS, lengths)}
              value={w.lengths}
              onChange={(lengths) => set({ lengths })}
            />
          )}
          <SelectRow<MatchSkill | 'any'>
            label="Your level"
            hint={
              w.skill
                ? "We'll look for players near your level first, then widen the search."
                : undefined
            }
            value={w.skill ?? 'any'}
            options={[{ value: 'any', label: 'Any level' }, ...optionsOf(MATCH_SKILLS)]}
            onChange={(v) => set({ skill: v === 'any' ? null : v })}
          />
          {rankedFor(pool) && (
            <SwitchRow
              label="Ranked"
              hint={w.ranked ? 'Results count on the leaderboard.' : 'Just for fun.'}
              on={w.ranked}
              onChange={(ranked) => set({ ranked })}
            />
          )}
        </div>
      </Section>

      <p className="hint seek-safe">
        <Icon name="shield" size={14} />
        <span>
          Other players see your name and picture once a game starts. You can block or report anyone
          from the table.
          {fast &&
            ' Real-time games are just for fun, and your connection goes through Zolvery so nobody sees your IP address.'}
        </span>
      </p>

      {!onCancel && <Slot name="upgrade" props={{ action: 'table.matched', as: 'meter' }} />}

      <div className="table-dock seek-dock">
        <Problem>{error ?? (spent ? null : refusal)}</Problem>
        <p className="hint" role="status">
          {!fits
            ? 'No games fit these choices.'
            : `${plural(fits, 'game')} ${fits === 1 ? 'fits' : 'fit'}. ${PACE_NOTES[w.pace]}`}
        </p>
        {!fits ? (
          <Button onClick={() => set({ sizes: [], lengths: [], ranked: false })}>
            Clear preferences
          </Button>
        ) : (
          <Button
            kind="primary"
            disabled={busy || !!refusal}
            onClick={() => void run(() => onStart(w))}
          >
            {onCancel ? 'Save changes' : 'Find players'}
          </Button>
        )}
        {onCancel && (
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {picking && (
        <Picker
          shelf={shelf}
          room={room}
          wishes={w}
          onChange={(games) => set({ games })}
          onClose={() => setPicking(false)}
        />
      )}
    </main>
  );
}

function Picker({
  shelf,
  room,
  wishes,
  onChange,
  onClose,
}: {
  shelf: Shelf;
  room: WaitingRoom | null;
  wishes: MatchWishes;
  onChange: (games: string[]) => void;
  onClose: () => void;
}) {
  // Held still while open, so rows don't vanish as choices change.
  const [open] = useState(() => anyPick(wishes));
  const [first] = useState(wishes.games);
  const list = useMemo(
    () =>
      fitting(shelf, open)
        .sort((a, b) => a.match.order - b.match.order)
        .map((g) => g.game),
    [shelf, open],
  );
  const counts = useMemo(
    () => new Map((room?.wanted ?? []).map((x) => [x.slug, x.players])),
    [room],
  );
  const chosen = wishes.games;
  const pick = useMemo<GamePick>(
    () => ({
      to: (g) => matchmakingPath(g.slug),
      chosen,
      detail: (g) => aboutGame(shelf.get(g.slug)!, open),
      status: (g) => (counts.get(g.slug) ? `${counts.get(g.slug)} looking` : undefined),
    }),
    [chosen, shelf, open, counts],
  );
  const full = chosen.length >= L.games;
  const choosing = {
    many: true,
    take(to: string) {
      const slug = new URLSearchParams(to.split('?')[1]).get('game')!;
      if (chosen.includes(slug)) onChange(chosen.filter((s) => s !== slug));
      else if (!full) onChange([...chosen, slug]);
    },
  };
  const among = (slugs: Iterable<string>) =>
    [...slugs].flatMap((s) => list.find((g) => g.slug === s) ?? []);
  const mine = among(first);
  const above = among([...counts.keys()].filter((s) => !first.includes(s))).slice(0, 5);
  return (
    <Dialog
      title="Choose games"
      onClose={onClose}
      footer={
        <>
          <span className="hint seek-count" role="status">
            {full
              ? `That's the most you can pick (${L.games})`
              : chosen.length
                ? `${plural(chosen.length, 'game')} chosen`
                : 'Pick as many as you like'}
          </span>
          {chosen.length > 0 && (
            <Button kind="quiet" onClick={() => onChange([])}>
              Clear
            </Button>
          )}
          <Button kind="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="home seek-picker">
        <Choosing value={choosing}>
          <Chooser
            games={list}
            pick={pick}
            title={mine.length || above.length ? 'All games' : undefined}
          >
            {mine.length > 0 && (
              <Section title="Your picks">
                <GameRows games={mine} pick={pick} />
              </Section>
            )}
            {above.length > 0 && (
              <Section title="Others are looking for">
                <GameRows games={above} pick={pick} />
              </Section>
            )}
          </Chooser>
        </Choosing>
      </div>
    </Dialog>
  );
}

function Waiting({
  games,
  shelf,
  wishes,
  s,
  at,
  offline,
  extra,
  onChange,
  onEdit,
}: {
  games: GameSummary[];
  shelf: Shelf;
  wishes: MatchWishes;
  s: Extract<MatchSearch['state'], { kind: 'waiting' }>;
  at: number;
  offline: ReactNode;
  extra?: Listed;
  onChange: (w: MatchWishes) => Promise<void>;
  onEdit: () => void;
}) {
  const now = useNow();
  const { busy, error, run } = useAction();
  const alerts = useAlerts(true, true);
  const waited = s.waitedMs + Math.max(0, now - at);
  const slow = wishes.pace === 'unhurried';
  const more = waited >= (slow ? 0 : 20_000) ? wider(shelf, wishes) : null;
  const pool = poolOf(shelf, wishes);
  const shown = (
    wishes.games.length
      ? pool
      : [...fitting(shelf, wishes)].sort((a, b) => a.match.order - b.match.order)
  ).slice(0, 5);
  const pastimes = useMemo(() => meanwhile(games, wishes), [games, wishes]);
  const left = Math.max(0, lifeOf(wishes) - waited);
  const change = (w: MatchWishes) => void run(() => onChange(w));
  const days = Math.max(1, Math.ceil(left / 86400_000));

  return (
    <main className="column seek">
      {offline}
      {s.again && <Strip end="">That match didn't happen. You kept your place in line.</Strip>}
      {s.busy && !s.again && (
        <Strip end="">
          {fitting(shelf, wishes).every((g) => g.match.realtime)
            ? "Real-time games are busy right now. You're still in line."
            : "Real-time games are busy right now. We'll keep looking for other games."}
        </Strip>
      )}
      {extra && wishes.games.length < L.games && (
        <Strip
          end={
            <TextButton
              disabled={busy}
              onClick={() =>
                change(
                  wishes.games.length
                    ? { ...wishes, games: [...wishes.games, extra.game.slug] }
                    : tidy(shelf, { ...wishes, pace: 'live', ranked: false, realtime: true }),
                )
              }
            >
              Add it
            </TextButton>
          }
        >
          {extra.game.manifest.name} isn't in this search.
        </Strip>
      )}
      <header className="seek-wait">
        <div className="seek-orbit" aria-hidden="true">
          {shown.map(({ game: g }) => (
            <GameIcon
              key={g.slug}
              src={g.icon}
              name={g.manifest.name}
              size={shown.length === 1 ? 72 : 52}
            />
          ))}
        </div>
        <h2>Looking for players</h2>
        <p role="status">
          {s.others
            ? `${looking(s.others)} right now.`
            : "You're the only one looking right now. We'll match you when someone turns up."}
        </p>
        <div className="seek-clock unselectable">
          <b>
            <span className="sr-only">Waited </span>
            {clock(waited)}
          </b>
          <small>
            {slow || left > 3600_000
              ? `We'll keep looking for up to ${plural(days, 'day')}`
              : `We'll keep looking for ${Math.max(1, Math.ceil(left / 60_000))} more min`}
          </small>
        </div>
        <p className="hint">
          {slow
            ? alerts === 'on'
              ? "You can close Zolvery. We'll notify you when your game starts."
              : 'You can close Zolvery. Your game will show up with your other games.'
            : wishes.pace === 'either'
              ? `Accept a live game within ${L.acceptMs / 1000} seconds. A turn-based game starts even while you're away.`
              : `Keep Zolvery open. You'll have ${L.acceptMs / 1000} seconds to accept.`}
        </p>
        <div className="actions">
          <Button disabled={busy} onClick={onEdit}>
            Change
          </Button>
          <Button kind="quiet" disabled={busy} onClick={() => void run(leave)}>
            Stop looking
          </Button>
        </div>
        <Problem>{error}</Problem>
      </header>

      <Slot name="alerts.offer" props={{ ask: 'Get notified when players are found' }} />

      {more && (
        <div className="seek-more">
          <p>{more.about}</p>
          <Button small disabled={busy} onClick={() => change(more.wishes)}>
            {more.label}
          </Button>
        </div>
      )}

      {!slow && pastimes.length > 0 && (
        <Section title="Play while you wait">
          <GameRows
            games={pastimes}
            detail={(g) =>
              wishes.games.includes(g.slug) && g.manifest.hasBot && g.manifest.seats.max > 1
                ? 'Practice against the computer'
                : g.meta?.length
                  ? LENGTHS[g.meta.length]
                  : g.manifest.description
            }
            pick={{ to: (g) => playPath(g.slug, LOCAL) }}
          />
        </Section>
      )}

      <Section title="Your search">
        <Detail label="Games">{gamesWords(shelf, wishes)}</Detail>
        {wishRows(wishes).map(([label, v]) => (
          <Detail key={label} label={label}>
            {v}
          </Detail>
        ))}
      </Section>
    </main>
  );
}

// Entries: widgets that show a player's own turn-based matches.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  APP_PAGES,
  WIDGET_CONTRACT as C,
  inApp,
  isWidgetAction,
  isWidgetId,
  LATEST_WIDGET,
  tablePath,
  tableWidget,
  turnKey,
  turnPath,
  type WidgetAction,
  type WidgetCard,
  type WidgetFeel,
  type WidgetListing,
  type WidgetPicture,
  type WidgetSame,
  type WidgetState,
} from 'zolvery/platform';
import { joinSentences, type Move } from 'zolvery/runtime';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { cache, serializer } from '../core/shared';
import { MOVES } from '../matches/caller';
import { MATCHES } from '../matches/service';
import type { BoardArt } from '../previews';
import { aside, summarize } from '../previews/summary';
import { type RecentTable, TABLES } from '../tables/events';
import { clip } from '../tables/words';
import { WIDGET_KEYS, type WidgetHolder } from '../widgetkeys/service';
import { type Visit, WIDGET_PUSH } from '../widgetpush/service';
import { type admission, busy } from './admit';
import type { Boards } from './boards';
import {
  after,
  briefStanding,
  choose,
  endingFor,
  isMine,
  listedAs,
  ordered,
  REMATCH_WORDS,
  type Seen,
  seatOf,
  settled,
  standing,
  titleFor,
} from './choose';
import {
  type Chrome,
  type Facts,
  glanceLayout,
  gridLayout,
  type Held,
  type Laid,
  type Layout,
  type Look,
  passing,
  type Screen,
} from './layout';
import { type listings, WATCH_LINE } from './listing';
import { coverLayout, type Minis, miniLayout, onWatch, shapeOf, staged } from './mini';
import { vault } from './seal';

/** What a device keeps between requests. */
interface Kept {
  /** The holder and the entry it was made for. */
  who: string;
  entry: string;
  /** A digest of what was shown. */
  shown: string;
  seen?: Seen & { held: Held; layout: string; plays: boolean };
}

/** What is remembered of a drawn board. */
type Drawn = Omit<Laid, 'move' | 'draw'> & {
  layout: string;
  plays: boolean;
  drawn: WidgetPicture;
};

const BLANK =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';

const CARDS = {
  signedOut: { icon: 'signin', title: 'Play friends here', text: 'Tap to open Zolvery' },
  empty: { icon: 'play', title: 'No games going', text: 'Tap to invite a friend' },
  ended: { icon: 'info', title: 'This game has ended', text: 'Tap to see your games' },
} satisfies Record<string, WidgetCard>;

const WATCH_CARDS = {
  signedOut: { icon: 'signin', title: 'Play friends here', text: 'Sign in on your iPhone' },
  empty: { icon: 'play', title: 'No games going', text: 'Invite a friend from your iPhone' },
  ended: { icon: 'info', title: 'This game has ended', text: 'See your games on your iPhone' },
} satisfies Record<string, WidgetCard>;

const NEXT: WidgetAction = { id: 'next', icon: 'next', label: 'Next game' };
const REMATCH: WidgetAction = {
  id: 'rematch',
  icon: 'again',
  label: 'Rematch',
  strong: true,
};

const digest = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('base64url').slice(0, 16);

/** `seconds`, varied by up to a tenth so widgets don't all ask together. */
const spread = (seconds: number) =>
  Math.min(C.refreshMax, Math.max(C.refreshMin, Math.round(seconds * (0.9 + Math.random() * 0.2))));

const TABLE = /^_table_([A-Za-z0-9_-]+)$/;
const isEntry = (id: string) => id === LATEST_WIDGET || TABLE.test(id);
const unoffered = () => new HttpError(404, 'This widget is not available');

/** Only the errors the contract names reach an entry's client. */
function told(e: unknown): unknown {
  if (e instanceof HttpError && (e.status === 401 || e.status === 404 || e.status === 429))
    return e;
  if (!passing(e)) console.error(e);
  return busy();
}
const guard = <T>(work: Promise<T>) =>
  work.catch((e) => {
    throw told(e);
  });

/** Whether a refusal of a move or rematch only means the board should be shown again. */
const refused = (e: unknown) => e instanceof HttpError && e.status < 500 && e.status !== 429;

export async function entries(
  app: App,
  o: {
    draw: BoardArt;
    admit: ReturnType<typeof admission>;
    listing: ReturnType<typeof listings>;
    boards: Boards;
    minis: Minis;
  },
) {
  const L = BUDGET.widgetMatches;
  const { draw, admit, listing } = o;
  const matches = app.services.get(MATCHES);
  const tables = app.services.get(TABLES);
  const sealed = vault<Kept>(await matches.key('widget-entries'), 16 * 1024);
  const perKey = limiter(L.perKeyMinute, 60_000);
  const one = serializer();
  const layouts: Layout[] = [
    miniLayout(matches, draw, o.minis, o.boards),
    coverLayout(draw, o.minis),
    gridLayout(matches, (v) => app.catalog.rules(v), draw, o.boards),
    glanceLayout(draw),
  ];
  const cardsFor = (s: Screen) => (onWatch(s) ? WATCH_CARDS : CARDS);
  const pictures = cache<string, Drawn>(L.pictures);
  /** Moves just played from here, so a retry of one isn't called stale. */
  const landed = cache<string, Move>(L.landed);
  const faces = cache<string, string>(L.faces);

  /** Whose matches this request reaches, or null for a visitor. */
  async function holderOf({ req, actor }: Ctx): Promise<WidgetHolder | null> {
    const keys = app.services.find(WIDGET_KEYS);
    if (!keys) return null;
    const h = (await keys.bearer(req)) ?? (await keys.session(actor, req));
    if (h) perKey(h.id);
    return h;
  }

  const recent = async (h: WidgetHolder, limit = L.looked) => {
    const all = await tables.recent(h.actor, { endedSince: Date.now() - L.endedMs, limit });
    const me = h.actor.id!;
    return ordered(
      all
        .filter(
          (t) =>
            inApp(t.game) &&
            t.brief.match &&
            seatOf(t.brief.match, me) >= 0 &&
            isWidgetId(tableWidget(t.brief.id)),
        )
        .map(settled),
      me,
    );
  };

  /** Matches for a watch, those that can be played there first. */
  async function watchList(h: WidgetHolder, screen: Screen): Promise<WidgetListing[]> {
    const me = h.actor.id!;
    const all = await Promise.all(
      (await recent(h)).map(async (t) => ({
        t,
        fits: !t.ranked && staged(await o.minis.listing(t.game.version, t.game.manifest), screen),
      })),
    );
    all.sort((a, b) => Number(b.fits) - Number(a.fits));
    return Promise.all(
      all.slice(0, C.tables).map(({ t, fits }) => {
        const m = t.brief.match!;
        const seat = seatOf(m, me);
        return listing.tableListing(t.game, {
          table: t.brief.id,
          name: listedAs(t.brief, seat),
          path: tablePath(t.brief.id),
          subtitle: fits || m.winners ? briefStanding(m, seat, WATCH_LINE) : 'On iPhone',
          strong: fits && isMine(t, me),
        });
      }),
    );
  }

  async function list(h: WidgetHolder, screen: Screen): Promise<WidgetListing[]> {
    if (onWatch(screen)) return watchList(h, screen);
    const mine = (await recent(h)).slice(0, C.tables);
    return Promise.all([
      listing.latestListing(),
      ...mine.map((t) => {
        const m = t.brief.match!;
        const me = seatOf(m, h.actor.id!);
        const { short } = standing(m, me);
        return listing.tableListing(t.game, {
          table: t.brief.id,
          name: listedAs(t.brief, me),
          path: tablePath(t.brief.id),
          subtitle: t.ranked && !m.winners ? `${short} · Ranked` : short,
          strong: isMine(t, h.actor.id!),
          turn: turnKey(m.id, m.seq),
        });
      }),
    ]);
  }

  async function card(
    base: Pick<Kept, 'who' | 'entry'>,
    was: Kept | null,
    c: WidgetCard,
    quiet: boolean,
  ): Promise<WidgetState | WidgetSame> {
    const shown = digest(c);
    const refresh = spread(L.idle);
    if (quiet && was?.shown === shown) return { v: 1, same: true, refresh };
    return {
      v: 1,
      game: await listing.shownListing(base.entry, null, {
        name: 'Zolvery',
        path: APP_PAGES.turns,
      }),
      token: sealed.seal({ ...base, shown }),
      image: BLANK,
      rows: 1,
      cols: 1,
      taps: [],
      holding: false,
      labels: [c.title],
      status: c.title,
      over: false,
      won: false,
      refresh,
      action: null,
      card: c,
    };
  }

  function actionFor(t: RecentTable, all: RecentTable[], me: string, pinned: boolean) {
    const m = t.brief.match!;
    const others = pinned ? [] : all.filter((x) => x.brief.id !== t.brief.id);
    if (m.winners && others.some((x) => isMine(x, me))) return { ...NEXT, strong: true as const };
    if (m.winners && t.rematch) return REMATCH;
    return others.length ? NEXT : null;
  }

  async function face(t: RecentTable, seat: number, id: string | null) {
    const s = t.brief.match!.seats[seat];
    const k = JSON.stringify([id, s.name, seat, !!s.open]);
    const kept = faces.get(k);
    if (kept) return kept;
    const px = id ? await draw.pixels(id) : null;
    const png = draw
      .face({ name: s.name, seat, face: px, open: !!s.open }, BUDGET.widgets.pieceSide)
      .toString('base64');
    if (!id || px) faces.set(k, png);
    return png;
  }

  async function lay(l: Look, only?: string): Promise<{ layout: Layout; laid: Laid } | null> {
    for (const layout of layouts) {
      if (only && layout.name !== only) continue;
      const laid = await layout.look(l);
      if (laid) return { layout, laid };
    }
    return null;
  }

  async function answer(
    req: IncomingMessage,
    h: WidgetHolder,
    entry: string,
    was: Kept | null,
    cell: number | null,
    action: string | null,
    screen: Screen,
    visit: Visit | null,
  ): Promise<WidgetState | WidgetSame> {
    const shape = shapeOf(screen);
    const watch = onWatch(screen);
    const cards = cardsFor(screen);
    const me = h.actor.id!;
    const base = { who: h.id, entry };
    const pinned = TABLE.exec(entry)?.[1];
    const tapped = cell !== null || action !== null;
    const quiet = !!was && !tapped;
    const moves = app.services.get(MOVES);
    const seen = was?.seen;

    const load = async () => {
      const all = await recent(h, pinned ? 50 : L.looked);
      return pinned ? all.filter((t) => t.brief.id === pinned) : all;
    };
    let all = await load();
    const find = () => all.find((t) => t.brief.id === seen?.table);
    let t = (tapped && find()) || choose(all, me, seen ?? null);
    let note: string | undefined;
    let touched = seen?.touched ?? 0;
    if (tapped) touched = Date.now();

    const same = () =>
      !!t && !!seen && t.brief.id === seen.table && t.brief.match!.id === seen.match;
    if (tapped && !same()) note = 'Board updated';

    if (action && t && same()) {
      const offered = actionFor(t, all, me, !!pinned);
      if (action === NEXT.id && !pinned) t = after(all, t.brief.id);
      else if (action === REMATCH.id && offered?.id === REMATCH.id) {
        try {
          visit?.acting(t.brief.id, seen!.match);
          await tables.rematch(h.actor, req, t.brief.id, seen!.match);
        } catch (e) {
          if (!refused(e)) throw e;
        }
        all = await load();
        t = find() ?? choose(all, me, null);
      }
    }

    const answered = async (match?: string) =>
      visit?.done({ all: !pinned && !tapped, match }).catch((e) => console.error(e));
    if (!t) {
      await answered();
      return card(base, was, pinned ? cards.ended : cards.empty, quiet);
    }
    let found = await tables.read(h.actor, t.brief.id);
    if (!found?.record?.match || !found.brief.match || seatOf(found.brief.match, me) < 0) {
      // The table closed between the two reads.
      if (pinned) return card(base, was, cards.ended, quiet);
      throw busy();
    }
    const take = () => {
      const f = found!;
      t = settled({ ...t!, brief: f.brief, game: f.game, ranked: t!.ranked || !f.record!.casual });
      return { record: f.record!, match: t.brief.match!, me: seatOf(t.brief.match!, me) };
    };
    let now = take();
    const allowed = () => !t!.ranked && moves.allowed(h.actor, now.record, t!.game);
    const look = (held: Held, c: number | null): Look => ({
      ...now,
      watch: !allowed(),
      held,
      cell: c,
      screen,
      art: t!.game.version,
    });
    const work = <T>(fn: () => Promise<T>) => admit(req, `entry:${h.id}`, fn, !tapped);
    const reread = async () => {
      found = await tables.read(h.actor, t!.brief.id);
      if (!found?.record?.match || !found.brief.match) throw busy();
      now = take();
      if (now.match.winners) {
        all = await load();
        const fresh = find();
        if (fresh) t = { ...t!, rematch: fresh.rematch, ended: fresh.ended };
      }
    };

    /** Plays one move at exactly the move number shown. True when it landed. */
    const play = async (move: Move) => {
      visit?.acting(t!.brief.id, now.record.id);
      const r = await work(() =>
        moves.play(h.actor, req, now.record.id, move, now.match.seq),
      ).catch((e) => {
        if (refused(e)) return null;
        throw e;
      });
      await reread();
      return r;
    };

    let got: Awaited<ReturnType<typeof lay>> = null;
    let held =
      same() && seen!.seq === now.match.seq
        ? seen!.held
        : same() && seen!.held
          ? (layouts.find((l) => l.name === seen!.layout)?.carry?.(seen!.held) ?? null)
          : null;
    let feel: WidgetFeel | undefined = cell === null ? undefined : 'none';
    if (cell !== null && same()) {
      if (seen!.seq !== now.match.seq) {
        const again = landed.get(`${h.id}:${seen!.match}:${seen!.seq}:${cell}`);
        const retry =
          again && allowed()
            ? await work(() => moves.play(h.actor, req, now.record.id, again, seen!.seq)).catch(
                (e) => {
                  if (refused(e)) return null;
                  throw e;
                },
              )
            : null;
        if (!retry?.ok) note = 'Board updated';
        else feel = undefined;
      } else if (seen!.plays && allowed()) {
        const tried = await work(() => lay(look(held, cell), seen!.layout));
        held = tried?.laid.held ?? null;
        const move = tried?.laid.move;
        if (move) {
          const seq = now.match.seq;
          const r = await play(move);
          held = tried!.layout.carry?.(held) ?? null;
          if (r?.ok) {
            feel = undefined;
            landed.set(`${h.id}:${seen!.match}:${seq}:${cell}`, move);
            // Steps that follow a move and need no decision.
            for (let i = 0; i < L.followUps && now.match.turn.includes(now.me); i++) {
              got = await work(() => lay({ ...look(held, null), follow: true }, seen!.layout));
              const next = got?.laid.move;
              if (!next) break;
              got = null;
              if (!(await play(next))?.ok) break;
            }
          } else {
            const why = r && !r.stale && r.reason;
            note = why ? clip(why, 40) : 'Board updated';
            if (why) {
              feel = 'nope';
              held = tried!.laid.mended ?? held;
            }
          }
        } else {
          got = tried;
          feel = tried?.laid.feel ?? feel;
        }
      }
    }

    const table = t!;
    const { match: m, me: seat, record } = now;
    const asked = m.winners
      ? table.brief.players.filter((p) => p.ready && p.id !== me).map((p) => p.name)
      : [];
    const waiting = !!m.winners && table.brief.players.some((p) => p.ready && p.id === me);
    const pending = waiting ? 'waiting' : asked.length && table.rematch ? 'asked' : undefined;
    const offered = actionFor(table, all, me, !!pinned);
    const act =
      pending === 'asked' && offered?.id === REMATCH.id
        ? { ...REMATCH, label: 'Accept rematch' }
        : offered;
    const refresh = spread(m.winners || m.turn.includes(seat) ? L.idle : L.waiting);
    const live =
      watch && !m.winners && !m.turn.includes(seat)
        ? { live: admit.left() < 0.5 ? L.liveBusy : L.live }
        : {};
    const ids = await Promise.all(
      m.seats.map((s) =>
        s.player && !s.bot && !s.open
          ? draw.faceOf(s.player, me).catch((e) => {
              console.error(e);
              return null;
            })
          : null,
      ),
    );
    const may = allowed();
    const key = (h2: Held) =>
      digest([
        table.brief.id,
        m,
        record.version,
        record.status,
        table.game.version,
        table.ranked,
        may,
        act?.id,
        act?.strong,
        ids,
        asked,
        pending,
        h2,
        shape,
      ]);
    if (quiet && was!.shown === key(held)) {
      await answered(m.id);
      return { v: 1, same: true, refresh, ...live };
    }

    // A stage draws what only this look settled, so it is kept under all of that.
    const memo = (h2: Held) =>
      shape
        ? `${seat}:${key(h2)}`
        : digest([record.version, record.id, record.status, seat, may, h2, m, table.game.version]);
    const cached = got || (shape && note) ? undefined : pictures.get(memo(held));
    const g = cached ? null : (got ?? (await work(() => lay(look(held, null)))));
    if (!cached && !g) throw busy();
    const shown: Omit<Drawn, 'drawn'> = cached ?? {
      layout: g!.layout.name,
      plays: g!.layout.plays,
      seats: g!.laid.seats,
      held: g!.laid.held,
      stuck: g!.laid.stuck,
      whole: g!.laid.whole,
      facts: g!.laid.facts,
    };

    const end = m.winners ? endingFor(m, seat) : null;
    const opens = !end && (!may || !shown.plays || shown.stuck);
    const p = shown.facts;
    const standingNow = standing(m, seat);
    const why = end
      ? aside(summarize(table.brief, { note: p.note }, record.result?.label))
      : undefined;
    const extra = end
      ? [
          why && why !== end.said ? why : '',
          waiting ? 'Waiting for a rematch' : asked.length ? `${asked[0]} wants a rematch` : '',
        ]
      : [table.ranked ? 'Ranked game' : '', p.note ?? ''];
    const said = standingNow.said;
    const scores = p.scores?.length ? p.scores.join(' to ') : '';
    const lead =
      p.holding && !opens
        ? 'Choose where to move'
        : !scores
          ? said
          : /[.!?…]$/.test(said)
            ? joinSentences([said, scores])
            : `${said}, ${scores}`;
    const way = watch ? 'Continue on iPhone' : 'Tap to open';
    const status = joinSentences([note, lead, ...extra, opens ? way : '']);

    // A summary's note often holds all game, and would hide who the opponent is.
    let shownNote = shown.plays ? p.note : undefined;
    if (end) shownNote = undefined;
    else if (note) shownNote = note;
    else if (opens && m.turn.includes(seat) && (shown.plays || !may))
      shownNote = table.ranked ? 'Ranked game' : 'Open to play';

    const facts: Facts = {
      ...p,
      status,
      over: !!end,
      won: !!end?.won,
      note: shownNote,
      ...(end
        ? { result: pending ? REMATCH_WORDS[pending] : end.short }
        : { title: titleFor(m, seat) }),
      ...(opens ? { opens: true as const, taps: [], holding: false } : {}),
      ...(end ? { taps: [], holding: false } : {}),
    };
    const keptHeld = opens || end ? null : shown.held;
    const token = sealed.seal({
      ...base,
      // A passing note or a missing part should give way at the next refresh.
      shown: note || !shown.whole ? '' : key(keptHeld),
      seen: {
        table: table.brief.id,
        match: m.id,
        seq: m.seq,
        touched,
        held: keptHeld,
        layout: shown.layout,
        plays: may && shown.plays && !opens && !end,
      },
    });
    const path = turnPath(table.brief.id, m.id, m.seq);
    const chrome: Chrome = {
      faces: await Promise.all(shown.seats.map((i) => face(table, i, ids[i]))),
      action: act,
      path,
      pictures: ids,
      note,
    };
    let picture: WidgetPicture;
    if (cached?.drawn.stage) picture = cached.drawn;
    else if (cached) picture = { ...cached.drawn, note: undefined, ...facts };
    else {
      picture = await work(() => g!.laid.draw(facts, chrome));
      if (shown.whole && !(shape && note))
        pictures.set(memo(shown.held), { ...shown, drawn: picture });
    }
    await answered(m.id);
    return {
      v: 1,
      game: await listing.shownListing(entry, table.game, {
        name: table.brief.title,
        path,
      }),
      token,
      ...picture,
      pieces: chrome.faces,
      refresh,
      action: act,
      ...(watch && feel ? { feel } : {}),
      ...live,
    };
  }

  const withMini = (h: WidgetHolder, screen: Screen): Screen => ({
    ...screen,
    mini: o.minis.on(h.actor),
  });

  return {
    holderOf: (ctx: Ctx) => guard(holderOf(ctx)),
    list: (h: WidgetHolder, screen: Screen) => guard(list(h, withMini(h, screen))),

    /** Answers `POST /api/widgets/:entry`. Fields it doesn't know are ignored. */
    async answer(ctx: Ctx, h: WidgetHolder | null, given: any, screen: Screen) {
      const entry = ctx.params.slug;
      const keys = app.services.find(WIDGET_KEYS);
      if (!isEntry(entry) || !keys || !app.services.find(MOVES)) throw unoffered();
      const { token, cell, action, push } = given && typeof given === 'object' ? given : {};
      const opened =
        typeof token === 'string' && token.length <= BUDGET.widgets.tokenChars
          ? sealed.open(token)
          : null;
      const who = h?.id ?? '';
      const was = opened && opened.who === who && opened.entry === entry ? opened : null;
      const c = was && Number.isSafeInteger(cell) && cell >= 0 ? (cell as number) : null;
      const a = was && c === null && isWidgetAction(action) ? action : null;
      if (!h) {
        // While only some accounts have it, nobody else learns of it.
        if (!keys.everyone()) throw unoffered();
        return guard(
          card({ who, entry }, was, cardsFor(screen).signedOut, !!was && c === null && !a),
        );
      }
      return guard(
        one(h.id, async () => {
          // A request without `push`, such as from a watch sharing the key, leaves it be.
          const visit =
            push == null ? null : ((await app.services.find(WIDGET_PUSH)?.visit(h, push)) ?? null);
          try {
            return await answer(ctx.req, h, entry, was, c, a, withMini(h, screen), visit);
          } finally {
            visit?.end();
          }
        }),
      );
    },
  };
}

// Mini mode in widgets: which games have it, and how a moment becomes a stage.
import {
  type Actor,
  WIDGET_CONTRACT as C,
  isWidgetStageCell,
  WIDGET_STAGE as S,
  WIDGET_STAGE_LEVEL,
  type WidgetPicture,
  type WidgetSpot,
  type WidgetStage,
} from 'zolvery/platform';
import {
  botNames,
  carryMini,
  deriveSeed,
  hasMini,
  hasWidget,
  type Json,
  layMini,
  type Manifest,
  type MiniArea,
  type MiniChrome,
  type MiniFrame,
  type MiniHeld,
  type MiniLayout,
  type MiniListing,
  type MiniSetup,
  type MiniShown,
  miniListing,
  miniRoom,
  miniSetup,
  miniSideOf,
  miniSides,
  nameSeats,
  platformDay,
  type Rules,
  seatMini,
} from 'zolvery/runtime';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { cache } from '../core/shared';
import { FLAGS_SERVICE } from '../flags/contract';
import type { Matches } from '../matches/service';
import type { BoardArt } from '../previews';
import { clip } from '../tables/words';
import { type Boards, byChars, rememberingMini } from './boards';
import { endingFor, type Played, standing } from './choose';
import { type Chrome, type Facts, type Held, type Layout, passing, type Screen } from './layout';

export const MINI_FLAG = 'zolvery-mini-mode';

export type Minis = ReturnType<typeof minis>;
type Size = ReturnType<typeof miniRoom>;

export const onWatch = (s: Screen) => s.level >= WIDGET_STAGE_LEVEL && s.surface === 'watch';
export const sizeOf = (s: Screen): Size => miniRoom(s.room ?? undefined, onWatch(s));

/** What of a screen changes a stage. Null for screens that get none. */
export function shapeOf(s: Screen) {
  if (s.level < WIDGET_STAGE_LEVEL || !(s.mini || onWatch(s))) return null;
  return [sizeOf(s), s.picker, !!s.mini];
}

/** Whether a game is shown as a stage on this screen. Widgets keep their grid on phones. */
export const staged = (l: MiniListing | null, s: Screen) =>
  !!l &&
  s.level >= WIDGET_STAGE_LEVEL &&
  (onWatch(s) ? l.watch : !!s.mini) &&
  (l.own ? !!s.mini : onWatch(s));

export function minis(app: Pick<App, 'catalog' | 'services'>, matches: Matches) {
  const L = BUDGET.widgets;
  const found = cache<string, MiniListing | null>(L.games);
  const finding = new Map<string, Promise<MiniListing | null>>();
  const setups = cache<string, MiniSetup>(L.games, byChars(L.setupChars));

  async function find(version: string, m: Manifest): Promise<MiniListing | null> {
    const program = await app.catalog.rules(version);
    let l: MiniListing | null = null;
    if (program && (hasMini(program) || hasWidget(program))) {
      try {
        l = await miniListing(await matches.rules(version), m);
        if (l.voiceOnly) l = null;
      } catch (e) {
        if (passing(e)) throw e;
        console.error(`No mini view for ${m.name}: ${JSON.stringify(String(e))}`);
      }
    }
    found.set(version, l);
    return l;
  }

  return {
    /** Whether `actor` gets games with a mini view. */
    on(actor: Actor) {
      const flags = app.services.find(FLAGS_SERVICE);
      return !!flags && (flags.everyone(MINI_FLAG) || flags.on(MINI_FLAG, flags.subject(actor)));
    },

    /** Where a version stands in lists, or null without a mini view or widget. */
    async listing(version: string, m: Manifest): Promise<MiniListing | null> {
      const built = app.catalog.mini?.(version);
      if (built) return built.voiceOnly ? null : built;
      if (found.has(version)) return found.get(version)!;
      let job = finding.get(version);
      if (!job) {
        job = find(version, m).finally(() => finding.delete(version));
        finding.set(version, job);
      }
      return job;
    },

    kept: (version: string) => setups.get(version),
    keep: (version: string, s: MiniSetup) => setups.set(version, s),
    async setup(version: string, m: Manifest, rules: Rules): Promise<MiniSetup> {
      const kept = setups.get(version);
      if (kept) return kept;
      const s = await miniSetup(rules, m, {
        seed: await deriveSeed('widgets', version),
        day: platformDay(),
      });
      setups.set(version, s);
      return s;
    },
  };
}

function spotOf(a: MiniArea, path: string, watch: boolean): WidgetSpot {
  const out: WidgetSpot = { r: [a.r.x, a.r.y, a.r.w, a.r.h], label: a.label };
  if (isWidgetStageCell(a.cell)) out.cell = a.cell;
  else if (a.open) out.open = path;
  else if (a.again) out.again = true;
  else if (a.action) out.action = a.action;
  else if (a.pick) out.pick = true;
  if (a.round) out.round = true;
  if (watch && a.aside) out.crown = false;
  if (watch && a.main) out.main = true;
  return out;
}

/** The facts beside a stage. The grid stays valid and empty. */
export function miniFacts(f: MiniFrame, names: readonly string[]): Facts {
  const sides = miniSides(f);
  const index = (s: number | undefined) => miniSideOf(f, s);
  const scores = f.shown.scores?.length === f.seats ? f.shown.scores : null;
  const prompt = f.shown.prompt && nameSeats(f.shown.prompt, f.me, names);
  return {
    taps: [],
    holding: false,
    status: '',
    over: f.over,
    won: f.won,
    up: f.over ? undefined : index(f.turn.includes(f.me) ? f.me : f.turn[0]),
    winner: f.over ? index(f.won ? f.me : f.winners[0]) : undefined,
    scores: scores && !f.coop ? sides.map((s) => scores[s]) : undefined,
    note: prompt && !f.over ? clip(prompt, C.line) : undefined,
  };
}

/** Paints a layout as a stage. `path` is where its `open` areas lead. */
export async function stagePicture(
  draw: Pick<BoardArt, 'picture'>,
  l: MiniLayout,
  size: Size,
  facts: Facts,
  path: string,
  art: { icon?: string; faces?: Record<string, string>; spare?: boolean } = {},
): Promise<WidgetPicture> {
  const watch = size.room === 'watch';
  const most = watch ? S.watchPixels : S.pixels;
  const k = Math.min(BUDGET.widgets.scale, most / Math.max(l.w, l.h));
  const stage: WidgetStage = {
    w: l.w,
    h: l.h,
    spots: l.areas.slice(0, S.spots).map((a) => spotOf(a, path, watch)),
    ...(l.idle === undefined ? {} : { idle: l.idle }),
    hideBar: true,
    ...(l.private ? { private: true } : {}),
    ...(art.spare && l.spare
      ? {
          spare: {
            r: [l.spare.r.x, l.spare.r.y, l.spare.r.w, l.spare.r.h],
            ...(l.spare.later ? { later: true } : {}),
          },
        }
      : {}),
  };
  // The stage draws its own way to the full game, so its other spots keep working.
  const { opens: _, ...rest } = facts;
  const status = facts.status || l.status;
  return {
    image: (await draw.picture(l, k, art)).toString('base64'),
    rows: 1,
    cols: 1,
    labels: [status],
    ...rest,
    status,
    taps: [],
    holding: false,
    stage,
  };
}

/** Draws a game against computers, which `version` holds the icon of. */
export function soloPainter(
  draw: Pick<BoardArt, 'picture'>,
  { name, version, path }: { name: string; version?: string; path: string },
  screen: Screen,
) {
  const size = sizeOf(screen);
  const watch = onWatch(screen);
  return (f: MiniFrame, s: MiniSetup) => {
    const names = botNames(f.seats);
    const l = layMini(f, s, size, {
      name,
      names,
      icon: version ? 'icon' : undefined,
      tool: { again: true, label: f.over ? 'Play again' : 'New game' },
      picker: screen.picker && !watch,
      opens: !watch && !!path,
    });
    return stagePicture(draw, l, size, miniFacts(f, names), path, {
      icon: version,
      spare: true,
    });
  };
}

const heldOf = (h: MiniHeld): Held => (Object.keys(h).length ? (h as Held) : null);
const namesOf = (m: Played) => m.seats.map((s) => (s.open ? 'A friend' : s.name));
const faceName = (seat: number) => `seat${seat}`;

/** Brings a frame in line with how the table says the match stands. */
function settledFrame(f: MiniFrame, m: Played): MiniFrame {
  if (!m.winners) return f;
  const end = endingFor(m, f.me);
  return {
    ...f,
    over: true,
    turn: [],
    held: {},
    stuck: false,
    won: end.won,
    winners: m.outcome ? [] : m.winners,
    verdict: end.short,
  };
}

/** Draws a match at a table, with the words and the action settled for it. */
function painter(
  draw: BoardArt,
  f: MiniFrame,
  setup: MiniSetup,
  size: Size,
  m: Played,
  screen: Screen,
  more: Partial<MiniChrome> = {},
  icon?: string,
) {
  const names = namesOf(m);
  const watch = size.room === 'watch';
  const base: MiniChrome = {
    name: '',
    names,
    people: true,
    picker: screen.picker && !watch,
    opens: !watch,
    tool: null,
    ...more,
  };
  return {
    lay: (frame: MiniFrame) => layMini(frame, setup, size, base),
    async paint(facts: Facts, c: Chrome) {
      const faces: Record<string, string> = {};
      const named = names.map((_, i) => {
        const id = c.pictures?.[i];
        if (!id) return null;
        faces[faceName(i)] = id;
        return faceName(i);
      });
      const act = c.action;
      const frame: MiniFrame = c.note ? { ...f, said: c.note } : f;
      let words: string | undefined;
      if (f.over) {
        words = facts.result ?? f.verdict;
      } else if (facts.opens) words = facts.note ?? standing(m, f.me).short;
      const l = layMini(frame, setup, size, {
        ...base,
        faces: named,
        words,
        title: facts.title,
        tool: act
          ? {
              action: act.id,
              icon: act.icon,
              label: act.label,
              strong: !!act.strong,
            }
          : null,
      });
      return stagePicture(draw, l, size, facts, c.path, { icon, faces });
    },
  };
}

/** The game's mini view, laid out for the screen asking. */
export function miniLayout(matches: Matches, draw: BoardArt, all: Minis, boards: Boards): Layout {
  const failed = cache<string, true>(BUDGET.widgetMatches.failed);
  return {
    name: 'mini',
    plays: true,
    fits: true,
    carry: (held) => heldOf(carryMini(held as MiniHeld | null)),
    async look({ record: r, match: m, me, watch, held, cell, follow, screen }) {
      const match = r.match;
      if (!match || r.device || !shapeOf(screen)) return null;
      if (!staged(await all.listing(r.version, r.manifest), screen)) return null;
      const size = sizeOf(screen);
      const at = `${r.version}:${r.id}:${match.seq}:${me}:${watch}:${size.room}`;
      if (failed.has(at)) return null;
      try {
        const rules = rememberingMini(
          await matches.rules(r.version),
          `${r.version}:${r.id}`,
          boards,
        );
        const kept = all.kept(r.version);
        const see = (watching: boolean) =>
          seatMini(rules, r.manifest, match, me, {
            held,
            cell: watching ? null : cell,
            room: size.room,
            setup: !kept,
            watching,
            follow: follow && !watching,
            view: r.manifest.hasView
              ? async (): Promise<Json> =>
                  (await matches.observe(r, watching ? null : r.seats[me].player)).state
              : undefined,
          });
        let s = await see(watch);
        const setup = kept ?? s.setup;
        if (!setup) return null;
        if (!kept) all.keep(r.version, setup);
        const more = { name: r.manifest.name };
        let frame = settledFrame(s.frame, m);
        let stuck = frame.stuck;
        if (!stuck && !watch && !frame.over && frame.turn.includes(me) && !s.move) {
          const tried = painter(draw, frame, setup, size, m, screen, more).lay(frame);
          stuck = !!tried.tight;
        }
        // A view that only opens the app shows what spectators see.
        if (stuck) {
          if (r.manifest.hasView) {
            s = await see(true);
            frame = settledFrame(s.frame, m);
          }
          frame = { ...frame, held: {}, watching: true, stuck: true };
        }
        const p = painter(draw, frame, setup, size, m, screen, more, r.version);
        return {
          seats: miniSides(frame),
          held: stuck ? null : heldOf(s.held),
          move: stuck || frame.over ? null : s.move,
          mended: s.mended && heldOf(s.mended),
          feel: s.feel,
          stuck,
          whole: true,
          facts: miniFacts(frame, namesOf(m)),
          draw: p.paint,
        };
      } catch (e) {
        if (passing(e)) throw e;
        console.error(`No mini view for a match of ${r.game}: ${JSON.stringify(String(e))}`);
        failed.set(at, true);
        return null;
      }
    },
  };
}

/** Any match on a watch: the game's art and where the match stands. */
export function coverLayout(draw: BoardArt, all: Minis): Layout {
  return {
    name: 'cover',
    plays: false,
    fits: true,
    async look({ record, match: m, me, screen, art }) {
      if (!onWatch(screen)) return null;
      const own = await draw.summary(record);
      const n = m.seats.length;
      // Bare numbers beside a cover read as points. The worth of chess pieces
      // says little there, unless the game's own view shows it too.
      const scored =
        own?.scores?.length === n &&
        (!/\bmaterial\b/i.test(own.unit ?? '') ||
          !!(await all.listing(record.version, record.manifest))?.scored);
      const shown: MiniShown = {
        parts: [],
        taps: [],
        picks: [],
        sides: [],
        private: false,
        ...(scored ? { scores: own!.scores } : {}),
      };
      const frame = settledFrame(
        {
          shown,
          held: {},
          me,
          seats: n,
          turn: m.turn,
          over: false,
          won: false,
          winners: [],
          stuck: false,
          watching: true,
          ...(record.manifest.teams?.length ? { teams: record.manifest.teams } : {}),
          ...(record.manifest.coop ? { coop: true } : {}),
        },
        m,
      );
      const p = painter(
        draw,
        frame,
        { art: {}, settings: {} },
        sizeOf(screen),
        m,
        screen,
        { name: record.manifest.name, cover: true, icon: 'icon' },
        art,
      );
      return {
        seats: miniSides(frame),
        held: null,
        move: null,
        stuck: false,
        whole: own !== undefined,
        facts: miniFacts(frame, namesOf(m)),
        draw: p.paint,
      };
    },
  };
}

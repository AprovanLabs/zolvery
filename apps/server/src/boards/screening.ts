// Screens vote entries before others see them, and keeps the queue of those
// held for a moderator.
import {
  dayOfPeriod,
  type GameDetail,
  type HeldEntry,
  type HoldReason,
  isJudged,
  needsScreening,
  playerContentOf,
  refusal,
  SCREENING_KEEP_DAYS,
  type ScreeningDecision,
} from 'zolvery/platform';
import {
  entryProblem,
  entryTexts,
  isDay,
  type Json,
  type Manifest,
  type ManifestBoard,
  pictureOf,
  platformDay,
  type VoteManifest,
} from 'zolvery/runtime';
import { type App, SCREENING } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { BoardRef, Finished, Screened, Screening, Submission } from '../core/ranking';
import { namer } from '../core/shared';
import { inBatches } from '../core/store';
import { REVIEW_COLS, type ReviewRow, reviewed } from './oversight';
import { HELD, PENDING, scoresOf, settled } from './screened';
import { SHOWN } from './standings';

const L = BUDGET.screening;
const DAY = 86_400_000;

type Entry = Finished['entries'][number];

export interface EntryScreening {
  /**
   * Gives each entry that needs it a verdict. Call outside any transaction,
   * before `record()`. With `by`, an entry of that player may be refused, and
   * `refused` says why.
   */
  check<E extends Entry>(
    game: string,
    manifest: Manifest,
    day: string,
    entries: E[],
    by?: string,
  ): Promise<{ entries: E[]; refused?: string }>;
  /** Checks entries stored without a verdict. Returns how many still wait. */
  finish(): Promise<number>;
  /** Entries held for a moderator. */
  queue(limit: number): Promise<{ held: HeldEntry[]; total: number }>;
  /** How many entries wait for a verdict, and since when. */
  pending(): Promise<{ count: number; since: number | null }>;
  /** Held entries that arrived after `through`, and the mark of the newest. */
  arrived(through: number, urgent: boolean): Promise<{ count: number; last: number }>;
  decide(id: string, action: ScreeningDecision['action'], by: string): Promise<void>;
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const KNOWN = new Set(
  'title text lines caption tags colors pixels bold choices reveal preview scene drawing'.split(
    ' ',
  ),
);

/** Every piece of text in any value. `keys` adds the names of fields, which plain boards show. */
function anyTexts(v: Json | undefined, keys: boolean, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (v.trim() && !HEX.test(v)) out.push(v);
  } else if (Array.isArray(v)) {
    // Letters kept one to an item read as a word.
    if (v.length > 2 && v.every((x) => typeof x === 'string' && [...x].length <= 1))
      out.push(v.join(''));
    else for (const x of v) anyTexts(x, keys, out);
  } else if (v && typeof v === 'object') {
    const pictured = keys && !!pictureOf(v);
    for (const [k, x] of Object.entries(v)) {
      if (k === 'drawing' && pictured && !v.scene) continue;
      if (k === 'scene' && pictured) {
        // Plain boards take any shape here.
        const { label, shapes } = (x ?? {}) as { label?: Json; shapes?: any };
        out.push(
          ...entryTexts({
            label: label ?? null,
            scene: { shapes: Array.isArray(shapes) ? shapes : [] },
          }),
        );
        continue;
      }
      if (keys && !KNOWN.has(k))
        out.push(k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '));
      anyTexts(x, keys, out);
    }
  }
  return out;
}

const once = (texts: string[]) => [...new Set(texts.map((t) => t.trim()).filter(Boolean))];

/** Text of an entry that the engine's own filter never read. */
function unchecked(e: { entry: Json; secret?: Json }, judged: boolean, declared: boolean) {
  if (!judged) return once(anyTexts(e.entry, true));
  if (declared) return [];
  const shown = new Set(entryTexts(e.entry).map((t) => t.trim()));
  return once(anyTexts(e.secret, false)).filter((t) => !shown.has(t));
}

const textsOf = (e: { entry: Json; secret?: Json }, judged: boolean, declared: boolean) =>
  once([...(judged ? entryTexts(e.entry) : []), ...unchecked(e, judged, declared)]);

const localProblem = (texts: string[]) =>
  texts.length ? (entryProblem(texts) ?? entryProblem(texts.join(' '))) : null;

const promptText = (p: Json | undefined) => (p == null ? '' : once(anyTexts(p, false)).join('\n'));

interface Row extends ReviewRow {
  hidden: number;
  secret: string | null;
  state: string;
  reasons: string;
  urgent: number;
  scores: string;
  model: string;
  prompt: string | null;
  at: number;
  closes: number;
}
const FROM = 'FROM board_screening s JOIN board_entries e ON e.id = s.entry';
const COLS = `${REVIEW_COLS}, e.hidden, e.secret, e.at, s.state, s.reasons, s.urgent, s.scores, s.model, s.prompt, s.closes`;
const WAITING = `s.state = 'held' AND e.hidden = ${HELD}`;
const UNSEEN = `s.state = 'pending' AND e.hidden = ${PENDING}`;

export function createEntryScreening(
  app: App,
  {
    now,
    clear,
    hide,
    takes,
    changed,
  }: {
    now: () => number;
    clear(id: string): Promise<void>;
    hide(r: BoardRef, player: string, hidden: boolean, day: string, by: string): Promise<void>;
    /** Whether `record()` would store an entry made on `day`. */
    takes(game: string, board: ManifestBoard, day: string): Promise<boolean>;
    /** Runs after an entry comes into or goes out of sight. */
    changed(): void;
  },
): EntryScreening & {
  /** Holds back every entry that reaches storage without a verdict. */
  guard(game: string, board: ManifestBoard, entries: Entry[]): Promise<Entry[]>;
  sweep(): Promise<void>;
} {
  const { store } = app;
  const active = (): Screening | undefined => {
    const s = app.services.find(SCREENING);
    return s?.on() ? s : undefined;
  };
  /** The game, when its entries are screened. Null for one the catalog no longer has. */
  const subject = async (game: string): Promise<GameDetail | null | false> => {
    const g = await app.catalog.get(game);
    return g && !needsScreening(g) ? false : g;
  };
  const submission = (
    author: string,
    manifest: Manifest,
    text: string[],
    prompt: Json | undefined,
  ): Submission => {
    const asked = promptText(prompt);
    return {
      author,
      context: {
        game: manifest.name,
        about: manifest.description,
        ...(asked ? { prompt: asked } : {}),
      },
      text,
    };
  };
  const tell = (s: Screening, v: Screened) => {
    if (v.kind === 'pending') store.afterCommit(() => s.waiting());
    else if (v.kind !== 'allow') store.afterCommit(() => s.held(v.kind === 'flag' && !!v.urgent));
  };

  const find = (id: string) => store.get<Row>(`SELECT ${COLS} ${FROM} WHERE s.entry = ?`, id);
  const pending = async () => {
    const r = (await store.get<{ n: number; since: number | null }>(
      `SELECT count(*) AS n, min(s.at) AS since ${FROM} WHERE ${UNSEEN}`,
    ))!;
    return { count: r.n, since: r.since };
  };
  const boardOf = (g: GameDetail | null, id: string) =>
    g?.manifest.boards.find((b): b is VoteManifest => b.id === id && b.kind === 'votes');

  /** Stores the verdict of an entry that waited. */
  const settle = (id: string, v: Screened) =>
    store.tx(async () => {
      const s = settled(v);
      const { changes } = await store.run(
        `UPDATE board_entries SET hidden = ${s.hidden} WHERE id = ? AND hidden = ${PENDING}`,
        id,
      );
      if (!changes || v.kind === 'allow') {
        await store.run('DELETE FROM board_screening WHERE entry = ?', id);
        return false;
      }
      await store.run(
        `UPDATE board_screening SET state = ?, reasons = ?, urgent = ?, scores = ?, model = ?, at = ?
         WHERE entry = ?`,
        s.state,
        s.reasons,
        s.urgent,
        scoresOf(v),
        v.model ?? '',
        now(),
        id,
      );
      return true;
    });

  return {
    async check(game, manifest, day, entries, by) {
      const s = active();
      if (!s || !entries.some((e) => e.kind === 'votes' && e.entry !== null)) return { entries };
      const g = await subject(game);
      if (g === false) return { entries };
      const declared = !!g && !!playerContentOf(g);
      const out = [...entries];
      for (const [i, e] of entries.entries()) {
        if (e.kind !== 'votes' || e.entry === null) continue;
        const board = manifest.boards.find((b) => b.id === e.board);
        if (board?.kind !== 'votes') continue;
        const judged = isJudged(board);
        if (judged && entryProblem(e.entry)) continue;
        if (!(await s.covers(e.player)) || !(await takes(game, board, day))) continue;
        const refusable = by !== undefined && e.player === by;
        const problem = localProblem(unchecked(e, judged, declared));
        if (problem && refusable && !judged) return { entries, refused: problem };
        const text = textsOf(e, judged, declared);
        const v: Screened = problem
          ? { kind: 'flag', reasons: ['unchecked'] }
          : text.length
            ? await s.screen(submission(e.player, manifest, text, e.prompt), refusable)
            : { kind: 'allow' };
        if (v.kind === 'block' && refusable) return { entries, refused: refusal(v.reasons) };
        out[i] = { ...e, screened: v };
      }
      return { entries: out };
    },

    async guard(game, board, entries) {
      if (board.kind !== 'votes') return entries;
      const s = active();
      if (!s) return entries;
      let g: GameDetail | null | false | undefined;
      const out: Entry[] = [];
      for (const e of entries) {
        if (e.kind !== 'votes' || e.entry === null) {
          out.push(e);
          continue;
        }
        let v = e.screened;
        if (!v) {
          g ??= await subject(game);
          if (g !== false && (await s.covers(e.player))) {
            const judged = isJudged(board);
            if (textsOf(e, judged, !!g && !!playerContentOf(g)).length) v = { kind: 'pending' };
          }
        }
        if (v) tell(s, v);
        out.push(v ? { ...e, screened: v } : e);
      }
      return out;
    },

    async finish() {
      const s = app.services.find(SCREENING);
      if (!s) return (await pending()).count;
      const rows = await store.all<Row>(
        `SELECT ${COLS} ${FROM} WHERE ${UNSEEN} ORDER BY s.at, s.entry LIMIT ?`,
        L.sweep,
      );
      let missed = 0;
      for (const row of rows) {
        const g = await app.catalog.get(row.game);
        const board = boardOf(g, row.board);
        const e = {
          entry: JSON.parse(row.entry) as Json,
          secret: row.secret === null ? null : (JSON.parse(row.secret) as Json),
        };
        const judged = isJudged(board);
        const declared = !!g && !!playerContentOf(g);
        const text = textsOf(e, judged, declared);
        const v: Screened =
          !g || !board || localProblem(unchecked(e, judged, declared))
            ? { kind: 'flag', reasons: ['unchecked'] }
            : text.length
              ? await s.screen(
                  submission(
                    row.player,
                    g.manifest,
                    text,
                    row.prompt === null ? undefined : JSON.parse(row.prompt),
                  ),
                )
              : { kind: 'allow' };
        if (v.kind === 'pending') {
          // One entry may fail alone. Several mean nothing gets through now.
          if (++missed >= 3) break;
          continue;
        }
        if (await settle(row.id, v)) s.held(v.kind === 'flag' && !!v.urgent);
        else changed();
      }
      return (await pending()).count;
    },

    pending,

    async arrived(through, urgent) {
      const r = (await store.get<{ n: number; last: number | null }>(
        `SELECT count(*) AS n, max(s.at) AS last ${FROM}
         WHERE ${WAITING} AND s.at > ? AND s.urgent = ${urgent ? 1 : 0}`,
        through,
      ))!;
      return { count: r.n, last: r.last ?? through };
    },

    async queue(limit) {
      const where = `${FROM} WHERE ${WAITING} AND e.${SHOWN}`;
      const t = now();
      // Urgent first, then rounds still open by how soon they close, then the rest.
      const rows = await store.all<Row>(
        `SELECT ${COLS} ${where}
         ORDER BY s.urgent DESC,
           CASE WHEN s.closes > ? THEN 0 WHEN s.closes = 0 THEN 1 ELSE 2 END,
           CASE WHEN s.closes > ? THEN s.closes ELSE 0 - s.at END, s.entry
         LIMIT ?`,
        t,
        t,
        limit,
      );
      if (!rows.length) return { held: [], total: 0 };
      const total =
        rows.length < limit
          ? rows.length
          : (await store.get<{ n: number }>(`SELECT count(*) AS n ${where}`))!.n;
      const authors = [...new Set(rows.map((r) => r.player))];
      const name = await namer(app, authors);
      const removed = new Map(
        (
          await store.all<{ player: string; n: number }>(
            `SELECT s.player, count(*) AS n ${FROM}
             WHERE s.player IN (?) AND e.hidden = 1 GROUP BY s.player`,
            authors,
          )
        ).map((r) => [r.player, r.n]),
      );
      const games = new Map<string, GameDetail | null>();
      for (const slug of new Set(rows.map((r) => r.game)))
        games.set(slug, await app.catalog.get(slug));
      const held = rows.flatMap((row): HeldEntry[] => {
        const g = games.get(row.game) ?? null;
        const board = boardOf(g, row.board);
        if (!g || !board) return [];
        const secret =
          row.secret === null
            ? []
            : unchecked(
                { entry: JSON.parse(row.entry), secret: JSON.parse(row.secret) },
                isJudged(board),
                !!playerContentOf(g),
              );
        return [
          {
            ...reviewed(row, g.manifest.name, board, name(row.player)),
            ...(row.prompt === null ? {} : { prompt: JSON.parse(row.prompt) }),
            ...(secret.length ? { secret: secret.join('\n') } : {}),
            reasons: JSON.parse(row.reasons) as HoldReason[],
            ...(row.urgent ? { urgent: true as const } : {}),
            scores: JSON.parse(row.scores),
            model: row.model,
            at: row.at,
            closes: row.closes || null,
            removed: removed.get(row.player) ?? 0,
          },
        ];
      });
      return { held, total };
    },

    async decide(id, action, by) {
      await store.tx(async () => {
        await store.guard(`reports:${id}`);
        const row = await find(id);
        const board = row && boardOf(await app.catalog.get(row.game), row.board);
        if (!row || !board) throw new HttpError(404, 'That entry is gone');
        const first = dayOfPeriod(row.period);
        const day = isDay(first) ? first : platformDay(row.at);
        const r = { game: row.game, board, period: row.period };
        const mark = (state: string, at: number) =>
          store.run(
            'UPDATE board_screening SET state = ?, decided = ? WHERE entry = ?',
            state,
            at,
            id,
          );
        if (action === 'undo') {
          const was = row.state === 'allowed' ? 0 : row.state === 'removed' ? 1 : -1;
          if (row.hidden !== was) throw new HttpError(409, 'That entry has changed since');
          if (was === 1) await hide(r, row.player, false, day, by);
          await store.run(`UPDATE board_entries SET hidden = ${HELD} WHERE id = ?`, id);
          await mark('held', 0);
          return;
        }
        if (row.state !== 'held' || row.hidden !== HELD)
          throw new HttpError(409, 'Someone already decided on that entry');
        if (action === 'allow') await clear(id);
        else await hide(r, row.player, true, day, by);
        await mark(action === 'allow' ? 'allowed' : 'removed', now());
      });
      changed();
    },

    async sweep() {
      const old = now() - SCREENING_KEEP_DAYS * DAY;
      // Decisions made elsewhere leave `state` behind, so `hidden` decides.
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_screening WHERE entry IN (
                 SELECT s.entry ${FROM}
                 WHERE (s.decided > 0 AND s.decided < ?)
                    OR (s.decided = 0 AND s.at < ? AND e.hidden NOT IN (${HELD}, ${PENDING}))
                 LIMIT ?)`,
              old,
              old,
              limit,
            )
          ).changes,
      );
    },
  };
}

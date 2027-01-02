import { createHash, randomBytes } from 'node:crypto';
import {
  type Actor,
  type BlockAuthor,
  type Blocked,
  can,
  type DirectAction,
  type GameDetail,
  isJudged,
  isReason,
  type ModerationAction,
  type ModerationQueue,
  type NewReport,
  type Person,
  REPORT_ACTION,
  REPORT_NOTE_MAX,
  type Report,
  type ReportCase,
  roundOf,
  type Subject,
  type Target,
  type TargetKind,
} from 'zolvery/platform';
import { isDay, type ManifestBoard, platformDay } from 'zolvery/runtime';
import { SUGGESTIONS } from '../assist/service';
import { BOARDS } from '../boards/service';
import { BLOCKS, defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor, listeners } from '../core/shared';
import { inBatches } from '../core/store';
import { MAIL } from '../mail/service';
import { PICTURES } from '../pictures/service';
import { PUBLISHING } from '../publish/service';
import { ALERTS, ALERTS_SQL, alertAddress, reportAlerts, TOPICS_SQL, topicAlerts } from './alerts';

const SQL = `
CREATE TABLE mod_targets (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  game TEXT,
  player TEXT REFERENCES players (id) ON DELETE CASCADE,
  example TEXT,
  board TEXT,
  day TEXT,
  period TEXT,
  title TEXT NOT NULL,
  hidden_at INTEGER,
  hidden_by TEXT REFERENCES players (id) ON DELETE SET NULL
);
CREATE INDEX mod_targets_game ON mod_targets (game);
CREATE INDEX mod_targets_player ON mod_targets (player);
CREATE INDEX mod_targets_hidden ON mod_targets (hidden_at) WHERE hidden_at IS NOT NULL;
CREATE TABLE mod_reports (
  target TEXT NOT NULL REFERENCES mod_targets (key) ON DELETE CASCADE,
  reporter TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  at INTEGER NOT NULL,
  closed INTEGER
);
CREATE UNIQUE INDEX mod_reports_once ON mod_reports (target, reporter) WHERE closed IS NULL;
CREATE INDEX mod_reports_reporter ON mod_reports (reporter, at);
CREATE INDEX mod_reports_open ON mod_reports (at) WHERE closed IS NULL;
CREATE TABLE mod_blocks (
  viewer TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (viewer, player)
);
CREATE INDEX mod_blocks_player ON mod_blocks (player);`;

const DAY = 86_400_000;
export const MOD_LIMITS = {
  reportsPerDay: 20,
  blocks: 500,
  cases: 100,
  shown: 5,
  keepMs: 90 * DAY,
  /** Targets deleted in one transaction, since some hold copies of AI suggestions. */
  targetBatch: 100,
};

/** A copy of what was reported, for targets that live only briefly. */
const COPY_SQL = 'ALTER TABLE mod_targets ADD COLUMN copy TEXT;';

/** Gives each report a key of its own. */
const KEYED_SQL = `
CREATE TABLE mod_reports_next (
  id INTEGER PRIMARY KEY,
  target TEXT NOT NULL REFERENCES mod_targets (key) ON DELETE CASCADE,
  reporter TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  at INTEGER NOT NULL,
  closed INTEGER
);
INSERT INTO mod_reports_next (target, reporter, reason, note, at, closed)
  SELECT target, reporter, reason, note, at, closed FROM mod_reports ORDER BY at;
DROP TABLE mod_reports;
ALTER TABLE mod_reports_next RENAME TO mod_reports;
CREATE UNIQUE INDEX mod_reports_once ON mod_reports (target, reporter) WHERE closed IS NULL;
CREATE INDEX mod_reports_reporter ON mod_reports (reporter, at);
CREATE INDEX mod_reports_open ON mod_reports (at) WHERE closed IS NULL;`;

/** Blocks of anonymous authors, known to the blocker by `alias` until results come out at `veil`. */
const VEIL_SQL = `
ALTER TABLE mod_blocks ADD COLUMN alias TEXT;
ALTER TABLE mod_blocks ADD COLUMN veil INTEGER;`;

interface Row {
  key: string;
  kind: TargetKind;
  game: string | null;
  player: string | null;
  /** The reserved id of an example entry, which has no player. */
  example: string | null;
  board: string | null;
  day: string | null;
  period: string | null;
  title: string;
  hidden_at: number | null;
  hidden_by: string | null;
  copy?: string | null;
}

const keyOf = (...parts: (string | null)[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 22);
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100;

export default defineFeature({
  name: 'moderation',
  after: ['auth', 'boards'],
  migrations: [SQL, COPY_SQL, KEYED_SQL, VEIL_SQL, ALERTS_SQL, TOPICS_SQL],
  async setup(app) {
    const { store } = app;
    const players = app.services.get(PLAYERS);
    const boards = app.services.get(BOARDS);
    const publishing = () => app.services.find(PUBLISHING);
    const pictures = () => app.services.find(PICTURES);
    const limit = limiter(30, 60_000);
    const G = BUDGET.guests;
    const guestReports = app.clientLimit(G.reportsPerClient, DAY);
    const allGuestReports = limiter(G.reportsPerDay, DAY);

    // Outside boards a veiled block waits for results, so nothing gives its author away.
    const OPEN = '(veil IS NULL OR veil <= ?)';
    const blocked = async (viewer: string, veiled = false) =>
      new Set(
        (
          await store.all<{ player: string }>(
            `SELECT player FROM mod_blocks WHERE viewer = ?${veiled ? '' : ` AND ${OPEN}`}`,
            viewer,
            ...(veiled ? [] : [Date.now()]),
          )
        ).map((r) => r.player),
      );
    const blockers = listeners<[string, string]>({ strict: true });
    const lateBlockers = listeners<[string, string]>({ strict: true });
    app.services.provide(BLOCKS, {
      blocked,
      apart: async (a, b) =>
        !!(await store.get(
          `SELECT 1 FROM mod_blocks WHERE ((viewer = ? AND player = ?) OR (viewer = ? AND player = ?)) AND ${OPEN}`,
          a,
          b,
          b,
          a,
          Date.now(),
        )),
      apartFrom: async (player) =>
        new Set(
          (
            await store.all<{ viewer: string; player: string }>(
              `SELECT viewer, player FROM mod_blocks WHERE (viewer = ? OR player = ?) AND ${OPEN}`,
              player,
              player,
              Date.now(),
            )
          ).map((r) => (r.viewer === player ? r.player : r.viewer)),
        ),
      onBlock(hook, o) {
        blockers.add(hook);
        if (o?.late) lateBlockers.add(hook);
      },
    });

    // Reports outlive a guest who signs in to an existing account. Blocks stay
    // behind, since moving them could forfeit that account's matches. An open
    // report stays behind too when the account has one about the same target.
    const guardReports = (reporter: string) => store.guard(`reports:${reporter}`);
    app.services.find(GUEST_PLAYERS)?.onMerge(async (guest, account) => {
      await guardReports(account);
      await store.run(
        `UPDATE mod_reports SET reporter = ? WHERE reporter = ?
         AND target IN (SELECT key FROM mod_targets WHERE player IS DISTINCT FROM ?)
         AND (closed IS NOT NULL OR NOT EXISTS (SELECT 1 FROM mod_reports held
           WHERE held.target = mod_reports.target AND held.reporter = ? AND held.closed IS NULL))`,
        account,
        guest,
        account,
        account,
      );
    });

    // Cascades remove these rows. This clears a great many of them in stages.
    players.onDelete(async () => {}, {
      drain: async (id) => {
        const reports = async (where: string) =>
          inBatches(
            store,
            async (limit) =>
              (
                await store.run(
                  `DELETE FROM mod_reports WHERE id IN (SELECT id FROM mod_reports WHERE ${where} LIMIT ?)`,
                  id,
                  limit,
                )
              ).changes,
          );
        await reports('reporter = ?');
        await reports('target IN (SELECT key FROM mod_targets WHERE player = ?)');
        for (const [mine, other] of [
          ['viewer', 'player'],
          ['player', 'viewer'],
        ])
          await inBatches(
            store,
            async (limit) =>
              (
                await store.run(
                  `DELETE FROM mod_blocks WHERE ${mine} = ? AND ${other} IN
                   (SELECT ${other} FROM mod_blocks WHERE ${mine} = ? LIMIT ?)`,
                  id,
                  id,
                  limit,
                )
              ).changes,
          );
      },
    });

    const row = async (key: string) =>
      store.get<Row>('SELECT * FROM mod_targets WHERE key = ?', key);
    const save = async (r: Row) =>
      store.run(
        `INSERT INTO mod_targets (key, kind, game, player, example, board, day, period, title, copy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET title = excluded.title, board = excluded.board`,
        r.key,
        r.kind,
        r.game,
        r.player,
        r.example,
        r.board,
        r.day,
        r.period,
        r.title,
        r.copy ?? null,
      );
    const sweep = async () => {
      const before = Date.now() - MOD_LIMITS.keepMs;
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              'DELETE FROM mod_reports WHERE id IN (SELECT id FROM mod_reports WHERE closed < ? LIMIT ?)',
              before,
              limit,
            )
          ).changes,
      );
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM mod_targets WHERE key IN (SELECT t.key FROM mod_targets t
               WHERE t.hidden_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM mod_reports r WHERE r.target = t.key) LIMIT ?)`,
              limit,
            )
          ).changes,
        { size: MOD_LIMITS.targetBatch },
      );
    };
    /** Closes a target's open reports, at most `limit` of them. */
    const closeReports = async (key: string, before: number, limit = BUDGET.db.batchRows) =>
      (
        await store.run(
          `UPDATE mod_reports SET closed = ? WHERE id IN (SELECT id FROM mod_reports
           WHERE target = ? AND closed IS NULL AND at <= ? LIMIT ?)`,
          before,
          key,
          before,
          limit,
        )
      ).changes;
    const closeRest = (key: string, before: number) =>
      inBatches(store, (limit) => closeReports(key, before, limit));
    await sweep();
    app.every(3600_000, async () => sweep());

    let alerts: ReturnType<typeof reportAlerts> | null = null;
    let wiring: Parameters<typeof reportAlerts>[0] | null | undefined;
    const topics: ReturnType<typeof topicAlerts>[] = [];
    const wire = () => {
      if (wiring !== undefined) return wiring;
      wiring = null;
      const mail = app.services.find(MAIL);
      if (!mail) return wiring;
      const to = alertAddress(app.config.env);
      if (!to) {
        console.warn('Report alerts are off. Set ZOLVERY_REPORT_EMAIL to an email address.');
        return wiring;
      }
      wiring = { store, mail, to, origin: app.config.origin };
      return wiring;
    };
    const run = (a: ReturnType<typeof reportAlerts>) => {
      topics.push(a);
      app.every(BUDGET.reportAlerts.checkMs, a.check);
      void a.check();
      return a;
    };
    app.services.provide(ALERTS, {
      watch(t) {
        const w = wire();
        if (!w) return () => {};
        const a = run(topicAlerts(t, w));
        return () => void a.arrived();
      },
    });
    app.onStart(() => {
      const w = wire();
      if (w) alerts = run(reportAlerts(w));
    });
    app.onClose(async () => {
      await Promise.all(topics.map((a) => a.close()));
    });

    const person = async (id: string | null): Promise<Person | null> => {
      const p = id && (await players.get(id));
      return p ? { id: id!, name: p.name } : null;
    };

    const entryRow = (
      game: string,
      board: ManifestBoard,
      player: string,
      day: string,
      period: string,
      example?: true,
    ): Row => ({
      key: keyOf('entry', game, board.id, period, player),
      kind: 'entry',
      game,
      player: example ? null : player,
      example: example ? player : null,
      board: JSON.stringify(board),
      day,
      period,
      title: board.title,
      hidden_at: null,
      hidden_by: null,
    });

    /** The judged entry a target names, and when its round's results come out. */
    type Found = { id?: string; closes?: number };
    /** Finds what a request names. */
    async function resolve(actor: Actor, raw: unknown, found: Found = {}): Promise<Row> {
      const t = body<Extract<Target, { kind: 'entry' }> & { kind: string }>(raw);
      const kind: string | undefined = t.kind;
      const base = {
        example: null,
        board: null,
        day: null,
        period: null,
        hidden_at: null,
        hidden_by: null,
      };
      if (kind === 'player') {
        const p = text(t.player) ? await players.get(t.player) : null;
        if (!p || !can(actor, 'player.view', { ownerId: p.id, hidden: p.hidden }))
          throw new HttpError(404, "That player doesn't exist");
        // Names are looked up when read.
        return { ...base, key: keyOf('player', p.id), kind, game: null, player: p.id, title: '' };
      }
      if (kind === 'picture') {
        const id = (t as { picture?: unknown }).picture;
        const held = text(id) ? await pictures()?.find(id) : null;
        const p = held && (await players.get(held.player));
        if (
          !held ||
          !p ||
          (held.hidden && !can(actor, 'moderate')) ||
          !can(actor, 'player.view', { ownerId: p.id, hidden: p.hidden })
        )
          throw new HttpError(404, 'That picture is gone');
        // `copy` holds which upload this is about.
        return {
          ...base,
          key: keyOf('picture', held.id),
          kind,
          game: null,
          player: p.id,
          title: '',
          copy: held.id,
        };
      }
      if (kind === 'ai') {
        const job = (t as { job?: unknown }).job;
        const found = text(job) ? await app.services.find(SUGGESTIONS)?.get(actor.id!, job) : null;
        if (!found) throw new HttpError(404, 'That suggestion has expired');
        // Held under the maker, so deleting their account deletes the copy.
        return {
          ...base,
          key: keyOf('ai', job as string),
          kind,
          game: null,
          player: actor.id,
          title: found.game,
          copy: JSON.stringify(found.suggestion),
        };
      }
      if (kind !== 'game' && kind !== 'entry') throw new HttpError(400, 'Say what this is about');
      const game = await gameFor(app, actor, text(t.game) ? t.game : null);
      if (kind === 'game')
        return {
          ...base,
          key: keyOf('game', game.slug),
          kind,
          game: game.slug,
          player: game.ownerId,
          title: game.manifest.name,
        };
      const board = game.manifest.boards.find((b) => b.id === t.board);
      if (!board) throw new HttpError(404, "We couldn't find that leaderboard");
      if (t.day !== undefined && !isDay(t.day))
        throw new HttpError(400, 'Use a day like 2026-01-31');
      const day = t.day ?? platformDay();
      const held = text(t.entry)
        ? await boards.entry(game.slug, board, { entry: t.entry, day })
        : text(t.player)
          ? await boards.entry(game.slug, board, { player: t.player, day })
          : null;
      const author = held && !held.example ? await players.get(held.player) : null;
      const seen =
        held &&
        (held.example || author) &&
        (can(actor, 'moderate') ||
          (!held.hidden &&
            !author?.hidden &&
            // Unranked ballot entries are reachable only by their id.
            (text(t.entry) ||
              board.kind !== 'votes' ||
              !!(await boards.standing(game.slug, board, held.player, day)))));
      if (!seen) throw new HttpError(404, 'That entry is gone');
      if (held.id && isJudged(board)) {
        found.id = held.id;
        found.closes = roundOf(board, held.day ?? day)?.closes;
      }
      return entryRow(game.slug, board, held.player, held.day ?? day, held.period, held.example);
    }

    const holder = (r: Row) => (r.example ?? r.player)!;
    const heldEntry = async (r: Row, board: ManifestBoard) => {
      const held = await boards.entry(r.game!, board, { player: holder(r), day: r.day! });
      // A reset since then left this entry behind.
      return held?.period === r.period ? held : null;
    };
    const hideable = async (r: Row) => {
      if (r.kind === 'game') return !!r.player && !!(await publishing()?.game(r.game!));
      if (r.kind === 'player') return !(await players.get(r.player!))?.moderator;
      // Only the maker who asked ever saw it.
      if (r.kind === 'ai') return false;
      return true;
    };

    async function subject(r: Row): Promise<Subject> {
      const player = await person(r.player);
      const out: Subject = {
        key: r.key,
        kind: r.kind,
        title: r.title,
        game: null,
        player,
        ...(r.example ? { example: true as const } : {}),
        hidden: false,
        hideable: await hideable(r),
        gone: false,
      };
      if (r.kind === 'ai') return { ...out, player: null, suggestion: JSON.parse(r.copy!) };
      if (r.kind === 'picture') {
        const held = await pictures()?.find(r.copy!);
        return {
          ...out,
          title: player?.name ?? 'Former player',
          ...(held?.stored ? { picture: held.id } : {}),
          hidden: !!held?.hidden,
          gone: !held,
          hideable: !!held,
        };
      }
      if (r.kind === 'player')
        return {
          ...out,
          title: player?.name ?? 'Former player',
          hidden: !!(await players.get(r.player!))?.hidden,
          gone: !player,
        };
      const game: GameDetail | null = await app.catalog.get(r.game!);
      if (!game) return { ...out, gone: true, hideable: false };
      out.game = { slug: game.slug, name: game.manifest.name };
      if (r.kind === 'game')
        return {
          ...out,
          title: game.manifest.name,
          hidden: !!(await publishing()?.game(game.slug))?.hidden,
        };
      const board: ManifestBoard = JSON.parse(r.board!);
      const held = await heldEntry(r, board);
      if (!held) return { ...out, board, day: r.day!, gone: true, hideable: false };
      return {
        ...out,
        board,
        day: r.day!,
        value: held.value,
        ...(held.entry === undefined ? {} : { entry: held.entry }),
        hidden: held.hidden && !held.held,
        ...(held.held ? { held: true as const } : {}),
      };
    }

    const mark = (r: Row, hidden: boolean, by: string | null) =>
      store.tx(async () => {
        await save(r);
        await store.run(
          'UPDATE mod_targets SET hidden_at = ?, hidden_by = ? WHERE key = ?',
          hidden ? Date.now() : null,
          hidden ? by : null,
          r.key,
        );
        if (!hidden) return;
        // A crowd's worth of reports closes in batches after the commit.
        const at = Date.now();
        if ((await closeReports(r.key, at)) === BUDGET.db.batchRows)
          store.afterCommit(() => closeRest(r.key, at));
      });

    async function setHidden(r: Row, hidden: boolean, by: string) {
      if (!(await hideable(r)))
        throw new HttpError(
          400,
          r.kind === 'player'
            ? "Moderators can't be hidden"
            : r.kind === 'ai'
              ? "AI suggestions can't be hidden"
              : "This game can't be hidden",
        );
      await store.tx(async () => {
        if (r.kind === 'player' && hidden && (await players.get(r.player!))?.moderator)
          throw new HttpError(400, "Moderators can't be hidden");
        if (r.kind === 'player') {
          if (!(await players.setHidden(r.player!, hidden)))
            throw new HttpError(404, 'That player is gone');
        } else if (r.kind === 'picture') {
          if (!(await pictures()?.setHidden(r.copy!, hidden)))
            throw new HttpError(404, 'That picture is gone');
        } else if (r.kind === 'game') {
          if (!(await publishing()?.setHidden(r.game!, hidden)))
            throw new HttpError(404, 'That game is gone');
        } else {
          const board: ManifestBoard = JSON.parse(r.board!);
          if (!(await heldEntry(r, board))) throw new HttpError(404, 'That entry is gone');
          await boards.hide(r.game!, board, holder(r), hidden, r.day!);
        }
        await mark(r, hidden, by);
      });
    }

    // Entries hidden from a leaderboard show up here too.
    boards.onHide(async ({ game, board, player, day, period, hidden, by, example, cause }) => {
      // Reports on a held entry stay open for a moderator.
      if (cause === 'held') return;
      if (cause === 'withdrawn') {
        const key = keyOf('entry', game, board.id, period, player);
        const at = Date.now();
        if ((await closeReports(key, at)) === BUDGET.db.batchRows)
          store.afterCommit(() => closeRest(key, at));
        return;
      }
      if (example || (await players.get(player)))
        await mark(entryRow(game, board, player, day, period, example), hidden, by);
    });

    // Examples pass for players' entries on a ballot, so blocking one looks the same.
    const aliasOf = (entry: string) => `~${keyOf('block', entry)}`;
    const blockedExamples = (viewer: string) => boards.oversight.blocked(viewer, MOD_LIMITS.blocks);

    /** With `veil`, the blocker doesn't learn who `player` is until then. */
    async function block(
      viewer: string,
      player: string,
      on: boolean,
      veil?: number,
      example?: string,
    ) {
      if (!on) {
        if (player.startsWith('~')) {
          const hit = (await blockedExamples(viewer)).find((x) => aliasOf(x.id) === player);
          if (hit) return boards.oversight.unblock(hit.id, viewer);
        }
        const which = `viewer = ? AND ((player = ? AND ${OPEN}) OR alias = ?)`;
        const now = Date.now();
        const args = [viewer, player, now, player];
        await store.tx(async () => {
          const late = await store.get<{ player: string }>(
            `SELECT player FROM mod_blocks WHERE ${which} AND veil IS NOT NULL AND veil <= ?`,
            ...args,
            now,
          );
          if (late) await lateBlockers.tell(viewer, late.player);
          await store.run(`DELETE FROM mod_blocks WHERE ${which}`, ...args);
        });
        return;
      }
      await store.tx(async () => {
        await store.guard(`blocks:${viewer}`);
        const { n } = (await store.get<{ n: number }>(
          'SELECT count(*) AS n FROM mod_blocks WHERE viewer = ?',
          viewer,
        ))!;
        const all = n + (await blockedExamples(viewer)).length;
        if (all >= ((await players.get(viewer))?.guest ? G.blocks : MOD_LIMITS.blocks))
          throw new HttpError(409, 'You have blocked too many players');
        if (example) return boards.oversight.block(example, viewer, veil ?? 0);
        const now = Date.now();
        if (veil && veil > now) {
          await store.run(
            `INSERT INTO mod_blocks (viewer, player, at, alias, veil) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT DO NOTHING`,
            viewer,
            player,
            now,
            `~${randomBytes(12).toString('base64url')}`,
            veil,
          );
          return;
        }
        // Blocking them by name ends any anonymity.
        await store.run(
          'DELETE FROM mod_blocks WHERE viewer = ? AND player = ? AND veil > ?',
          viewer,
          player,
          now,
        );
        const { changes } = await store.run(
          'INSERT INTO mod_blocks (viewer, player, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
          viewer,
          player,
          now,
        );
        if (changes) await blockers.tell(viewer, player);
      });
    }

    /** Blocks the author of an entry, or stands in for one an example lacks. */
    const blockAuthor = (viewer: string, r: Row, found: Found, veiled: boolean) =>
      r.player
        ? block(viewer, r.player, true, veiled ? found.closes : undefined)
        : r.example && found.id
          ? block(viewer, r.example, true, found.closes, found.id)
          : undefined;

    app.route(
      'POST /api/reports',
      async ({ actor, body: read, req }) => {
        const o = body<NewReport>(await read());
        if (!isReason(o.reason)) throw new HttpError(400, 'Choose a reason');
        if (o.note !== undefined && typeof o.note !== 'string')
          throw new HttpError(400, 'Bad note');
        const note = (o.note ?? '').trim();
        if (note.length > REPORT_NOTE_MAX)
          throw new HttpError(400, `Use ${REPORT_NOTE_MAX} characters or fewer`);
        limit(actor.id!);
        const found: Found = {};
        const r = await resolve(actor, o.target, found);
        const about =
          r.kind === 'game' && actor.guest
            ? await gameFor(app, actor, r.game)
            : { ownerId: r.player };
        requireCan(actor, REPORT_ACTION[r.kind], about);
        // A plain block would show up in the reporter's list and reveal the author.
        const named = o.target as { entry?: unknown; player?: unknown };
        const unnamed = r.kind === 'entry' && text(named.entry) && named.player !== r.player;
        if (o.block === true && unnamed && !found.id)
          throw new HttpError(
            400,
            "Entries on a ballot are anonymous, so their authors can't be blocked",
          );
        if (o.block === true && r.kind === 'ai')
          throw new HttpError(400, 'There is nobody to block here');
        const tooMany = () => new HttpError(429, 'Create an account to send more reports.');
        // Counted once, however often the transaction runs.
        let counted = false;
        await store.tx(async () => {
          await guardReports(actor.id!);
          const now = Date.now();
          const { n } = (await store.get<{ n: number }>(
            'SELECT count(*) AS n FROM mod_reports WHERE reporter = ? AND at > ?',
            actor.id,
            now - DAY,
          ))!;
          if (actor.guest) {
            const again = await store.get(
              'SELECT 1 FROM mod_reports WHERE target = ? AND reporter = ? AND closed IS NULL',
              r.key,
              actor.id,
            );
            if (!again) {
              if (n >= G.reports) throw tooMany();
              if (!counted) {
                try {
                  guestReports(req);
                  allGuestReports('all');
                } catch {
                  throw tooMany();
                }
                counted = true;
              }
            }
          } else if (n >= MOD_LIMITS.reportsPerDay)
            throw new HttpError(429, "You've sent a lot of reports today. Try again tomorrow.");
          await save(r);
          // Reporting the same thing twice keeps the first report.
          const { changes } = await store.run(
            'INSERT INTO mod_reports (target, reporter, reason, note, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
            r.key,
            actor.id,
            o.reason!,
            note,
            now,
          );
          // Sending goes on after the answer.
          if (changes) store.afterCommit(() => void alerts?.arrived());
          if (found.id) await boards.oversight.report(found.id, actor.id!);
          if (o.block === true) await blockAuthor(actor.id!, r, found, unnamed);
        });
        return { ok: true };
      },
      // Guests may report players and private games. Each kind is checked once resolved.
      { allow: 'player.report', bodyBytes: 4096 },
    );

    app.route(
      'GET /api/blocks',
      async ({ actor }): Promise<Blocked[]> => {
        const rows = await store.all<{
          player: string;
          at: number;
          alias: string | null;
          veil: number | null;
        }>(
          'SELECT player, at, alias, veil FROM mod_blocks WHERE viewer = ? ORDER BY at DESC',
          actor.id,
        );
        const now = Date.now();
        const veiled = (r: (typeof rows)[number]) => !!r.alias && (r.veil ?? 0) > now;
        const names = await players.names(rows.filter((r) => !veiled(r)).map((r) => r.player));
        const unnamed = (id: string, at: number): Blocked => ({
          id,
          name: 'A player you blocked',
          at,
          anonymous: true,
        });
        const list = rows.map((r) =>
          veiled(r)
            ? unnamed(r.alias!, r.at)
            : { id: r.player, name: names.get(r.player) ?? 'Hidden player', at: r.at },
        );
        for (const x of await blockedExamples(actor.id!)) list.push(unnamed(aliasOf(x.id), x.at));
        return list.sort((a, b) => b.at - a.at);
      },
      { allow: 'player.block' },
    );
    app.route(
      'POST /api/blocks',
      async ({ actor, body: read }) => {
        const { target } = body<BlockAuthor>(await read());
        if (target?.kind !== 'entry') throw new HttpError(400, 'Name an entry');
        limit(actor.id!);
        const found: Found = {};
        const r = await resolve(actor, target, found);
        if (!found.id) throw new HttpError(400, "This entry's author can't be blocked here");
        requireCan(actor, 'player.block', { ownerId: r.player });
        await blockAuthor(actor.id!, r, found, true);
        return { ok: true };
      },
      { allow: 'entry.report', bodyBytes: 1024 },
    );
    app.route(
      'POST /api/blocks/:player',
      async ({ actor, params, require, body: read }) => {
        const { blocked: on } = body<{ blocked: boolean }>(await read());
        if (typeof on !== 'boolean') throw new HttpError(400, 'blocked is true or false');
        require('player.block', { ownerId: params.player });
        limit(actor.id!);
        if (on) {
          const p = await players.get(params.player);
          if (!p || !can(actor, 'player.view', { ownerId: p.id, hidden: p.hidden }))
            throw new HttpError(404, "That player doesn't exist");
        }
        await block(actor.id!, params.player, on);
        return { ok: true };
      },
      { allow: 'player.block', bodyBytes: 1024 },
    );

    const mod = { allow: 'moderate' as const, bodyBytes: 2048 };
    app.route(
      'GET /api/moderation',
      async (): Promise<ModerationQueue> => {
        const open = await store.all<Row & { n: number }>(
          `SELECT t.*, count(*) AS n FROM mod_reports r JOIN mod_targets t ON t.key = r.target
           WHERE r.closed IS NULL GROUP BY t.key ORDER BY n DESC, min(r.at) LIMIT ?`,
          MOD_LIMITS.cases,
        );
        const cases: ReportCase[] = [];
        for (const r of open) {
          const reports = await sequential.map(
            await store.all<Omit<Report, 'by'> & { reporter: string }>(
              `SELECT reason, note, reporter, at FROM mod_reports
               WHERE target = ? AND closed IS NULL ORDER BY at DESC, id DESC LIMIT ?`,
              r.key,
              MOD_LIMITS.shown,
            ),
            async ({ reporter, ...x }) => ({ ...x, by: await person(reporter) }),
          );
          cases.push({ subject: await subject(r), count: r.n, reports });
        }
        const hidden = [];
        for (const r of await store.all<Row>(
          'SELECT * FROM mod_targets WHERE hidden_at IS NOT NULL ORDER BY hidden_at DESC LIMIT ?',
          MOD_LIMITS.cases,
        )) {
          const s = await subject(r);
          if (s.gone || !s.hidden) {
            // Unless someone hid it again meanwhile.
            await store.run(
              'UPDATE mod_targets SET hidden_at = NULL, hidden_by = NULL WHERE key = ? AND hidden_at = ?',
              r.key,
              r.hidden_at,
            );
            continue;
          }
          hidden.push({ subject: s, at: r.hidden_at!, by: await person(r.hidden_by) });
        }
        return { cases, hidden };
      },
      mod,
    );
    app.route(
      'POST /api/moderation/act',
      async ({ actor, body: read }) => {
        const o = body<DirectAction>(await read());
        if (typeof o.hidden !== 'boolean') throw new HttpError(400, 'hidden is true or false');
        await setHidden(await resolve(actor, o.target), o.hidden, actor.id!);
        return { ok: true };
      },
      mod,
    );
    app.route(
      'POST /api/moderation/:key',
      async ({ actor, params, body: read }) => {
        const { action } = body<ModerationAction>(await read());
        const r = await row(params.key);
        if (!r) throw new HttpError(404, 'That is no longer in the queue');
        if (action === 'dismiss') {
          const held = r.kind === 'entry' ? await heldEntry(r, JSON.parse(r.board!)) : null;
          if (held?.id) await boards.oversight.clear(held.id);
          await closeRest(r.key, Date.now());
        } else if (action === 'hide' || action === 'restore')
          await setHidden(r, action === 'hide', actor.id!);
        else throw new HttpError(400, 'Unknown action');
        return { ok: true };
      },
      mod,
    );
  },
});

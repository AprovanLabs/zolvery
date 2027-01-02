import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  type Account,
  type Actor,
  cleanName,
  GUEST,
  GUEST_ACTIVE_DAYS,
  GUEST_DAYS,
  GUEST_MAX_DAYS,
  type Invite,
  type Makers,
  NAME_MAX,
  NOTE_MAX,
  nameKey,
  type Profile,
  TERMS_VERSION,
} from 'zolvery/platform';
import type { Guests, HeldSuspensions, Players, Sessions } from '../core/app';
import { FAKE_PREFIX, type Identity } from '../core/auth';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { Change, Journal } from '../core/journal';
import { crowded } from '../core/limit';
import { lookups, serializer } from '../core/shared';
import { inBatches, isStoreError, type Param, type Store } from '../core/store';
import { refuseName } from './names';
import { Refused } from './outside';

export const MIGRATIONS = [
  `CREATE TABLE players (
     id TEXT PRIMARY KEY,
     subject TEXT NOT NULL UNIQUE,
     email TEXT NOT NULL,
     name TEXT NOT NULL,
     name_key TEXT NOT NULL UNIQUE,
     named INTEGER NOT NULL DEFAULT 0,
     maker INTEGER NOT NULL DEFAULT 0,
     moderator INTEGER NOT NULL DEFAULT 0,
     created INTEGER NOT NULL
   );
   CREATE INDEX players_email ON players(email);
   CREATE INDEX players_roles ON players(maker, moderator);
   CREATE TABLE sessions (
     hash TEXT PRIMARY KEY,
     player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
     expires INTEGER NOT NULL
   );
   CREATE INDEX sessions_player ON sessions(player, expires);
   CREATE INDEX sessions_expires ON sessions(expires);
   CREATE TABLE invites (
     id TEXT PRIMARY KEY,
     hash TEXT NOT NULL UNIQUE,
     note TEXT NOT NULL,
     created_by TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
     created INTEGER NOT NULL,
     expires INTEGER NOT NULL
   );`,
  `CREATE TABLE api_tokens (
     id TEXT PRIMARY KEY,
     hash TEXT NOT NULL UNIQUE,
     player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     scope TEXT NOT NULL,
     created INTEGER NOT NULL,
     expires INTEGER NOT NULL,
     used INTEGER
   );
   CREATE INDEX api_tokens_player ON api_tokens(player);`,
  `ALTER TABLE players ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE players ADD COLUMN terms INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE players ADD COLUMN terms_at INTEGER;`,
  // When a guest without an account expires. Null for accounts.
  `ALTER TABLE players ADD COLUMN guest INTEGER;
   CREATE INDEX players_guest ON players(guest) WHERE guest IS NOT NULL;`,
  // Players shut out. While a row exists, `players.hidden` has the `SUSPENDED` bit.
  `CREATE TABLE suspensions (
     player TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
     at INTEGER NOT NULL
   );
   CREATE INDEX suspensions_at ON suspensions(at);`,
  // Tokens of the retired command line tool.
  'DROP TABLE api_tokens;',
];

// Bits of `players.hidden`. Anything but 0 hides the player, also where other
// features read the column.
const MODERATED = 1;
const SUSPENDED = 2;
const isSuspended = (p: PlayerRow) => (p.hidden & SUSPENDED) !== 0;

const DAY = 86_400_000;
export const SESSION_MS = 30 * DAY;
const INVITE_MS = 14 * DAY;
export const GUEST_MS = GUEST_DAYS * DAY;
export const GUEST_MAX_MS = GUEST_MAX_DAYS * DAY;

export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const hash = (t: string) => createHash('sha256').update(t).digest('base64url');
const isToken = (t: unknown): t is string => typeof t === 'string' && /^[\w-]{43}$/.test(t);

export interface PlayerRow {
  id: string;
  subject: string;
  email: string;
  name: string;
  named: number;
  maker: number;
  moderator: number;
  created: number;
  hidden: number;
  /** The version of the terms last accepted, or 0. */
  terms: number;
  /** When this guest expires, or null for an account. */
  guest: number | null;
}

/** A guest who gave no name and only plays daily matches. Other guests are always named. */
export const isVisitor = (p: PlayerRow) => !!p.guest && !p.named;

export const toActor = (p: PlayerRow): Actor => ({
  id: p.id,
  name: p.name,
  maker: !!p.maker && !isSuspended(p),
  moderator: !!p.moderator && !isSuspended(p),
  ...(p.hidden ? { hidden: true as const } : {}),
  ...(p.terms === TERMS_VERSION
    ? {}
    : { terms: { version: TERMS_VERSION, ...(p.terms ? { again: true as const } : {}) } }),
  ...(p.guest ? { guest: { until: p.guest } } : {}),
});
const toProfile = (p: PlayerRow): Profile => ({
  id: p.id,
  name: p.name,
  maker: !!p.maker,
  joined: p.created,
  ...(p.hidden ? { hidden: true as const } : {}),
  ...(p.guest ? { guest: true as const } : {}),
});
export const toAccount = (p: PlayerRow): Account => ({
  ...toProfile(p),
  email: p.email,
  moderator: !!p.moderator,
  named: !!p.named,
});

const gone = () => new HttpError(404, 'This invite has expired or was already used');

// Kinds of journal entries: deleted players, and identities still to remove at the issuer.
const DELETED = 'account';
const OWED = 'identity';
// More kinds: lifted suspensions, deletions made without an owner, owed identities
// those left, and the hold on such deletions.
const LIFTED = 'lifted';
const EXPIRED = 'expired';
const UNATTENDED = 'unattended';
const HOLD = 'hold';

/** Thrown when someone signs in to an account whose deletion is under way. */
export class BeingDeleted extends Error {}
/** Thrown when someone signs in to a suspended account. */
export class Suspended extends Error {
  constructor(readonly at: number) {
    super('This account is suspended');
  }
}
/** A deletion the server makes without the owner. */
interface Unattended {
  /** Asked inside the deleting transaction, it can call the deletion off. */
  still: () => Promise<boolean>;
  /** Whether it counts toward the daily limit. */
  counted: boolean;
}

interface SessionRow {
  player: string;
  expires: number;
}

/** Rows for any number of ids, asked for in parts that fit one statement. */
async function eachPart<T>(
  ids: readonly string[],
  read: (part: readonly string[]) => Promise<T[]>,
): Promise<T[]> {
  const most = BUDGET.db.params;
  if (ids.length <= most) return ids.length ? read(ids) : [];
  const all = [...new Set(ids)];
  const out: T[] = [];
  for (let i = 0; i < all.length; i += most) out.push(...(await read(all.slice(i, i + most))));
  return out;
}

export function createPlayers(
  db: Store,
  journal: Journal,
  moderatorEmail?: string,
  guestPrefix = 'guest:',
) {
  const hooks: Parameters<Players['onDelete']>[0][] = [];
  const drains: ((id: string) => Promise<void>)[] = [];
  const mergers: Parameters<Guests['onMerge']>[0][] = [];
  const joiners: Parameters<Guests['onJoin']>[0][] = [];
  const hiders: Parameters<Players['onHide']>[0][] = [];
  const enders: Parameters<Sessions['onEnd']>[0][] = [];
  const replacers: Parameters<Sessions['onReplace']>[0][] = [];
  const first = moderatorEmail?.trim().toLowerCase();

  const known = lookups<PlayerRow>(db, BUDGET.auth.cached);
  const open = lookups<SessionRow>(db, BUDGET.auth.cached);
  const row = (id: string) =>
    known.get(id, () => db.get<PlayerRow>('SELECT * FROM players WHERE id = ?', id));
  /** Changes one player inside a transaction. */
  const change = async (id: string, sql: string, ...params: Param[]) => {
    known.drop(id);
    return db.run(sql, ...params, id);
  };
  /** Ends sessions inside a transaction. */
  const endSessions = async (where: string, ...params: Param[]) => {
    const ended = await db.all<{ hash: string }>(
      `DELETE FROM sessions WHERE ${where} RETURNING hash`,
      ...params,
    );
    for (const s of ended) open.drop(s.hash);
    return ended.length;
  };
  const liveSession = async (id: string) => {
    const s = await open.get(id, () =>
      db.get<SessionRow>('SELECT player, expires FROM sessions WHERE hash = ?', id),
    );
    return s && s.expires > Date.now() ? s : undefined;
  };
  const taken = async (name: string, except = '') =>
    !!(await db.get('SELECT 1 FROM players WHERE name_key = ? AND id != ?', nameKey(name), except));

  /** A transaction that claims a name, tried again when another claimed it meanwhile. */
  async function claiming<T>(work: () => Promise<T>): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await db.tx(work);
      } catch (e) {
        if (i >= BUDGET.auth.nameTries || !isStoreError(e, 'constraint')) throw e;
      }
    }
  }

  /** Makes the configured player a moderator and maker while no moderator exists. */
  async function bootstrap(only?: { id: string; email: string }) {
    if (!first || (only && only.email !== first)) return;
    await db.tx(async () => {
      await db.guard('auth:moderator');
      if (await db.get('SELECT 1 FROM players WHERE moderator = 1 LIMIT 1')) return;
      const p = await db.get<PlayerRow>(
        'SELECT * FROM players WHERE email = ? ORDER BY created DESC, id DESC LIMIT 1',
        first,
      );
      // Moderators can't be suspended, so this waits until the suspension ends.
      if (!p || (only && p.id !== only.id) || isSuspended(p)) return;
      await change(p.id, 'UPDATE players SET moderator = 1, maker = 1 WHERE id = ?');
      db.afterCommit(() => console.log(`Player ${p.id} is now the first moderator`));
    });
  }

  const free = async (name: string) => !refuseName(name) && !(await taken(name));

  /** A free name close to the one a guest used. */
  async function nearby(name: string) {
    const stem = [...name]
      .slice(0, NAME_MAX - 5)
      .join('')
      .trim();
    for (let i = 0; i < 5; i++) {
      const next = `${stem} ${randomInt(10, 10_000)}`;
      if (await free(next)) return next;
    }
    return startingName('');
  }

  async function startingName(suggestion: string) {
    if (await free(suggestion)) return cleanName(suggestion);
    for (;;) {
      const name = `Player ${randomInt(1000, 1_000_000)}`;
      if (!(await taken(name))) return name;
    }
  }

  const invite = async (t: unknown) => {
    const i = isToken(t)
      ? await db.get<Invite>(
          'SELECT id, note, created, expires FROM invites WHERE hash = ? AND expires > ?',
          hash(t),
          Date.now(),
        )
      : undefined;
    if (!i) throw gone();
    return i;
  };

  const service: Players = {
    async get(id) {
      const p = await row(id);
      return p ? toActor(p) : null;
    },
    named: async (name) =>
      (await db.get<{ id: string }>('SELECT id FROM players WHERE name_key = ?', nameKey(name)))
        ?.id ?? null,
    async names(ids) {
      const rows = await eachPart(ids, (part) =>
        db.all<{ id: string; name: string }>(
          'SELECT id, name FROM players WHERE hidden = 0 AND id IN (?)',
          part,
        ),
      );
      return new Map(rows.map((p) => [p.id, p.name]));
    },
    async joined(ids) {
      const rows = await eachPart(ids, (part) =>
        db.all<{ id: string; created: number }>(
          'SELECT id, created FROM players WHERE hidden = 0 AND guest IS NULL AND id IN (?)',
          part,
        ),
      );
      return new Map(rows.map((p) => [p.id, p.created]));
    },
    async joinedBetween(from, to, limit) {
      const rows = await db.all<{ id: string; created: number }>(
        `SELECT id, created FROM players WHERE hidden = 0 AND guest IS NULL
         AND created >= ? AND created < ? ORDER BY created DESC, id LIMIT ?`,
        from,
        to,
        limit,
      );
      return new Map(rows.map((p) => [p.id, p.created]));
    },
    onDelete(hook, o) {
      hooks.push(hook);
      if (o?.drain) drains.push(o.drain);
    },
    setHidden: async (id, hidden) =>
      db.tx(async () => {
        const p = await row(id);
        if (!p) return false;
        await hide(p, MODERATED, hidden);
        return true;
      }),
    onHide: (hook) => void hiders.push(hook),
    setSuspended: async (id, suspended) =>
      db.tx(async () => {
        const p = await row(id);
        if (!p || deleted(id)) return false;
        if (suspended && p.moderator) return false;
        if (isSuspended(p) === suspended) return true;
        if (suspended) {
          // Later than any lifted one, so that replaying lifts leaves this one alone.
          const at = Math.max(Date.now(), lifted(id) + 1);
          await db.run('INSERT INTO suspensions (player, at) VALUES (?, ?)', id, at);
          await endSessions('player = ?', id);
          await hide(p, SUSPENDED, true);
        } else {
          const s = await db.get<{ at: number }>('SELECT at FROM suspensions WHERE player = ?', id);
          await lift(p);
          // Written before the commit, so an older backup can't bring the suspension back.
          if (s) await journal.record({ kind: LIFTED, key: id, value: String(s.at) });
        }
        return true;
      }),
    removeSuspended: (before, limit, perDay) =>
      expiring('all', async () => {
        const approved = Number(journal.get(HOLD, 'approved') ?? 0);
        let gone = await removeDue(0, Math.min(approved, before), limit, false);
        const due = await dueCount(approved, before);
        if (!due) {
          if (journal.get(HOLD, 'since')) await journal.record(unhold);
          return gone;
        }
        if (journal.get(HOLD, 'since')) return gone;
        const dayAgo = Date.now() - DAY;
        const recent = journal
          .keys(EXPIRED)
          .filter((k) => Number(journal.get(EXPIRED, k)) > dayAgo).length;
        if (recent + due > perDay) {
          await journal.record({ kind: HOLD, key: 'since', value: String(Date.now()), hold: true });
          console.warn(`Held back ${due} deletions of suspended players`);
          return gone;
        }
        gone += await removeDue(approved, before, limit - gone, true);
        return gone;
      }),
    async heldSuspensions(before): Promise<HeldSuspensions | null> {
      const since = Number(journal.get(HOLD, 'since') ?? 0);
      if (!since) return null;
      const approved = Number(journal.get(HOLD, 'approved') ?? 0);
      const r = (await db.get<{ n: number; last: number | null }>(
        `SELECT count(*) AS n, max(s.at) AS last ${DUE}`,
        approved,
        before,
      ))!;
      return r.n ? { since, count: r.n, through: r.last! } : null;
    },
    releaseHeld: (through) =>
      expiring('all', async () => {
        if (!journal.get(HOLD, 'since')) return false;
        await journal.record(unhold, {
          kind: HOLD,
          key: 'approved',
          value: String(through),
          hold: true,
        });
        return true;
      }),
    suspended: async (limit) =>
      (
        await db.all<PlayerRow & { at: number }>(
          `SELECT p.id, p.name, p.guest, s.at FROM suspensions s JOIN players p ON p.id = s.player
           ORDER BY s.at DESC, s.player LIMIT ?`,
          limit,
        )
      ).map((p) => ({ id: p.id, name: p.name, guest: !!p.guest, at: p.at })),
  };

  /** Sets one reason to hide a player inside a transaction. Hooks hear the outcome change. */
  async function hide(p: PlayerRow, why: number, on: boolean) {
    const next = on ? p.hidden | why : p.hidden & ~why;
    if (next === p.hidden) return;
    await change(p.id, 'UPDATE players SET hidden = ? WHERE id = ?', next);
    if (!next !== !p.hidden) for (const hook of hiders) await hook(p.id, !!next);
  }

  const lifted = (id: string) => Number(journal.get(LIFTED, id) ?? 0);
  async function lift(p: PlayerRow) {
    await db.run('DELETE FROM suspensions WHERE player = ?', p.id);
    await hide(p, SUSPENDED, false);
  }

  const bySubject = async (subject: string) =>
    (await db.get<{ id: string }>('SELECT id FROM players WHERE subject = ?', subject))?.id;

  function checkTerms(version: unknown) {
    if (!Number.isInteger(version)) throw new HttpError(400, 'Name the version you read');
    if (version !== TERMS_VERSION)
      throw new HttpError(409, 'The terms have changed. Reload to read the new version.');
  }

  function checkName(raw: unknown) {
    const problem = refuseName(raw);
    if (problem) throw new HttpError(400, problem);
    return cleanName(raw as string);
  }

  const runAfter = (fn: void | (() => unknown)) => {
    if (typeof fn === 'function') db.afterCommit(fn);
  };

  const removing = serializer();
  const deleted = (id: string) => journal.get(DELETED, id) !== null;
  /** Players whose recorded deletion is under way or didn't finish. */
  const unfinished = new Set<string>();

  async function erase(id: string, owe: boolean, quiet: boolean, auto?: Unattended) {
    const record = async (p: PlayerRow) => {
      const changes: Change[] = [];
      if (!quiet && !deleted(id)) changes.push({ kind: DELETED, key: id, value: 'deleted' });
      const key = hash(p.subject);
      if (owe && journal.get(OWED, key) === null) {
        changes.push({ kind: OWED, key, value: p.subject, hold: true });
        if (auto) changes.push({ kind: UNATTENDED, key, value: '1', hold: true });
      }
      if (auto?.counted && journal.get(EXPIRED, id) === null)
        changes.push({ kind: EXPIRED, key: id, value: String(Date.now()) });
      if (changes.length) await journal.record(...changes);
    };
    const once = async () =>
      db.tx(async () => {
        const p = await row(id);
        if (!p || (auto && !(await auto.still()))) return false;
        // Forgotten ahead of what hooks do after the commit.
        known.drop(id);
        for (const s of await db.all<{ hash: string }>(
          'SELECT hash FROM sessions WHERE player = ?',
          id,
        ))
          open.drop(s.hash);
        for (const hook of hooks) runAfter(await hook(id));
        await db.run('DELETE FROM players WHERE id = ?', id);
        // Written before the commit, so a deletion that happened is never forgotten.
        await record(p);
        return true;
      });
    try {
      return await once();
    } catch (e) {
      if (!drains.length || !isStoreError(e, 'limit')) throw e;
    }
    // Too much for one transaction: record it, shut the player out, and clear in stages.
    const p = await row(id);
    if (!p || (auto && !(await auto.still()))) return false;
    await record(p);
    if (deleted(id)) unfinished.add(id);
    await db.tx(() => endSessions('player = ?', id));
    for (const drain of drains) await drain(id);
    return once();
  }

  /**
   * `owe` also records that the player's identity is still to be removed at the issuer.
   * `quiet` leaves out the journal, for guests that expire or never played.
   * `auto` marks a deletion made without the owner.
   */
  const remove = (id: string, owe = false, quiet = false, auto?: Unattended) =>
    removing(id, async () => {
      try {
        const done = await erase(id, owe, quiet, auto);
        unfinished.delete(id);
        return done;
      } catch (e) {
        if (deleted(id)) unfinished.add(id);
        throw e;
      }
    });

  const settling = serializer();
  const settled = (subject: string) => {
    const key = hash(subject);
    const changes: Change[] = [{ kind: OWED, key, value: null }];
    if (journal.get(UNATTENDED, key) !== null) changes.push({ kind: UNATTENDED, key, value: null });
    return journal.record(...changes);
  };

  const expiring = serializer();
  const unhold: Change = { kind: HOLD, key: 'since', value: null };
  /** Suspensions made after one time and up to another, whose players may be deleted. */
  const DUE = `FROM suspensions s JOIN players p ON p.id = s.player
    WHERE s.at > ? AND s.at <= ? AND p.moderator = 0`;
  const dueCount = async (after: number, before: number) =>
    (await db.get<{ n: number }>(`SELECT count(*) AS n ${DUE}`, after, before))!.n;
  async function removeDue(after: number, before: number, limit: number, counted: boolean) {
    if (limit <= 0 || before <= after) return 0;
    const due = await db.all<{ id: string; guest: number | null; subject: string }>(
      `SELECT p.id, p.guest, p.subject ${DUE} ORDER BY s.at, s.player LIMIT ?`,
      after,
      before,
      limit,
    );
    let n = 0;
    for (const p of due) {
      // Without the owner present the issuer's record stays owed, as after a failed removal.
      const owe = !p.guest && !p.subject.startsWith(FAKE_PREFIX);
      const still = async () =>
        !!(await db.get(`SELECT 1 ${DUE} AND s.player = ?`, after, before, p.id));
      try {
        if (await remove(p.id, owe, false, { still, counted })) n++;
      } catch (e) {
        console.error('Deleting a suspended player failed:', (e as Error).message);
      }
    }
    return n;
  }

  /** Finishes a recorded deletion of this identity's player that was cut short. */
  async function finish(subject: string) {
    if (!unfinished.size) return;
    const id = await bySubject(subject);
    if (id && deleted(id)) await remove(id);
  }

  const liveGuest = async (id: string | undefined) => {
    const p = id ? await row(id) : undefined;
    return p?.guest && p.guest > Date.now() && !deleted(p.id) && !isSuspended(p) ? p : undefined;
  };

  // Sessions remembered past their end are refused all the same.
  const expireSessions = async (limit: number) =>
    (
      await db.run(
        'DELETE FROM sessions WHERE hash IN (SELECT hash FROM sessions WHERE expires <= ? LIMIT ?)',
        Date.now(),
        limit,
      )
    ).changes;

  /** A guest with `name`, or a visitor without one. Each kind has a limit of its own. */
  async function newGuest(name: string | null, admit: (alive: number) => void) {
    const named = name === null ? 0 : 1;
    let admitted = false;
    return db.tx(async () => {
      await db.guard('auth:guests');
      const now = Date.now();
      const { n } = (await db.get<{ n: number }>(
        'SELECT count(*) AS n FROM players WHERE guest IS NOT NULL AND named = ?',
        named,
      ))!;
      if (named && n >= BUDGET.guests.total)
        throw new HttpError(503, 'Too many guests are playing. Create an account to join.');
      if (!named && n >= BUDGET.guests.daily.visitors) throw crowded();
      // A retried transaction doesn't count against rate limits twice.
      if (!admitted) admit(n);
      admitted = true;
      const id = token(9);
      const t = token();
      // The key can't be a real name, so guests never hold one back from accounts.
      await db.run(
        `INSERT INTO players (id, subject, email, name, name_key, named, created, terms, terms_at, guest)
           VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?)`,
        id,
        guestPrefix + id,
        name ?? GUEST.name,
        `~${id}`,
        named,
        now,
        named ? TERMS_VERSION : 0,
        named ? now : null,
        now + GUEST_MS,
      );
      await db.run(
        'INSERT INTO sessions (hash, player, expires) VALUES (?, ?, ?)',
        hash(t),
        id,
        now + GUEST_MS,
      );
      return { player: (await row(id))!, token: t };
    });
  }

  return {
    service,
    remove,
    finish,
    /**
     * Deletes again every deleted player that a restored backup brought back, and lifts
     * again the suspensions it brought back, along with any of a moderator.
     */
    async replay() {
      let n = 0;
      const back = await eachPart(journal.keys(DELETED), (part) =>
        db.all<{ id: string }>('SELECT id FROM players WHERE id IN (?)', part),
      );
      for (const { id } of back) if (await remove(id)) n++;
      if (n) console.log(`Removed ${n} deleted accounts that a restore brought back`);
      const revived = await eachPart(journal.keys(LIFTED), (part) =>
        db.all<{ player: string; at: number }>(
          'SELECT player, at FROM suspensions WHERE player IN (?)',
          part,
        ),
      );
      const mods = await db.all<{ player: string }>(
        'SELECT s.player FROM suspensions s JOIN players p ON p.id = s.player WHERE p.moderator = 1',
      );
      const again = new Set([
        ...revived.filter((s) => s.at <= lifted(s.player)).map((s) => s.player),
        ...mods.map((s) => s.player),
      ]);
      for (const id of again)
        await db.tx(async () => {
          const p = await row(id);
          if (p) await lift(p);
        });
      if (again.size) console.log(`Lifted ${again.size} suspensions again`);
    },
    /** Tries again to finish deletions cut short, and drops expired sessions. */
    async tidy() {
      for (const id of [...unfinished])
        await remove(id).catch((e) =>
          console.error('Finishing an account deletion failed:', (e as Error).message),
        );
      await inBatches(db, expireSessions);
    },
    /** True while the issuer still holds an identity whose account was deleted. */
    owes: async (subject: string) =>
      journal.get(OWED, hash(subject)) !== null && !(await bySubject(subject)),
    settled,
    /** Leaves an owed identity to its owner, whose own attempt to remove it failed. */
    async awaitOwner(subject: string) {
      const key = hash(subject);
      if (journal.get(UNATTENDED, key) !== null)
        await journal.record({ kind: UNATTENDED, key, value: null });
    },
    /**
     * Tries to remove up to `limit` owed identities left by deletions made without an
     * owner. Others wait for their owners. Stops when the issuer is unreachable. The
     * next sweep tries the rest again. Returns how many went.
     */
    settleOwed: (forget: (subject: string) => Promise<void>, limit: number) =>
      settling('owed', async () => {
        let n = 0;
        let tries = 0;
        for (const key of journal.keys(UNATTENDED)) {
          if (tries >= limit) break;
          const subject = journal.get(OWED, key);
          // A deletion still under way keeps its player.
          if (!subject || (await bySubject(subject))) continue;
          tries++;
          try {
            await forget(subject);
          } catch (e) {
            console.error('Removing a sign-in identity failed:', (e as Error).message);
            if (e instanceof Refused) continue;
            break;
          }
          await settled(subject);
          n++;
        }
        return n;
      }),
    row,
    bootstrap,
    profile: async (id: string) => {
      const p = await row(id);
      return p && !isVisitor(p) ? toProfile(p) : null;
    },

    onMerge: (hook: Parameters<Guests['onMerge']>[0]) => void mergers.push(hook),
    onJoin: (hook: Parameters<Guests['onJoin']>[0]) => void joiners.push(hook),

    /** Creates a guest with one session that ends when the guest does. */
    async addGuest(raw: unknown, terms: unknown, admit: (alive: number) => void = () => {}) {
      const name = checkName(raw);
      checkTerms(terms);
      return newGuest(name, admit);
    },
    /** Creates a visitor, who shares nothing and so needs no name or terms. */
    addVisitor: (admit: (alive: number) => void = () => {}) => newGuest(null, admit),
    /** Moves what a visitor played to the guest they became, then deletes the visitor. */
    async absorb(visitor: string, guest: string) {
      await db.tx(async () => {
        const v = await liveGuest(visitor);
        if (!v || !isVisitor(v) || !(await liveGuest(guest))) return;
        await endSessions('player = ?', visitor);
        for (const hook of mergers) runAfter(await hook(visitor, guest));
        for (const hook of joiners) await hook(visitor, guest);
      });
      await remove(visitor, false, true);
    },

    /** Moves a guest's end to some days from now, within the most a guest lasts. */
    async keepGuest(id: string) {
      const later = (p: PlayerRow | undefined) => {
        if (!p?.guest || p.hidden || isVisitor(p)) return null;
        const until = Math.min(Date.now() + GUEST_ACTIVE_DAYS * DAY, p.created + GUEST_MAX_MS);
        // Writing once an hour is close enough.
        return until < p.guest + 3600_000 ? null : until;
      };
      if (later(await liveGuest(id)) === null) return;
      await db.tx(async () => {
        // The guest may have signed up or been hidden meanwhile.
        const until = later(await liveGuest(id));
        if (until === null) return;
        await change(id, 'UPDATE players SET guest = ? WHERE id = ?', until);
        for (const s of await db.all<{ hash: string }>(
          'UPDATE sessions SET expires = ? WHERE player = ? RETURNING hash',
          until,
          id,
        ))
          open.drop(s.hash);
      });
    },

    /** Deletes guests whose time is up. Returns how many went. */
    async expireGuests(limit = 600) {
      const old = await db.all<{ id: string }>(
        'SELECT id FROM players WHERE guest IS NOT NULL AND guest <= ? ORDER BY guest LIMIT ?',
        Date.now(),
        limit,
      );
      // A restored guest is still expired, so this needs no journal entry.
      for (const { id } of old) await remove(id, false, true);
      return old.length;
    },

    /**
     * Finds or creates the player for an identity and opens a session. A new
     * account takes over the `guest` who signed in. An existing one takes what
     * merge hooks move, and the guest is deleted.
     */
    async signIn(who: Identity, guestId?: string): Promise<{ player: PlayerRow; token: string }> {
      await finish(who.subject);
      const { spent, ...out } = await claiming(async () => {
        let spent: { id: string; quiet: boolean } | undefined;
        const now = Date.now();
        const email = who.email.trim().toLowerCase();
        const guest = await liveGuest(guestId);
        const held = guest
          ? await db.all<{ hash: string }>('SELECT hash FROM sessions WHERE player = ?', guest.id)
          : [];
        let id = await bySubject(who.subject);
        if (id) {
          if (deleted(id)) throw new BeingDeleted('This account is being deleted');
          if (isSuspended((await row(id))!)) {
            const s = await db.get<{ at: number }>(
              'SELECT at FROM suspensions WHERE player = ?',
              id,
            );
            throw new Suspended(s?.at ?? now);
          }
          await change(id, 'UPDATE players SET email = ? WHERE id = ?', email);
          if (guest) {
            spent = { id: guest.id, quiet: isVisitor(guest) };
            if (!guest.hidden && !(await row(id))!.hidden) {
              for (const hook of mergers) runAfter(await hook(guest.id, id));
              for (const hook of joiners) await hook(guest.id, id);
            }
          }
        } else if (guest) {
          id = guest.id;
          const visitor = isVisitor(guest);
          const kept = !visitor && (await free(guest.name));
          const name = visitor
            ? await startingName(who.name)
            : kept
              ? guest.name
              : await nearby(guest.name);
          await endSessions('player = ?', id);
          await change(
            id,
            'UPDATE players SET subject = ?, email = ?, name = ?, name_key = ?, named = ?, created = ?, guest = NULL WHERE id = ?',
            who.subject,
            email,
            name,
            nameKey(name),
            +kept,
            visitor ? now : guest.created,
          );
          if (!guest.hidden) for (const hook of joiners) await hook(id, id);
        } else {
          id = token(9);
          const name = await startingName(who.name);
          await db.run(
            'INSERT INTO players (id, subject, email, name, name_key, created) VALUES (?, ?, ?, ?, ?, ?)',
            id,
            who.subject,
            email,
            name,
            nameKey(name),
            now,
          );
        }
        await bootstrap({ id, email });
        const t = token();
        // `tidy` clears what one batch leaves.
        await expireSessions(BUDGET.db.batchRows);
        await db.run(
          'INSERT INTO sessions (hash, player, expires) VALUES (?, ?, ?)',
          hash(t),
          id,
          now + SESSION_MS,
        );
        // The session just opened outlasts any other that ends at the same moment.
        await endSessions(
          `hash IN (
             SELECT hash FROM (
               SELECT hash, row_number() OVER (
                 ORDER BY expires DESC, CASE WHEN hash = ? THEN 0 ELSE 1 END, hash DESC
               ) AS n
               FROM sessions WHERE player = ?
             ) AS ranked WHERE n > ?
           )`,
          hash(t),
          id,
          BUDGET.auth.sessionsPerPlayer,
        );
        if (guest && !guest.hidden && !(await row(id))!.hidden)
          for (const old of held) for (const hook of replacers) await hook(old.hash, hash(t), id);
        return { player: (await row(id))!, token: t, spent };
      });
      if (spent) await remove(spent.id, false, spent.quiet);
      return out;
    },
    async session(t: string | undefined): Promise<PlayerRow | undefined> {
      if (!isToken(t)) return undefined;
      const s = await liveSession(hash(t));
      const p = s && (await row(s.player));
      return p && !isSuspended(p) ? p : undefined;
    },
    /** The suspended account of this identity, if it has one. */
    async suspendedId(subject: string) {
      const id = await bySubject(subject);
      const p = id ? await row(id) : undefined;
      return p && isSuspended(p) ? p.id : null;
    },
    async signOut(t: string | undefined) {
      if (!isToken(t)) return;
      const id = hash(t);
      await db.tx(async () => {
        if (await endSessions('hash = ?', id)) for (const hook of enders) await hook(id);
      });
    },
    /** The player a live session with this id signs in, and when it ends. */
    async holder(id: string) {
      const s = await liveSession(id);
      const p = s && (await row(s.player));
      return p && !isSuspended(p) ? { player: p, expires: s.expires } : null;
    },
    sessions: {
      player: async (id) => (await liveSession(id))?.player ?? null,
      onEnd: (hook) => void enders.push(hook),
      onReplace: (hook) => void replacers.push(hook),
    } satisfies Omit<Sessions, 'of' | 'holder'>,

    async acceptTerms(id: string, version: unknown) {
      checkTerms(version);
      await db.tx(() =>
        change(
          id,
          'UPDATE players SET terms = ?, terms_at = ? WHERE terms != ? AND id = ?',
          TERMS_VERSION,
          Date.now(),
          TERMS_VERSION,
        ),
      );
    },

    async rename(id: string, raw: unknown): Promise<PlayerRow> {
      const name = checkName(raw);
      return claiming(async () => {
        if (await taken(name, id)) throw new HttpError(409, 'Someone already has that name');
        await change(
          id,
          'UPDATE players SET name = ?, name_key = ?, named = 1 WHERE id = ?',
          name,
          nameKey(name),
        );
        const p = await row(id);
        if (!p) throw new HttpError(401, 'Sign in first');
        return p;
      });
    },

    async makers(): Promise<Makers> {
      return {
        invites: await db.all<Invite>(
          'SELECT id, note, created, expires FROM invites WHERE expires > ? ORDER BY created DESC, id DESC',
          Date.now(),
        ),
        makers: (
          await db.all<PlayerRow>(
            'SELECT * FROM players WHERE maker = 1 ORDER BY name_key LIMIT 500',
          )
        ).map(toProfile),
      };
    },
    async createInvite(by: string, raw: unknown) {
      if (raw !== undefined && typeof raw !== 'string') throw new HttpError(400, 'Bad note');
      const note = (raw ?? '').trim().replace(/\s+/g, ' ');
      if (note.length > NOTE_MAX) throw new HttpError(400, `Use ${NOTE_MAX} characters or fewer`);
      return db.tx(async () => {
        await db.guard('auth:invites');
        const now = Date.now();
        await db.run('DELETE FROM invites WHERE expires <= ?', now);
        const open = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM invites'))!.n;
        if (open >= BUDGET.auth.openInvites)
          throw new HttpError(409, 'Too many open invites. Cancel some first.');
        const i: Invite = { id: token(9), note, created: now, expires: now + INVITE_MS };
        const t = token();
        await db.run(
          'INSERT INTO invites (id, hash, note, created_by, created, expires) VALUES (?, ?, ?, ?, ?, ?)',
          i.id,
          hash(t),
          note,
          by,
          i.created,
          i.expires,
        );
        return { invite: i, token: t };
      });
    },
    async cancelInvite(id: string) {
      await db.run('DELETE FROM invites WHERE id = ?', id);
    },
    checkInvite: async (t: unknown) => ({ expires: (await invite(t)).expires }),
    async acceptInvite(id: string, t: unknown): Promise<PlayerRow> {
      return db.tx(async () => {
        if (!(await db.run('DELETE FROM invites WHERE id = ?', (await invite(t)).id)).changes)
          throw gone();
        await change(id, 'UPDATE players SET maker = 1 WHERE id = ?');
        return (await row(id))!;
      });
    },
    async removeMaker(id: string) {
      await db.tx(async () => {
        if (!(await change(id, 'UPDATE players SET maker = 0 WHERE id = ?')).changes)
          throw new HttpError(404, 'That player no longer exists');
      });
    },
  };
}

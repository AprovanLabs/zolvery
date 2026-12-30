// A small record kept beside the database that a restore merges instead of replacing.
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { BUDGET } from './config';

/** The journal inside `DATA_DIR`. */
export const JOURNAL_FILE = 'deletions.jsonl';
/** The journal while it is being rewritten. */
export const JOURNAL_PART = `${JOURNAL_FILE}.part`;

interface Entry {
  at: number;
  kind: string;
  key: string;
  /** Null once the entry is settled. */
  value: string | null;
  /** Kept until settled. Other entries expire. */
  hold?: true;
}
type Entries = Map<string, Entry>;

const idOf = (e: Pick<Entry, 'kind' | 'key'>) => JSON.stringify([e.kind, e.key]);
const live = (e: Entry, now: number) => !!e.hold || e.at > now - BUDGET.journalKeepMs;

function merge(into: Entries, e: Entry) {
  const id = idOf(e);
  const had = into.get(id);
  if (!had || e.at > had.at || (e.at === had.at && e.value === null)) into.set(id, e);
}

function parse(line: string): Entry | null {
  try {
    const e = JSON.parse(line);
    if (
      Number.isFinite(e?.at) &&
      typeof e.kind === 'string' &&
      typeof e.key === 'string' &&
      (e.value === null || typeof e.value === 'string')
    )
      return e;
  } catch {}
  return null;
}

function read(dataDir: string, into: Entries = new Map()) {
  let text = '';
  try {
    text = readFileSync(join(dataDir, JOURNAL_FILE), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  let lines = 0;
  for (const line of text.split('\n')) {
    if (!line) continue;
    lines++;
    // A line cut short by a crash is skipped.
    const e = parse(line);
    if (e) merge(into, e);
  }
  return { entries: into, lines };
}

const line = (e: Entry) => `${JSON.stringify(e)}\n`;
const encode = (entries: Entries) => [...entries.values()].map(line).join('');

function prune(entries: Entries) {
  const now = Date.now();
  for (const [id, e] of entries) if (!live(e, now)) entries.delete(id);
}

function write(dataDir: string, entries: Entries) {
  const file = join(dataDir, JOURNAL_FILE);
  if (!entries.size) return rmSync(file, { force: true });
  mkdirSync(dataDir, { recursive: true });
  const part = join(dataDir, JOURNAL_PART);
  writeFileSync(part, encode(entries), { mode: 0o600, flush: true });
  renameSync(part, file);
}

/** The journal's contents for a backup, or null when empty. */
export function journalCopy(dataDir: string): Buffer | null {
  const { entries } = read(dataDir);
  prune(entries);
  return entries.size ? Buffer.from(encode(entries)) : null;
}

/** Adds the entries of the journals in `from` to the one in `into`. */
export function carryJournal(into: string, from: string[]) {
  const { entries } = read(into);
  for (const dir of from) read(dir, entries);
  prune(entries);
  write(into, entries);
}

/**
 * The latest value per kind and key. Entries last `BUDGET.journalKeepMs`, longer
 * than any backup, unless held. Restoring a backup keeps the entries made since.
 */
export function openJournal(dataDir: string) {
  const { entries, lines } = read(dataDir);
  let torn = false;
  const compact = () => {
    prune(entries);
    write(dataDir, entries);
    torn = false;
  };
  const before = entries.size;
  prune(entries);
  if (lines > entries.size || before > entries.size) compact();

  const find = (kind: string, key: string) => {
    const e = entries.get(idOf({ kind, key }));
    return e && live(e, Date.now()) ? e : undefined;
  };
  return {
    compact,
    get: (kind: string, key: string) => find(kind, key)?.value ?? null,
    keys: (kind: string) =>
      [...entries.values()]
        .filter((e) => e.kind === kind && find(kind, e.key)?.value != null)
        .map((e) => e.key),
    /** Records values durably. A null value settles the entry. */
    set(...changes: { kind: string; key: string; value: string | null; hold?: true }[]) {
      const now = Date.now();
      const next = changes.map((c): Entry => {
        const had = entries.get(idOf(c));
        return { at: Math.max(now, (had?.at ?? 0) + 1), ...c };
      });
      if (torn) compact();
      try {
        mkdirSync(dataDir, { recursive: true });
        appendFileSync(join(dataDir, JOURNAL_FILE), next.map(line).join(''), {
          mode: 0o600,
          flush: true,
        });
      } catch (e) {
        torn = true;
        throw e;
      }
      for (const e of next) merge(entries, e);
      // Settled values leave the disk at once.
      if (next.some((e) => e.value === null)) {
        try {
          compact();
        } catch (e) {
          console.error(e);
        }
      }
    },
  };
}
export type Journal = ReturnType<typeof openJournal>;

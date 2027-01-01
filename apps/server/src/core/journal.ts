// A small record kept beside the database that a restore merges instead of replacing.
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { BUDGET } from './config';
import { serial } from './limit';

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

/** One change to record. A null value settles the entry. */
export type Change = { kind: string; key: string; value: string | null; hold?: true };

/** A copy of the journal kept away from `DATA_DIR`, such as in S3. */
export interface Mirror {
  /** Null when there is no copy. */
  read(): Promise<Buffer | null>;
  /** Null removes the copy. */
  write(data: Buffer | null): Promise<void>;
}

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

function parseAll(text: string, into: Entries) {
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

function read(dataDir: string, into: Entries = new Map()) {
  let text = '';
  try {
    text = readFileSync(join(dataDir, JOURNAL_FILE), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  return parseAll(text, into);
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

const contents = (entries: Entries) => {
  prune(entries);
  return entries.size ? Buffer.from(encode(entries)) : null;
};

/** The journal's contents for a backup, with those of `mirror`, or null when empty. */
export function journalCopy(dataDir: string, mirror?: Buffer | null): Buffer | null {
  const { entries } = read(dataDir);
  if (mirror) parseAll(mirror.toString(), entries);
  return contents(entries);
}

/** Adds the entries of the journals in `from` to the one in `into`. */
export function carryJournal(into: string, from: string[]) {
  const { entries } = read(into);
  for (const dir of from) read(dir, entries);
  prune(entries);
  write(into, entries);
}

async function push(mirror: Mirror, entries: Entries) {
  const data = contents(entries);
  if (data && data.length > BUDGET.journalBytes)
    throw new Error(`The journal is over ${BUDGET.journalBytes} bytes`);
  await mirror.write(data);
}

/** Merges the journal in `dataDir` with its mirror, so that both hold every entry. */
export async function syncJournal(dataDir: string, mirror: Mirror) {
  const there = await mirror.read();
  const { entries } = read(dataDir);
  if (there) parseAll(there.toString(), entries);
  const data = contents(entries);
  write(dataDir, entries);
  if (data ? !there?.equals(data) : there) await push(mirror, entries);
}

const mirrors = new Map<string, Mirror>();

/**
 * Merges the journal in `dataDir` with `mirror` and attaches the mirror to every
 * journal opened there until the returned function is called.
 */
export async function mirrorJournal(dataDir: string, mirror: Mirror): Promise<() => void> {
  await syncJournal(dataDir, mirror);
  const key = resolve(dataDir);
  mirrors.set(key, mirror);
  return () => {
    if (mirrors.get(key) === mirror) mirrors.delete(key);
  };
}

/**
 * The latest value per kind and key. Entries last `BUDGET.journalKeepMs`, longer
 * than any backup, unless held. Restoring a backup keeps the entries made since.
 * With a `mirror`, record changes through `record()`.
 */
export function openJournal(dataDir: string, mirror = mirrors.get(resolve(dataDir))) {
  const { entries, lines } = read(dataDir);
  let torn = false;
  const turn = serial();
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
  const stamp = (changes: Change[]) => {
    const now = Date.now();
    return changes.map((c): Entry => {
      const had = entries.get(idOf(c));
      return { at: Math.max(now, (had?.at ?? 0) + 1), ...c };
    });
  };
  const append = (next: Entry[]) => {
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
  };
  return {
    compact() {
      compact();
      // Expired and settled entries leave the mirror too. The next write tries again.
      if (mirror) turn(() => push(mirror, entries)).catch((e) => console.error(e));
    },
    get: (kind: string, key: string) => find(kind, key)?.value ?? null,
    keys: (kind: string) =>
      [...entries.values()]
        .filter((e) => e.kind === kind && find(kind, e.key)?.value != null)
        .map((e) => e.key),
    /** Records values durably. A null value settles the entry. */
    set(...changes: Change[]) {
      if (mirror) throw new Error('A mirrored journal takes changes through record()');
      append(stamp(changes));
    },
    /**
     * Records values durably, in the mirror first and then here, before resolving.
     * When it rejects, nothing changed here.
     */
    async record(...changes: Change[]) {
      if (!mirror) return append(stamp(changes));
      await turn(async () => {
        const next = stamp(changes);
        const all: Entries = new Map(entries);
        for (const e of next) merge(all, e);
        await push(mirror, all);
        if (next.length) append(next);
      });
    },
  };
}
export type Journal = ReturnType<typeof openJournal>;

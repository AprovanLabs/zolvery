// Holds the rules in force in memory and keeps a copy in the database.
import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  type FlagClient,
  type FlagId,
  type FlagReach,
  type FlagStatus,
  type FlagsStatus,
  hasAccount,
  isAppPlatform,
  reachCovers,
  readReach,
  UNKNOWN_CLIENT,
} from 'zolvery/platform';
import type { Players } from '../core/app';
import { clientOf } from '../core/http';
import * as sequential from '../core/seq';
import { serializer } from '../core/shared';
import type { Store } from '../core/store';
import {
  ALL,
  CONFIGS,
  type ConfigInfo,
  type FlagInfo,
  type FlagName,
  type Flags,
  GROUPS,
  isGroup,
  OFF,
  places,
  type Rule,
  type Subject,
  some,
  within,
} from './contract';
import { createSettings } from './settings';
import type { FlagSource, Reading } from './source';

export const FLAGS_SQL = `
CREATE TABLE flag_rules (
  name TEXT PRIMARY KEY,
  rule TEXT NOT NULL
);
CREATE TABLE flag_ids (
  player TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE
);
`;

const NOBODY: Subject = { account: null, groups: [] };
const DAY = 86_400_000;

/** A rule in words, naming no account. */
const describe = (r: Rule) =>
  r.mode !== 'off' && r.platforms ? `${whom(r)} on ${r.platforms.join(',')}` : whom(r);
const whom = (r: Rule) =>
  r.mode === 'some'
    ? ['some', ...r.groups, ...(r.accounts.length ? [`accounts=${r.accounts.length}`] : [])].join(
        ' ',
      )
    : r.mode;
const same = (a: Rule, b: Rule) => JSON.stringify(a) === JSON.stringify(b);

function parse(raw: string): Rule {
  const r = JSON.parse(raw);
  if (r?.mode === 'off') return OFF;
  const where =
    r?.platforms === undefined ? undefined : Array.isArray(r.platforms) && places(r.platforms);
  if (where === null || where === false) throw new Error('Unreadable rule');
  return within(parseWhom(r), where);
}

function parseWhom(r: any): Rule {
  if (r?.mode === 'all') return ALL;
  if (
    r?.mode === 'some' &&
    Array.isArray(r.accounts) &&
    r.accounts.every((a: unknown) => typeof a === 'string') &&
    Array.isArray(r.groups) &&
    r.groups.every(isGroup)
  )
    return r;
  throw new Error('Unreadable rule');
}

/** The random id of an account where flags are managed, made on first use. */
export async function flagId(store: Store, player: string): Promise<string> {
  const find = async () =>
    (await store.get<{ id: string }>('SELECT id FROM flag_ids WHERE player = ?', player))?.id;
  const had = await find();
  if (had) return had;
  const id = `zolvery-${randomBytes(12).toString('hex')}`;
  const made = await store.run(
    'INSERT INTO flag_ids (player, id) VALUES (?, ?) ON CONFLICT (player) DO NOTHING',
    player,
    id,
  );
  return made.changes ? id : (await find())!;
}

export async function createFlags({
  store,
  players,
  list,
  source,
  local,
  configs = CONFIGS,
  preset,
  now = () => Date.now(),
}: {
  store: Store;
  players: Players;
  list: Record<string, FlagInfo>;
  source: FlagSource | null;
  /** Rules set for development and tests, naming accounts by their own id. */
  local?: Map<string, Rule>;
  configs?: Record<string, ConfigInfo>;
  /** Settings for development and tests. */
  preset?: Map<string, unknown>;
  now?: () => number;
}) {
  const names = Object.keys(list);
  /** Rules in force, naming accounts by their own id. */
  const held = new Map<string, Rule>();
  const refused = new Map<string, string>();
  /** What was last asked for, while it stays refused. */
  const waiting = new Map<string, Reading>();
  const guards = new Map<string, (rule: Rule) => string | null>();
  const watchers = new Set<(name: FlagName) => void>();
  let tag: string | null = null;
  let checked: number | null = null;
  let failure: string | null = null;
  let closed = false;

  const rule = (name: string) => held.get(name) ?? OFF;

  /** The rule with each account's `from` turned into its `to`. Unknown ones are dropped. */
  const turn = async (r: Rule, from: 'id' | 'player', to: 'id' | 'player'): Promise<Rule> => {
    if (r.mode !== 'some') return r;
    const rows = r.accounts.length
      ? await store.all<{ v: string }>(
          `SELECT ${to} AS v FROM flag_ids WHERE ${from} IN (?)`,
          r.accounts,
        )
      : [];
    return within(
      some(
        rows.map((x) => x.v),
        r.groups,
      ),
      r.platforms,
    );
  };
  /** The rule with flag ids turned into account ids. */
  const inward = (r: Rule) => turn(r, 'id', 'player');
  const outward = (r: Rule) => turn(r, 'player', 'id');
  const save = async (name: string, r: Rule) => {
    if (source)
      await store.run(
        `INSERT INTO flag_rules (name, rule) VALUES (?, ?)
         ON CONFLICT (name) DO UPDATE SET rule = excluded.rule`,
        name,
        JSON.stringify(await outward(r)),
      );
  };

  // Saves run one at a time, after the rule in memory has changed.
  const queue = serializer();
  let saving: Promise<void> = Promise.resolve();
  const persist = (name: string, r: Rule) => {
    if (!source) return;
    saving = queue('rules', async () => save(name, r)).catch((e) => console.error(e));
  };

  const settings = createSettings({
    store,
    list: configs,
    kept: !!source,
    later(work) {
      saving = queue('rules', async () => void (await work())).catch((e) => console.error(e));
    },
  });

  for (const row of await store.all<{ name: string; rule: string }>('SELECT * FROM flag_rules')) {
    if (source && settings.knows(row.name)) {
      try {
        settings.restore(row.name, JSON.parse(row.rule).setting);
      } catch {
        console.error(`Flags: the saved setting for ${row.name} can't be read`);
        await store.run('DELETE FROM flag_rules WHERE name = ?', row.name);
      }
      continue;
    }
    if (!source || !names.includes(row.name)) {
      await store.run('DELETE FROM flag_rules WHERE name = ?', row.name);
      continue;
    }
    let saved: Rule;
    try {
      saved = parse(row.rule);
    } catch {
      console.error(`Flags: the saved rule for ${row.name} can't be read`);
      refused.set(row.name, "The saved setting couldn't be read.");
      await store.run('DELETE FROM flag_rules WHERE name = ?', row.name);
      continue;
    }
    held.set(row.name, await inward(saved));
  }
  for (const [name, r] of local ?? []) if (names.includes(name)) held.set(name, r);
  for (const [name, v] of preset ?? []) settings.restore(name, v);

  function put(name: string, next: Rule) {
    if (same(rule(name), next)) return;
    persist(name, next);
    held.set(name, next);
    console.log(`Flags: ${name} is now ${describe(next)}`);
    for (const fn of watchers)
      try {
        fn(name as FlagName);
      } catch (e) {
        console.error(e);
      }
  }

  const objection = (name: string, r: Rule) => {
    if (r.mode !== 'off' && r.platforms && !list[name]?.platforms)
      return "This flag can't be limited to some platforms.";
    try {
      return guards.get(name)?.(r) ?? null;
    } catch (e) {
      console.error(e);
      return "This rule couldn't be checked.";
    }
  };

  function report(name: string, why: string) {
    if (refused.get(name) !== why) console.warn(`Flags: ${name} keeps its rule. ${why}`);
    refused.set(name, why);
  }

  async function consider(name: string, asked: Reading) {
    const next = 'rule' in asked ? await inward(asked.rule) : OFF;
    const why = 'refused' in asked ? asked.refused : objection(name, next);
    if (why) {
      waiting.set(name, asked);
      report(name, why);
      return;
    }
    put(name, next);
    waiting.delete(name);
    refused.delete(name);
  }

  async function fetchRules() {
    if (!source || closed) return;
    try {
      const got = await source.read(names, tag, settings.names);
      if (closed) return;
      if (got) {
        tag = null;
        // Settings first, so a flag turned on with them starts with them.
        for (const name of settings.names) settings.consider(name, got.settings?.get(name));
        for (const name of names) await consider(name, got.rules.get(name) ?? { rule: OFF });
        tag = got.tag;
      } else for (const [name, asked] of [...waiting]) await consider(name, asked);
      await saving;
      checked = now();
      if (failure) console.log(`Flags: ${source.name} answers again`);
      failure = null;
    } catch (e) {
      if (closed) return;
      // The rules in force stay until the source answers again.
      const why = e instanceof Error ? e.message : 'Unknown error';
      if (why !== failure) console.error(`Flags: couldn't read ${source.name}: ${why}`);
      failure = why;
    }
  }
  let reading: Promise<void> | null = null;
  const refresh = () =>
    (reading ??= fetchRules().finally(() => {
      reading = null;
    }));

  /** The rules that name this account, without it. */
  const without = (id: string) =>
    [...held].flatMap(([name, r]) =>
      r.mode === 'some' && r.accounts.includes(id)
        ? [
            [
              name,
              within(
                some(
                  r.accounts.filter((a) => a !== id),
                  r.groups,
                ),
                r.platforms,
              ),
            ] as const,
          ]
        : [],
    );
  players.onDelete(async (id) => {
    await store.run('DELETE FROM flag_ids WHERE player = ?', id);
    for (const [name, r] of without(id)) await save(name, r);
    // A rule may have changed since, so this reads the ones in force now.
    return async () => {
      for (const [name, r] of without(id)) put(name, r);
    };
  });

  function subject(a: Actor): Subject {
    if (!hasAccount(a)) return NOBODY;
    return {
      account: a.id,
      groups: Object.entries(GROUPS).flatMap(([g, member]) => (member(a) ? [g] : [])),
    };
  }

  /** The places a flag reaches, or null for all of them. */
  const where = (name: string): readonly string[] | null => {
    const r = rule(name);
    return (r.mode !== 'off' && r.platforms) || list[name]?.platforms || null;
  };
  const reach = (name: string): FlagReach[] | null =>
    where(name)?.flatMap((p) => readReach(p) ?? []) ?? null;

  function on(name: string, s: Subject): boolean {
    if (!granted(name, s)) return false;
    const only = reach(name);
    return !only || reachCovers(only, s.client ?? UNKNOWN_CLIENT);
  }

  function granted(name: string, s: Subject): boolean {
    const r = rule(name);
    if (r.mode !== 'some') return r.mode === 'all';
    if (s.account === null) return false;
    return r.accounts.includes(s.account) || r.groups.some((g) => s.groups.includes(g));
  }

  const safely = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch (e) {
      console.error(e);
      return fallback;
    }
  };

  const service: Flags = {
    subject: (a, from) =>
      safely(() => {
        const s = subject(a);
        if (!from) return s;
        return { ...s, client: 'platform' in from ? from : clientOf(from) };
      }, NOBODY),
    on: (name, s) => safely(() => on(name, s), false),
    granted: (name, s) => safely(() => granted(name, s), false),
    webOnly: (name, reader) =>
      safely(() => {
        const only = reach(name);
        if (!only?.every((r) => r.platform === 'web' || r.channel)) return false;
        return !(reader && isAppPlatform(reader.platform) && reachCovers(only, reader));
      }, false),
    everyone: (name) => rule(name).mode === 'all',
    anyone: (name) => rule(name).mode !== 'off',
    onChange(fn) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    configure: settings.configure,
    guard(name, refuse) {
      if (!names.includes(name)) throw new Error(`No flag ${name}`);
      if (guards.has(name)) throw new Error(`Flag ${name} already has a guard`);
      guards.set(name, refuse);
      const why = objection(name, rule(name));
      if (why) {
        put(name, OFF);
        report(name, why);
      }
    },
  };

  const person = async (id: string) => ({
    id,
    name: (await players.get(id))?.name ?? 'Former player',
  });
  const status = async (name: string): Promise<FlagStatus> => {
    const r = rule(name);
    const { title, about, owner, review } = list[name];
    const why = refused.get(name);
    const only = where(name);
    return {
      name,
      title,
      about,
      owner,
      review,
      overdue: now() >= Date.parse(review) + DAY,
      mode: r.mode,
      groups: r.mode === 'some' ? r.groups : [],
      accounts: r.mode === 'some' ? await sequential.map(r.accounts, person) : [],
      ...(only ? { platforms: [...only] } : {}),
      ...(why ? { refused: why } : {}),
    };
  };

  return {
    service,
    refresh,
    /** Sets a rule directly, for tests. */
    set(name: string, next: Rule) {
      const why = objection(name, next);
      if (why) report(name, why);
      else {
        refused.delete(name);
        put(name, next);
      }
    },
    /** Sets a setting directly, for tests. Undefined unsets it. */
    configure(name: string, value: unknown) {
      settings.consider(name, value === undefined ? undefined : { value });
    },
    visible: (a: Actor, req: IncomingMessage) =>
      safely(() => {
        const shown = names.filter((n) => list[n].client);
        if (!shown.length) return [];
        const client: FlagClient = clientOf(req);
        const s = { ...subject(a), client };
        return shown.filter((n) => on(n, s));
      }, []),
    async close() {
      closed = true;
      await reading;
      await saving;
    },
    status: async (): Promise<FlagsStatus> => ({
      source: source
        ? { name: source.name, url: source.url }
        : local
          ? { name: 'Development settings', url: null }
          : null,
      checked,
      failure,
      groups: Object.keys(GROUPS),
      flags: await sequential.map(names, status),
      ...(settings.status().length ? { configs: settings.status() } : {}),
    }),
    idOf: async (who: Actor): Promise<FlagId> => {
      const s = subject(who);
      return {
        id: await flagId(store, who.id!),
        player: await person(who.id!),
        on: names.filter((n) => granted(n, s)),
      };
    },
  };
}

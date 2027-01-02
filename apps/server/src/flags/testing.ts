// Switches flags while a test server runs.
import flags, { flagsFeature } from '.';
import {
  ALL,
  type ConfigName,
  type FlagName,
  type Group,
  OFF,
  places,
  type Rule,
  some,
  within,
} from './contract';
import type { createFlags } from './rules';

export { flags };

/** A flags feature whose rules a test sets. */
export function switchable(
  start: Partial<Record<FlagName, Rule>> = {},
  given: Partial<Record<ConfigName, unknown>> = {},
) {
  const local = new Map<string, Rule>(Object.entries(start));
  const settings = new Map<string, unknown>(Object.entries(given));
  let live: Awaited<ReturnType<typeof createFlags>> | undefined;
  const feature = flagsFeature({
    local,
    settings,
    onReady: (f) => {
      live = f;
    },
  });
  const set = (name: FlagName, rule: Rule) => {
    local.set(name, rule);
    live?.set(name, rule);
  };
  return {
    feature,
    /** Sets a remote setting. Undefined goes back to the defaults. */
    configure(name: ConfigName, value: unknown) {
      if (value === undefined) settings.delete(name);
      else settings.set(name, value);
      live?.configure(name, value);
    },
    on: (name: FlagName) => set(name, ALL),
    /** Turns a flag on for everyone in these places. */
    onAt: (name: FlagName, ...platforms: string[]) => set(name, within(ALL, places(platforms)!)),
    off: (name: FlagName) => set(name, OFF),
    some: (name: FlagName, accounts: string[], groups: Group[] = []) =>
      set(name, some(accounts, groups)),
  };
}

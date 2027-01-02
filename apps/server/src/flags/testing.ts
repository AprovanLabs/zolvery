// Switches flags while a test server runs.
import flags, { flagsFeature } from '.';
import { ALL, type FlagName, type Group, OFF, places, type Rule, some, within } from './contract';
import type { createFlags } from './rules';

export { flags };

/** A flags feature whose rules a test sets. */
export function switchable(start: Partial<Record<FlagName, Rule>> = {}) {
  const local = new Map<string, Rule>(Object.entries(start));
  let live: Awaited<ReturnType<typeof createFlags>> | undefined;
  const feature = flagsFeature({
    local,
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
    on: (name: FlagName) => set(name, ALL),
    /** Turns a flag on for everyone in these places. */
    onAt: (name: FlagName, ...platforms: string[]) => set(name, within(ALL, places(platforms)!)),
    off: (name: FlagName) => set(name, OFF),
    some: (name: FlagName, accounts: string[], groups: Group[] = []) =>
      set(name, some(accounts, groups)),
  };
}

// What flags need from wherever people manage them.
import type { Rule } from './contract';

/** A rule as read, naming accounts by flag id, or why it was refused. */
export type Reading = { rule: Rule } | { refused: string };

export interface FlagSource {
  /** Shown to moderators. */
  readonly name: string;
  /** Where people change flags. */
  readonly url: string | null;
  /**
   * Reads the rules of these flags. A flag left out is off. Returns null when
   * nothing changed since `since`, the `tag` of the answer in use. Throws when
   * it can't tell.
   */
  read(
    names: readonly string[],
    since: string | null,
  ): Promise<{ rules: Map<string, Reading>; tag: string | null } | null>;
}

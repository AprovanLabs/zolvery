// Pure decisions behind trying games out and reviewing them.
import {
  type CheckResult,
  type DailyContent,
  LAYOUT_CHECKS,
  type LayoutCheck,
  type ReviewStatus,
  type Submission,
} from 'zolvery/platform';
import type { Manifest, MatchConfig, Seed } from 'zolvery/runtime';
import { type Choices, choicesFor, setupFor } from '../play/model';

export const STATUS: Record<ReviewStatus, string> = {
  open: 'In review',
  approved: 'Approved',
  changes: 'Changes requested',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  delisted: 'Removed from catalog',
};

/** What a submission asks for. */
export const subject = (s: Submission) =>
  s.kind === 'content' ? 'Daily content' : `Version ${s.number}`;

/** Whether a match of this game can't start without uploaded content. */
export const needsContent = (m: Manifest) => !!m.daily && !m.daily.generated && !m.daily.optional;

/** The game as one person trying every seat sees it. */
export const openTable = (m: Manifest): Manifest => ({ ...m, shared: true });

/** A match one person can play, taking every seat when there is no bot. */
export function trial(
  m: Manifest,
  seed: Seed,
  day: string,
  content: DailyContent | null,
  choices: Choices = choicesFor(openTable(m)),
): MatchConfig {
  const use = m.daily ? content : null;
  const daily = !!m.daily && (!m.daily.optional || !!use);
  const count = daily && m.daily?.optional ? 1 : choices.count;
  return {
    seed,
    day: use ? use.day : day,
    ...setupFor({ ...choices, count }),
    daily,
    ...(use ? { content: use.content } : {}),
  };
}

export type Found = [LayoutCheck, string][];
const IDS = Object.keys(LAYOUT_CHECKS) as LayoutCheck[];

/** Findings from a frame, which the game itself could have written. */
export function readFound(v: unknown): Found {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 20)
    .filter((f) => Array.isArray(f) && IDS.includes(f[0]) && typeof f[1] === 'string')
    .map(([id, detail]) => [id, detail.slice(0, 200)]);
}

/** One result for each check, naming where each problem showed. */
export function summarize(seen: { where: string; found: Found }[]): CheckResult[] {
  return IDS.map((id): CheckResult => {
    const title = LAYOUT_CHECKS[id];
    const hits = seen.flatMap((s) =>
      s.found.filter((f) => f[0] === id).map((f) => ({ where: s.where, detail: f[1] })),
    );
    if (!hits.length) return { id, title, status: 'pass' };
    const everywhere = hits.length === seen.length && seen.length > 1;
    const { where, detail } = hits[0];
    return { id, title, status: 'warn', detail: everywhere ? detail : `${where}: ${detail}` };
  });
}

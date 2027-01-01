// A ballot for trying a judged board in the editor. Nothing leaves the page.
import {
  batchOf,
  previewOf,
  type Round,
  type RoundInfo,
  roundBefore,
  roundNow,
  sealed,
  type VoteEntry,
  type VoteSheet,
} from 'zolvery/platform';
import type { BoardEntry, Json, VoteManifest } from 'zolvery/runtime';

export type Made = Extract<BoardEntry, { kind: 'votes' }>;

const info = (r: Round, prompt?: Json): RoundInfo => ({
  ...r,
  sealed: true,
  ...(prompt == null ? {} : { prompt }),
});

/**
 * Deals `made`'s examples as the server would deal entries. `dealt` holds the
 * entries a `play` match was given ahead of its examples.
 */
export function rehearsal(b: VoteManifest, made: Made, dealt: Json[] = [], now = Date.now()) {
  // Timed as if the match had just ended, whatever day the preview plays.
  const taking = roundNow(b, now);
  if (!taking) return null;
  // Where judging waits for entries to close, players judge the round before.
  const before = b.votes.judging?.after ? roundBefore(b, taking) : null;
  const { style, perPlayer } = b.votes;
  const { size, least } = batchOf(b.votes);
  const own = { own: made.entry, ownVotes: 0 };
  const about = {
    board: b,
    endsAt: (before ?? taking).closes,
    open: true,
    ...own,
    round: info(before ?? taking, made.prompt),
    ...(before ? { ownRound: info(taking) } : {}),
  };

  if (style === 'play') {
    const entries: VoteEntry[] = dealt.flatMap((entry, i) => {
      const mine = made.judged?.[i];
      return mine == null ? [] : [{ id: `${i}`, entry: sealed(entry), mine }];
    });
    const sheet: VoteSheet = { ...about, left: 0, entries };
    return { sheet, cast: () => sheet };
  }

  const pool = (made.examples ?? []).map((entry, i) => ({ id: `${i}`, entry }));
  let used = 0;
  let at = 0;
  const batch = () => {
    const next = pool.slice(at, at + size);
    return used < perPlayer && next.length >= least ? next : [];
  };
  const sheet = (): VoteSheet => ({
    ...about,
    left: perPlayer - used,
    entries: batch().map(({ id, entry }) => ({ id, entry: previewOf(entry), mine: null })),
  });
  const cast = (id: string, value: number): VoteSheet => {
    const shown = batch();
    const hit = shown.find((e) => e.id === id);
    if (!hit) return sheet();
    at += shown.length;
    used++;
    if (style !== 'split') return sheet();
    const answered = { id, entry: sealed(hit.entry), mine: value, votes: 1, sum: value };
    return { ...sheet(), answered };
  };
  return { sheet: sheet(), cast };
}

// What screening decided about entries that others may not see yet. Allowed
// entries leave no row.
import { type HoldReason, type OwnScreening, RULES_BROKEN } from 'zolvery/platform';
import type { Json } from 'zolvery/runtime';
import type { Ballot, Screened } from '../core/ranking';
import type { Store, Value } from '../core/store';

/**
 * `state` is `pending` until a verdict comes, `held` while a moderator should
 * decide, then `allowed` or `removed`. `closes` is when judging ends, or 0.
 */
export const SCREENED_SQL = `
CREATE TABLE board_screening (
  entry TEXT PRIMARY KEY REFERENCES board_entries (id) ON DELETE CASCADE,
  player TEXT NOT NULL, state TEXT NOT NULL, reasons TEXT NOT NULL,
  urgent INTEGER NOT NULL, scores TEXT NOT NULL, model TEXT NOT NULL, prompt TEXT,
  at INTEGER NOT NULL, closes INTEGER NOT NULL, decided INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX board_screening_state ON board_screening (state, at);
CREATE INDEX board_screening_player ON board_screening (player, state);
`;

/** Values of `hidden` beside 1, which a moderator sets. Every query for shown entries skips them. */
export const HELD = 2;
export const WITHDRAWN = 3;
/** Waits for screening. */
export const PENDING = 4;

/** A verdict as stored. What can no longer be refused is held. */
export function settled(v: Screened) {
  if (v.kind === 'allow') return { hidden: 0, state: 'allowed', reasons: '[]', urgent: 0 };
  if (v.kind === 'pending') return { hidden: PENDING, state: 'pending', reasons: '[]', urgent: 0 };
  return {
    hidden: HELD,
    state: 'held',
    reasons: JSON.stringify(v.reasons),
    urgent: v.kind === 'flag' && v.urgent ? 1 : 0,
  };
}

export const scoresOf = (v: Screened) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(v.scores ?? {}).map(([k, n]) => [k, Math.round(n * 1000) / 1000]),
    ),
  );

/** Collects the verdicts of rows about to be inserted into `board_entries`. */
export function verdicts(closes: number | null) {
  const kept: { id: string; v: Screened; prompt?: Json; at: number }[] = [];
  return {
    note(row: Record<string, Value>, e: { screened?: Screened; prompt?: Json }) {
      if (!e.screened || e.screened.kind === 'allow') return;
      row.hidden = settled(e.screened).hidden;
      kept.push({ id: row.id as string, v: e.screened, prompt: e.prompt, at: row.at as number });
    },
    /** Gives every row the same columns before they are inserted. */
    fill(rows: Record<string, Value>[]) {
      if (kept.length) for (const r of rows) r.hidden ??= 0;
    },
    /** Stores them for the rows that were inserted. */
    async store(store: Store) {
      for (const { id, v, prompt, at } of kept) {
        const s = settled(v);
        await store.run(
          `INSERT INTO board_screening (entry, player, state, reasons, urgent, scores, model, prompt, at, closes)
           SELECT id, player, CAST(? AS TEXT), CAST(? AS TEXT), ${s.urgent}, CAST(? AS TEXT),
             CAST(? AS TEXT), CAST(? AS TEXT), ${Math.trunc(at)}, ${Math.trunc(closes ?? 0)}
           FROM board_entries WHERE id = ?`,
          s.state,
          s.reasons,
          scoresOf(v),
          v.model ?? '',
          prompt == null ? null : JSON.stringify(prompt),
          id,
        );
      }
    },
  };
}

/** Why an author's own entry is out of sight, when screening or reports put it there. */
export async function goneOwn(
  store: Store,
  row: { id: string; hidden: number },
): Promise<Pick<Ballot, 'ownGone' | 'ownScreening'>> {
  if (row.hidden === PENDING) return { ownGone: 'pending' };
  if (row.hidden === WITHDRAWN) return { ownGone: 'withdrawn' };
  const gone = row.hidden === HELD ? { ownGone: 'held' as const } : {};
  const found = await store.get<{ reasons: string }>(
    'SELECT reasons FROM board_screening WHERE entry = ?',
    row.id,
  );
  if (!found) return gone;
  const reasons: HoldReason[] = JSON.parse(found.reasons);
  const rule = row.hidden === 1 ? reasons.map((r) => RULES_BROKEN[r]).find(Boolean) : undefined;
  const own: OwnScreening = {
    ...(reasons.includes('selfharm') ? { support: true as const } : {}),
    ...(rule ? { rule } : {}),
  };
  return { ...gone, ...(own.support || own.rule ? { ownScreening: own } : {}) };
}

// Mini mode for a device that holds only what its player sees of a match.
import type { Json, Move, Observation, Outcome } from '../../api';
import type { SharedDrafts } from '../drafts';
import type { MatchHost } from '../host';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import type { MiniAnswering } from './answer';
import { isDrafting } from './check';
import { type MiniAction, nameSeats } from './describe';
import type { MiniFrame } from './layout';
import { type MiniSeatLook, type SeatMini, seatMini } from './play';
import { type MiniHeld, moved } from './select';

/**
 * `seatMini()` for the seat an observation belongs to, wherever the match runs.
 * The caller plays any move through its `MatchHost`.
 */
export async function observedMini(
  rules: Rules,
  m: Manifest,
  seen: Observation,
  look: Partial<Omit<MiniSeatLook, 'view' | 'watching'>> = {},
): Promise<SeatMini> {
  if (seen.me === null) throw new RulesError('Spectators have no seat in this match');
  // Mini views read only these public fields. The rest stays empty.
  const match: Match = {
    seed: '',
    cursor: 0,
    day: seen.day,
    seats: seen.seats.map((s) => ({ name: s.name, bot: s.bot ? 'medium' : null })),
    settings: seen.settings,
    daily: seen.daily,
    content: null,
    state: null,
    turn: seen.turn,
    result: seen.result,
    seq: seen.seq,
    step: 0,
  };
  return seatMini(rules, m, match, seen.me, { cell: null, ...look, view: seen.state ?? null });
}

/**
 * Mini mode for something that plays beside a match's frame, such as voice
 * control. It remembers what was filled for Undo and shares drafts with the frame.
 */
export function miniSession(host: MatchHost, drafts?: SharedDrafts | null) {
  let held: MiniHeld = {};
  let last: MiniFrame | null = null;
  let edits = 0;
  let news = false;
  let told: string | undefined;
  let using: [Rules, Manifest] | null = null;
  const named = (said: string) => {
    const seen = host.get();
    return nameSeats(
      said,
      seen.me ?? 0,
      seen.seats.map((s) => s.name),
    );
  };
  const watchers = new Set<() => void>();
  const changed = () => {
    edits++;
    for (const w of [...watchers]) w();
  };
  const off = drafts?.watch(() => {
    if (last?.shown.draft) changed();
  });

  async function look(
    rules: Rules,
    m: Manifest,
    seen: Observation,
    o: { setup?: boolean } = {},
  ): Promise<SeatMini> {
    let got = await observedMini(rules, m, seen, { ...o, held });
    const d = got.frame.shown.draft;
    if (d && drafts) {
      const kept = drafts.all().find((x) => x.name === d.name && x.key === d.key);
      if (JSON.stringify(kept) !== JSON.stringify(held.draft)) {
        const { draft: _, ...rest } = held;
        held = kept ? { ...rest, draft: kept } : rest;
        const again = await observedMini(rules, m, seen, { held });
        got = got.setup ? { ...again, setup: got.setup } : again;
      }
    }
    if (seen.seq === host.get().seq) {
      held = got.held;
      last = got.frame;
      using = [rules, m];
    }
    return got;
  }

  return {
    look,
    /** Changes whenever the draft does. */
    edits: () => edits,
    watch(fn: () => void) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    async move(move: Move): Promise<Outcome> {
      news = false;
      told = undefined;
      if (!last)
        return isDrafting(move) ? { ok: false, reason: 'Make this move by hand' } : host.move(move);
      const was = held;
      const next = moved(last.shown, held, move);
      if (isDrafting(move)) {
        if (!next.draft) return { ok: false, reason: "That move isn't available" };
        held = next;
        const same = JSON.stringify(move);
        const said = last.shown.taps.find((t) => t.news && JSON.stringify(t.move) === same)?.news;
        if (said) told = named(said);
        drafts?.put(next.draft);
        changed();
        return { ok: true };
      }
      const tells = last.shown.news && using;
      held = next;
      news = next.past?.did === 'check';
      let out: Outcome;
      try {
        out = await host.move(move);
      } catch (e) {
        held = was;
        news = false;
        throw e;
      }
      if (!out.ok) {
        held = was;
        news = false;
      } else if (tells) {
        // What the move did is known only from the view after it.
        const after = await look(tells[0], tells[1], host.get()).catch(() => null);
        const same = JSON.stringify(move);
        const said = after?.frame.shown.news?.find((n) => JSON.stringify(n.move) === same)?.says;
        if (said) told = named(said);
      }
      return out;
    },
    /** What `value` becomes as the answer to action `a` of the latest look. Plays nothing. */
    async answer(_a: MiniAction, _value: Json): Promise<MiniAnswering> {
      return { ok: false, reason: 'Make this move by hand' };
    },
    /**
     * What the latest move found out, such as the result of a check, a hint, or
     * a word found. A check's result is known once `look` has run since.
     */
    news: () => told ?? (news && held.past?.news ? last?.shown.puzzle?.news : undefined),
    close() {
      off?.();
      watchers.clear();
    },
  };
}
export type MiniSession = ReturnType<typeof miniSession>;

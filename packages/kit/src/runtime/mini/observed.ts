// Mini mode for a device that holds only what its player sees of a match.
import type { Json, Move, Observation, Outcome } from '../../api';
import type { SharedDrafts } from '../drafts';
import type { MatchHost } from '../host';
import { followRecap } from '../interlude';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import type { MiniAnswering } from './answer';
import { answerIn } from './answering';
import { fillMove, isDrafting, type MiniShown } from './check';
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
  return seatMini(rules, m, publicMatch(seen), seen.me!, {
    cell: null,
    ...look,
    view: seen.state ?? null,
  });
}

/** Mini views read only these public fields. The rest stays empty. */
function publicMatch(seen: Observation): Match {
  if (seen.me === null) throw new RulesError('Spectators have no seat in this match');
  return {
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
}

/** What a change to the draft through free input says. */
function inputNews(s: MiniShown, move: Move): string | undefined {
  const same = JSON.stringify(move);
  const inputs = [
    s.enter,
    ...s.picks,
    ...s.parts.map((p) => (p.kind === 'choices' ? p.range : undefined)),
  ].filter((x) => x?.news && x.move);
  // The template whose fixed parts fit best speaks for the move.
  const fit = (x: (typeof inputs)[number]) => {
    const parts = JSON.stringify(x!.move).split(/"\$mini[\d.]*"/);
    let at = 0;
    for (const p of parts) {
      const i = same.indexOf(p, at);
      if (i < 0) return -1;
      at = i + p.length;
    }
    return parts.join('').length;
  };
  return inputs
    .map((x) => [fit(x), x!.news] as const)
    .filter(([n]) => n >= 0)
    .sort((a, b) => b[0] - a[0])[0]?.[1];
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
  let latest: Observation | null = null;
  /** News of the results worked out since the latest look. */
  const answered = new Map<string, string>();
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
  const recap = followRecap(host, drafts, changed);

  async function look(
    rules: Rules,
    m: Manifest,
    seen: Observation,
    o: { setup?: boolean } = {},
  ): Promise<SeatMini> {
    let got = await observedMini(rules, m, seen, { ...o, held, voice: true });
    const d = got.frame.shown.draft;
    if (d && drafts) {
      const kept = drafts.all().find((x) => x.name === d.name && x.key === d.key);
      if (JSON.stringify(kept) !== JSON.stringify(held.draft)) {
        const { draft: _, ...rest } = held;
        held = kept ? { ...rest, draft: kept } : rest;
        const again = await observedMini(rules, m, seen, { held, voice: true });
        got = got.setup ? { ...again, setup: got.setup } : again;
      }
    }
    if (seen.seq === host.get().seq) {
      held = got.held;
      last = got.frame;
      using = [rules, m];
      latest = seen;
    }
    return recap.show(got);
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
      const between = recap.move(move);
      if (between) return between;
      if (!last)
        return isDrafting(move) ? { ok: false, reason: 'Make this move by hand' } : host.move(move);
      const was = held;
      const next = moved(last.shown, held, move);
      if (isDrafting(move)) {
        if (!next.draft) return { ok: false, reason: "That move isn't available" };
        held = next;
        const same = JSON.stringify(move);
        const said =
          answered.get(same) ??
          last.shown.taps.find((t) => t.news && JSON.stringify(t.move) === same)?.news ??
          inputNews(last.shown, move);
        if (said) told = named(said);
        drafts?.put(next.draft);
        changed();
        return { ok: true };
      }
      const tells = last.shown.news && using;
      const known = answered.get(JSON.stringify(move));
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
        const all = after?.frame.shown.news ?? [];
        // `MINI_INPUT` in an entry stands for whatever was answered.
        const said = (
          all.find((n) => JSON.stringify(n.move) === same) ??
          all.find(
            (n) =>
              n.move[0] === move[0] &&
              move[1] !== undefined &&
              JSON.stringify(fillMove(n.move, move[1])) === same,
          )
        )?.says;
        if (said) told = named(said);
      }
      if (out.ok) {
        answered.clear();
        if (known) told ??= named(known);
      }
      return out;
    },
    /** What `value` becomes as the answer to action `a` of the latest look. Plays nothing. */
    async answer(a: MiniAction, value: Json): Promise<MiniAnswering> {
      if (!a.answer || !last || !using || !latest)
        return { ok: false, reason: 'Make this move by hand' };
      const seen = latest;
      const out = await answerIn(
        using[0],
        publicMatch(seen),
        seen.state ?? null,
        seen.me!,
        a.answer.id,
        value,
        held.draft,
        last.shown,
      );
      if (!out.ok && out.reason.includes('{')) return { ok: false, reason: named(out.reason) };
      if (out.ok) {
        if (answered.size > 24) answered.clear();
        for (const r of out.results) {
          const { label, about, aliases } = r;
          if ([label, ...(about ?? []), ...(aliases ?? [])].some((t) => t.includes('{')))
            r.unnamed = { label, about, aliases };
          if (r.label.includes('{')) r.label = named(r.label);
          if (r.about) r.about = r.about.map(named);
          if (r.aliases) r.aliases = r.aliases.map(named);
          if (r.caution) r.caution = named(r.caution);
          if (r.news) answered.set(JSON.stringify(r.move), r.news);
        }
      }
      return out;
    },
    /**
     * What the latest move found out, such as the result of a check, a hint, or
     * a word found. A check's result is known once `look` has run since.
     */
    news: () => told ?? (news && held.past?.news ? last?.shown.puzzle?.news : undefined),
    close() {
      off?.();
      recap.close();
      watchers.clear();
    },
  };
}
export type MiniSession = ReturnType<typeof miniSession>;

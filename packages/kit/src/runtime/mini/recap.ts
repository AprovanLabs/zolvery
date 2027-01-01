// Moves on from a finished round that a game's frame holds on screen.
import type { Move, Outcome } from '../../api';
import { isInt, isObject } from '../check';
import type { Draft, SharedDrafts } from '../drafts';
import type { MatchHost } from '../host';
import type { MiniShown } from './check';
import type { MiniFrame } from './layout';
import { type MiniSession, miniSession } from './observed';

/** The name of the move that leaves a recap. No game's move can have it. */
export const ONWARD = '~next';
export const isOnward = (m: Move | null | undefined) => m?.[0] === ONWARD;

/** Most characters of a recap's label. */
const LABEL = 40;
const MOST = 1e6;

const ALSO = `next|next one|next please|next round|next hand|next turn|the next round|go next
go to next|go to the next|go to the next round|go to the next hand|go to the next one
move on to the next round|continue|continue please|let's continue|proceed|onward|onwards
go on|move on|let's move on|carry on|play on|keep going|keep playing|let's go|let's keep going
start the next round|start next round|start the next hand|start next hand|play the next round
deal the next hand|got it|i'm ready|ready|okay next|ok next`.split(/[|\n]/);

/** What a frame holds on screen: round `at`, and round `to` once the player moves on. */
export interface HeldRecap {
  at: number;
  to: number;
  label: string;
}

/** The recap a draft tells of, or null when the frame holds none. */
export function readRecap(d: Draft | undefined): HeldRecap | null {
  const v = d?.value;
  if (!isObject(v)) return null;
  const { at, to, label } = v as Record<string, unknown>;
  if (!isInt(at, 0, MOST) || !isInt(to, at + 1, MOST)) return null;
  const said =
    typeof label === 'string'
      ? label
          .replace(/[{}\p{Cc}\p{Cf}]/gu, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, LABEL)
      : '';
  return { at, to, label: said || 'Next round' };
}

/** The draft that moves the frame on from `r`. */
export const leaveRecap = (d: Draft, r: HeldRecap): Draft => ({
  name: d.name,
  key: d.key,
  value: { seen: r.to },
});

/** `f` while the frame holds a recap, with one way on. */
export function recapFrame(f: MiniFrame, r: HeldRecap): MiniFrame {
  const a11y = {
    label: r.label,
    aliases: ALSO.filter((a) => a !== r.label.toLowerCase()),
    icon: 'right' as const,
    caution: false as const,
  };
  const shown: MiniShown = {
    prompt: 'The round is over',
    parts: [
      {
        id: 'next',
        kind: 'choices',
        items: [{ id: 'next', label: r.label, main: true, a11y }],
        most: 1,
      },
    ],
    taps: [{ path: [0], move: [ONWARD, r.to], a11y }],
    picks: [],
    sides: f.shown.sides.map(({ a11y: _, ...side }) => side),
    private: false,
    ...(f.shown.scores ? { scores: f.shown.scores } : {}),
    ...(f.shown.unit ? { unit: f.shown.unit } : {}),
  };
  return { ...f, shown, held: {}, stuck: false };
}

/** `miniSession()` that also follows a finished round the frame holds with `useRecap()`. */
export function recapSession(host: MatchHost, drafts?: SharedDrafts | null): MiniSession {
  const inner = miniSession(host, drafts);
  const recap = () => (host.get().result ? null : readRecap(drafts?.recap?.()));
  let known = JSON.stringify(recap());
  let edits = 0;
  let left = false;
  const watchers = new Set<() => void>();
  const tell = () => {
    for (const w of [...watchers]) w();
  };
  const changed = () => {
    known = JSON.stringify(recap());
    edits++;
    tell();
  };
  const off = [
    inner.watch(tell),
    drafts?.watch(() => {
      if (JSON.stringify(recap()) !== known) changed();
    }),
  ];
  return {
    ...inner,
    async look(...a) {
      const got = await inner.look(...a);
      const r = a[2].result ? null : recap();
      return r ? { ...got, frame: recapFrame(got.frame, r), stuck: false } : got;
    },
    edits: () => inner.edits() + edits,
    watch(fn) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    async move(move): Promise<Outcome> {
      const d = drafts?.recap?.();
      const r = recap();
      left = isOnward(move);
      if (left) {
        if (!d || !r || move[1] !== r.to) return { ok: false, reason: "That move isn't available" };
        drafts!.put(leaveRecap(d, r));
        changed();
        return { ok: true };
      }
      // The moves behind a recap wait until it is left.
      if (r) return { ok: false, reason: `Say “${r.label.toLowerCase()}” first` };
      return inner.move(move);
    },
    news: () => (left ? undefined : inner.news()),
    close() {
      for (const o of off) o?.();
      watchers.clear();
      inner.close();
    },
  };
}

// How one scene of a video gives way to the next. compose/stage/transitions.js draws them.
// A video picks one with `transition`. A scene may pick its own way in with `enter`.

/**
 * over:  seconds the screen takes to change, starting on the cut.
 * roll:  whether headlines roll up in place of switching.
 * sound: [name, force] heard on the cut.
 */
export const TRANSITIONS = {
  // The next screen slides in from the right and pushes this one off to the left.
  push: { over: 0.4, roll: true, sound: ['sweep', 0.6] },
  // For demos in the trailer layout: the panel holds still while its contents glide on to the next.
  glide: { over: 0.6, roll: false, sound: ['slide', 0.35] },
  // The same, quicker, for a run of short looks at one thing each.
  flash: { over: 0.45, roll: false, sound: ['knockLight', 0.55] },
  // A tablet turns between sideways and upright while its screen changes.
  turn: { over: 0.8, roll: true, sound: ['sweep', 0.7] },
  // The screen cuts while the headline rolls, for scenes that go on in the same place.
  stay: { over: 0, roll: true },
  // Screen and headline switch at once.
  cut: { over: 0, roll: false },
};
/** Seconds a headline takes to roll, later lines included. Matches rolling() on the stage. */
const ROLL = 0.5;

/**
 * Gives each scene its way in (`enter`) and out (`leave`), each { kind, over, roll, tail, sound }.
 * `tail` is how long the scene before stays on stage. The last scene leaves for the end card
 * the way the video changes scenes. A video that only cuts ignores each scene's `enter`.
 */
export function transitions(kind, scenes) {
  const way = (k) => {
    const t = TRANSITIONS[k];
    if (!t) throw new Error(`No transition named "${k}". Try ${Object.keys(TRANSITIONS).join(', ')}`);
    return { kind: k, over: t.over, roll: t.roll, tail: t.roll ? Math.max(t.over, ROLL) : t.over, sound: t.sound };
  };
  const exit = way(kind);
  const ways = scenes.map((s, i) => (i ? way(kind === 'cut' ? kind : s.enter ?? kind) : null));
  return scenes.map((s, i) => ({ ...s, enter: ways[i], leave: ways[i + 1] ?? exit }));
}

// Understands commands for words and paths laid on a board.
import type { Json, MiniAction } from 'zolvery/runtime';
import { fixedCommand, plainWords } from 'zolvery/voice';
import type { Choice, Moment } from '../choices';
import {
  dataOf,
  type RouteData,
  type RouteSaid,
  readLetters,
  readRoute,
  readWord,
} from './path-read';
import type { AreaReading, VoiceArea } from './types';

type Start = Omit<RouteSaid, 'legs'>;

const mine = (m: Moment) =>
  m.seen.actions.flatMap((a) => {
    const d = a.answer?.reader === 'path' ? dataOf(a.answer.data) : null;
    return d ? [{ a, d }] : [];
  });

const answer = (a: MiniAction, value: unknown): AreaReading => ({
  answer: a,
  value: value as Json,
});

/** Words that name other moves on offer, such as "clear" or "hint". */
function takenIn(m: Moment) {
  const out = new Set<string>();
  for (const a of m.seen.actions) {
    if (a.kind !== 'move') continue;
    for (const n of [a.label, ...(a.aliases ?? [])]) {
      const w = plainWords(n).split(' ');
      if (w[0] && (w.length === 1 || a.icon !== 'word')) out.add(w[0]);
    }
  }
  return out;
}

function route(m: Moment, a: MiniAction, d: RouteData, heard: string, held?: Start) {
  const r = readRoute(heard, d, held);
  if (!r) return null;
  if ('say' in r) return { say: r.say };
  if ('legs' in r) return answer(a, r);
  const { only } = r;
  const targets = only.from !== undefined ? [only.from] : (d.starts[(only.pair ?? 0) - 1] ?? []);
  const c: Choice = {
    label: only.pair ? `Draw from ${only.pair}` : 'Draw from there',
    text: '',
    icon: 'move',
    names: [],
    touch: { m, a, targets, set: true },
    next: {
      area: {
        area: 'path',
        hint: `Which way${only.pair ? ` from ${only.pair}` : ''}? Try "right 2, down 1"`,
        among: [],
        state: only,
      },
    },
  };
  return { go: c };
}

export const path: VoiceArea = {
  name: 'path',
  read({ m, heard }) {
    const all = mine(m);
    if (!all.length || fixedCommand(heard)) return null;
    for (const { a, d } of all) {
      if (d.is === 'route') return route(m, a, d, heard);
      // A word introduced on purpose is meant, so a refusal shows at once.
      if (d.is === 'word') {
        const v = readWord(heard, d, false, takenIn(m));
        if (v?.sure) return answer(a, v);
      }
    }
    return null;
  },
  value(heard, a, m, asked) {
    const d = dataOf(a.answer?.data);
    if (!d) return null;
    if (d.is === 'word') return readWord(heard, d, asked, takenIn(m));
    if (d.is === 'letters') return readLetters(heard, d, asked);
    const r = readRoute(heard, d);
    return r && 'legs' in r ? r : null;
  },
  follow(step, { m, heard }) {
    const r = mine(m).find((x) => x.d.is === 'route');
    if (r?.d.is !== 'route') return null;
    return route(m, r.a, r.d, heard, step.state as Start) ?? route(m, r.a, r.d, heard);
  },
};

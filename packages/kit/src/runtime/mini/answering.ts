// Works out what an answer becomes, for sessions and tests.
import type { Json, Seat } from '../../api';
import type { Draft } from '../drafts';
import type { Match } from '../protocol';
import type { Rules } from '../rules';
import {
  type Answer,
  answerLabel,
  answerProblem,
  type MiniAnswered,
  type MiniAnswering,
  voiceDraft,
} from './answer';
import { fillMove, isDrafting, type MiniShown, type Words } from './check';
import { iconOf } from './facts';

const GONE: MiniAnswering = { ok: false, reason: "That isn't available now" };

function result(
  a: Answer,
  value: Json,
  r: Pick<MiniAnswered, 'move' | 'targets' | 'travels' | 'news' | 'quick'> & { a11y?: Words },
): MiniAnswered {
  const own = r.a11y;
  const label =
    own?.label ?? own?.kind ?? (answerLabel(a, value) || a.a11y?.label || a.a11y?.kind || 'Answer');
  const caution = own?.caution ?? a.a11y?.caution;
  const news = r.news ?? a.news;
  return {
    move: r.move,
    label,
    ...(own?.about ? { about: own.about } : {}),
    ...(own?.aliases ? { aliases: own.aliases } : {}),
    icon:
      own?.icon ??
      a.a11y?.icon ??
      iconOf({
        label: a.a11y?.label ?? label,
        move: r.move[0],
        input: a.kind === 'number' || a.kind === 'span' ? 'range' : 'enter',
      }),
    ...(caution ? { caution } : {}),
    targets: r.targets,
    ...(r.travels ? { travels: r.travels } : {}),
    ...(news ? { news } : {}),
    ...((r.quick ?? a.quick) && isDrafting(r.move) ? { quick: true as const } : {}),
  };
}

/**
 * What `value` becomes as the answer `id` in the view seat `me` has of
 * `match`. `view` is what that seat sees. Plays nothing.
 */
export async function answerMini(
  rules: Rules,
  match: Match,
  view: Json,
  me: Seat,
  id: string,
  value: Json,
  draft?: Draft,
): Promise<MiniAnswering> {
  return answerIn(rules, match, view, me, id, value, draft);
}

/** As `answerMini`, with `shown` already at hand when it is. */
export async function answerIn(
  rules: Rules,
  match: Match,
  view: Json,
  me: Seat,
  id: string,
  value: Json,
  draft?: Draft,
  shown?: MiniShown,
): Promise<MiniAnswering> {
  const mini = rules.mini;
  if (!mini) return GONE;
  const find = (s: MiniShown) => s.answers?.find((a) => a.id === id);
  let s = shown ?? (await mini(match, view, me, 'square', false, false, voiceDraft(draft)));
  const a = find(s);
  if (!a) return GONE;
  const why = answerProblem(a, value);
  if (why) return { ok: false, reason: why };
  if (a.move)
    return {
      ok: true,
      results: [result(a, value, { move: fillMove(a.move, value), targets: [] })],
    };
  s = await mini(match, view, me, 'square', false, false, voiceDraft(draft, { id, value }));
  const got = s.answered;
  if (!got) return GONE;
  if ('refused' in got) return { ok: false, reason: got.refused };
  const seen = new Set<string>();
  const results = got.results
    .filter((r) => {
      const key = JSON.stringify(r.move);
      return !seen.has(key) && !!seen.add(key);
    })
    .map((r) => result(a, value, r));
  return { ok: true, results };
}

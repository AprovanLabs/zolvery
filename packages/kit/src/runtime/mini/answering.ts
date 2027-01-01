// Works out what an answer becomes, for sessions and tests.
import type { Json, Seat } from '../../api';
import type { Draft } from '../drafts';
import type { Match } from '../protocol';
import type { Rules } from '../rules';
import type { MiniAnswering } from './answer';

/**
 * What `value` becomes as the answer `id` in the view seat `me` has of
 * `match`. `view` is what that seat sees. Plays nothing.
 */
export async function answerMini(
  _rules: Rules,
  _match: Match,
  _view: Json,
  _me: Seat,
  _id: string,
  _value: Json,
  _draft?: Draft,
): Promise<MiniAnswering> {
  return { ok: false, reason: 'Make this move by hand' };
}

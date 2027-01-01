// Folds whose turn it is into a game's own line of guidance.
import { countNames, onceEach, readWait, sentences } from './names';

/** Where play stands for the one player looking. */
export interface Standing {
  mine: boolean;
  /** Names of the other seats play waits for. */
  up: readonly string[];
  /** Names of every other seat. */
  others: readonly string[];
  /** True when the seats on screen already name the one opponent. */
  duel: boolean;
  /** True while several seats act at once. */
  together?: boolean;
  /** True while the other seat waits for someone to accept an invitation. */
  inviting?: boolean;
  /** True before the first move of such a game. */
  opening?: boolean;
}

/** A line in three parts: what happened, whose turn it is, and what to do. */
export interface TurnLine {
  before: string;
  /** Whose turn it is, without a closing stop. Empty when `after` says enough. */
  lead: string;
  after: string;
}

const MINE = /^(?:It['’]s )?(your (?:turn|move|shot|lead|throw|go|roll|play|pick|call))[.!]?$/i;
const DOTS = /(?:…|\.\.\.)$/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const join = (parts: string[]) => parts.join('').trim();

/** What play waits for, after "Waiting for them to". */
const DOING: Record<string, string> = {
  aiming: 'aim',
  leading: 'lead',
  bidding: 'bid',
  choosing: 'choose',
  picking: 'pick',
  rolling: 'roll',
  drawing: 'draw',
  throwing: 'throw',
  voting: 'vote',
  deciding: 'decide',
  answering: 'answer',
};
const PLAIN = /^(waiting|playing|moving|thinking)$/;
const AGAIN = /^(going|playing) again$/;

/** Whose move play waits for. `what` is a verb such as "aim". */
export function waitFor(s: Standing, what = ''): string {
  if (s.inviting) return 'Waiting for them to join';
  if (s.up.length > 1) return 'Waiting for the others';
  const who = s.up[0];
  if (!who) return 'One moment';
  if (s.duel) return what ? `Waiting for them to ${what}` : 'Waiting for their move';
  return what ? `Waiting for ${who} to ${what}` : `Waiting for ${who}`;
}

/** What to say when play waits for the one looking. */
export const yourTurn = (s: Standing) =>
  s.opening && !s.together ? 'Make the first move' : 'Your turn';

/** Reads the closing sentence of a waiting line. Null when it isn't one. */
function readClosing(sentence: string, s: Standing): string | null {
  const body = sentence.trim();
  const plain = body.replace(/[.!]$/, '');
  for (const n of s.others)
    if (plain.startsWith(n) && /^['’]s (turn|move)$/.test(plain.slice(n.length))) return waitFor(s);
  const bare = body.replace(DOTS, '');
  if (bare === body) return null;
  const named = readWait(body, s.others);
  const words = (named ? named.text.replace(DOTS, '') : bare).toLowerCase();
  if (
    PLAIN.test(words) ||
    /^waiting (for|on) (the others|others|everyone|them|other players)$/.test(words)
  )
    return waitFor(s);
  const verb = named && /^Waiting (?:for|on) .+ to ([a-z ]{2,30})$/.exec(bare)?.[1];
  if (verb) return waitFor(s, verb === 'move' || verb === 'play' ? '' : verb);
  if (Object.hasOwn(DOING, words)) return waitFor(s, DOING[words]);
  if (!named && !AGAIN.test(words)) return null;
  if (s.inviting) return waitFor(s);
  // "Going again…" keeps its sense and says who.
  const who = s.duel ? null : (named?.names[0] ?? s.up[0]);
  return who ? `${who} is ${words}` : `They're ${words}`;
}

/** Whether a sentence tells what another player did. */
const news = (sentence: string, s: Standing) =>
  s.others.some((n) => n && sentence.startsWith(`${n} `) && countNames(sentence, [n]).has(n));

/** Folds `s` into the words of a status line, saying whose turn it is once. */
export function turnLine(text: string, s: Standing): TurnLine {
  const all = sentences(text.trim());
  const told = (parts: string[]) => onceEach(join(parts), s.others);
  if (s.mine) {
    const first = yourTurn(s);
    const at = all.findIndex((p) => MINE.test(p.trim()));
    if (at >= 0) {
      const said = cap(MINE.exec(all[at].trim())![1].toLowerCase());
      return {
        before: told(all.slice(0, at)),
        lead: s.opening && !s.together ? first : said,
        after: told(all.slice(at + 1)),
      };
    }
    if (!all.length) return { before: '', lead: first, after: '' };
    if (!s.together) {
      if (all.every((p) => news(p, s))) return { before: told(all), lead: first, after: '' };
      if (s.opening && !/\bfirst\b/i.test(text))
        return { before: '', lead: first, after: told(all) };
    }
    return { before: '', lead: '', after: told(all) };
  }
  const last = all[all.length - 1];
  if (!last) return { before: '', lead: waitFor(s), after: '' };
  const closing = readClosing(last, s);
  const lead = closing ?? (DOTS.test(last) && !s.inviting ? last.replace(DOTS, '') : null);
  if (lead) return { before: told(all.slice(0, -1)), lead, after: '' };
  return { before: told(all), lead: waitFor(s), after: '' };
}

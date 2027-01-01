// The shared voice layer: a transcript and a list of candidate actions in,
// one action (or a question back, or a miss) out.

export const MODEL = process.env.VOICE_MODEL ?? 'typesafe/jev-1.16';
/** Act at once at or above GO. Between ASK and GO, ask. Below ASK, treat as a miss. */
export const GO = +(process.env.VOICE_GO ?? 0.8);
/** Below SURE on the clarity check, ask instead of acting. */
export const SURE = +(process.env.VOICE_SURE ?? 0.4);
export const ASK = +(process.env.VOICE_ASK ?? 0.3);

export const ICONS = {
  up: 'move up or forward', down: 'move down or back', left: 'move left', right: 'move right',
  move: 'move a piece somewhere, no single direction',
  place: 'place, drop, or put a piece or mark on the board',
  attack: 'capture, take, hit, attack, or steal',
  defend: 'block, protect, guard, or retreat to safety',
  card: 'play or lead a card',
  draw: 'draw or take a card or tile from a pile',
  discard: 'discard or give away a card',
  roll: 'roll or throw dice',
  keep: 'keep, hold, or lock something',
  score: 'score points, bank, or cash in',
  bid: 'bid, bet, raise, or call trump',
  pass: 'pass, skip, or decline',
  challenge: 'challenge, accuse, call a bluff, or vote against',
  yes: 'accept, confirm, agree, or continue',
  swap: 'swap, trade, or exchange',
  build: 'build, buy, or upgrade',
  word: 'spell or enter a word or letter',
  number: 'enter a number',
  choose: 'choose an answer or option',
  undo: 'undo, clear, or go back',
};

async function post(path, body, tries = 4) {
  for (let k = 0; ; k++) {
    const t = performance.now();
    let r, j;
    try {
      r = await fetch('https://openrouter.ai/api/v1/' + path, { method: 'POST', headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(body.timeout ?? 90000) });
      j = await r.json();
    } catch (e) { if (k >= tries) throw e; await new Promise((s) => setTimeout(s, 1500 * (k + 1))); continue; }
    if (r.ok && !j.error) return { ...j, ms: performance.now() - t };
    if (k >= tries || (r.status < 500 && !j.error?.metadata?.reason?.includes('in_flight') && r.status !== 429 && r.status !== 408 && r.ok === false)) throw new Error(`${r.status} ${JSON.stringify(j).slice(0, 400)}`);
    await new Promise((s) => setTimeout(s, 1500 * (k + 1)));
  }
}
export const decisions = (state, questions, model = MODEL) => post('decisions', { model, state, questions });
export const chat = (model, messages, extra = {}) => post('chat/completions', { model, messages, usage: { include: true }, ...extra });

const NONE = 'None of these. The words are not a command for this game (chatter, a question, thinking aloud), ask for a move that is not in the list, or ask the game to choose a good move for the player.';

export function request(turn, heard, { icon = true } = {}) {
  const criteria = {};
  turn.moves.slice(0, 250).forEach((m, i) => { criteria['m' + i] = m.text ?? m.label; });
  criteria.none = NONE;
  const state = { game: turn.game, ...(turn.rules ? { rules: turn.rules } : {}), ...(turn.context ? { situation: turn.context.slice(0, 1500) } : {}), heard };
  const questions = {
    move: { type: 'choice', instructions: 'A player controls this game by speaking. `heard` is what they said. Each option is an action they can take now. Players speak casually and may name an option by its name, place, size, contents, or effect, or state their choice as an opinion. Which option are they choosing? Do exactly what they say, even if it is a bad move.', criteria },
  };
  questions.sure = { type: 'noul', instructions: 'Does `heard` clearly single out exactly one of the available actions? Available: ' + Object.values(criteria).slice(0, -1).join(' / ') };
  if (icon) questions.icon = { type: 'choice', instructions: 'Which icon best shows the action the player asked for in `heard`?', criteria: ICONS };
  return { state, questions };
}

/** Reads an answer into { status: 'go'|'ask'|'miss', pick, p, options }. */
export function gate(answer, n, go = GO, ask = ASK, sure = 1) {
  const probs = answer.probabilities ?? { [answer.choice]: answer.confidence ?? 1 };
  const ranked = Object.entries(probs).sort((a, b) => b[1] - a[1]);
  const [top, p] = ranked[0] ?? [answer.choice, 1];
  const idx = (k) => (k === 'none' ? -1 : +k.slice(1));
  const options = ranked.filter(([k, q]) => k !== 'none' && q >= 0.08).slice(0, 3).map(([k]) => idx(k));
  const pick = idx(answer.choice);
  const status = pick < 0 ? (p >= 0.5 || options.length < 1 ? 'miss' : 'ask') : p >= go && sure >= SURE ? 'go' : p >= ask || options.length > 1 ? 'ask' : 'miss';
  return { status, pick, p: probs[answer.choice] ?? p, options };
}

export async function decide(turn, heard, o = {}) {
  const { state, questions } = request(turn, heard, o);
  const r = await decisions(state, questions, o.model);
  const a = r.answers.move;
  const sure = r.answers.sure?.noul ?? 1;
  return { ...gate(a, turn.moves.length, o.go, o.ask, sure), sure, icon: r.answers.icon?.choice, probs: a.probabilities, ms: r.ms, tokens: r.usage?.input_tokens ?? 0, cost: r.usage?.cost ?? 0 };
}

/** The same question put to an ordinary chat model, for comparison. */
export async function decideChat(turn, heard, model) {
  const { state, questions } = request(turn, heard, { icon: false });
  const list = Object.entries(questions.move.criteria).map(([k, v]) => `${k}: ${v}`).join('\n');
  const r = await chat(model, [{ role: 'user', content: `${questions.move.instructions}\n${JSON.stringify(state)}\n\nOptions:\n${list}\n\nReply with only the option id.` }], { max_tokens: 400, reasoning: { effort: 'low' } });
  const t = r.choices?.[0]?.message?.content ?? '';
  const m = /\bm(\d+)\b/.exec(t);
  return { pick: m ? +m[1] : -1, ms: r.ms, tokens: r.usage?.prompt_tokens ?? 0, cost: r.usage?.cost ?? 0 };
}

// Fixed commands never reach the model. Each is a whole phrase, or several of one kind in a row.
const CANCEL = String.raw`cancel( that| it)?|stop|wait( a (sec|second|minute))?|scratch that|no|nope|nah|never ?mind|hold on|hang on|scrap that|forget (it|that)|don'?t( do (that|it))?|not that( one)?`;
const CONFIRM = String.raw`yes|yeah|yep|confirm|do it|go ahead|now|sounds good`;
const any = (alts) => new RegExp(String.raw`^(oh |uh |um |actually |okay |ok )?(${alts})( (${alts}))*$`, 'i');
export const FIXED = [
  [any(CANCEL), 'cancel'],
  [any(CONFIRM), 'confirm'],
  [/^(undo( that)?|take (that|it) back|go back)$/i, 'undo'],
  [/^(what can i (say|do)|help|options)$/i, 'help'],
  [/^(stop listening|pause|go to sleep)$/i, 'pause'],
];
const plain = (heard) => heard.toLowerCase().replace(/’/g, "'").replace(/[^\w' ]+/g, ' ').replace(/\s+/g, ' ').trim();
export const fixed = (heard) => { const h = plain(heard); return FIXED.find(([r]) => r.test(h))?.[1] ?? null; };

const NTH = ['(one|1|first)', '(two|2|second)', '(three|3|third)'];
/** Which numbered choice answers "Which one?", or -1. */
export const nth = (heard, n) => NTH.slice(0, n).findIndex((w) => new RegExp(String.raw`^((uh|um|okay|ok|let'?s (do|go with)|i'?ll take|take|go with|pick|choose) )?(the |number |option )?${w}( one)?( please)?$`).test(plain(heard)));

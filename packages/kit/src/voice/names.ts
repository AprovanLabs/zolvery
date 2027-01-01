// Swaps the names players say for the seat names a model reads.
import { numberAt, ordinalOf, plainWords, SOUNDS } from './words';

const fold = (t: string) =>
  plainWords(t.normalize('NFD').replace(/\p{M}/gu, ''))
    .replace(/'/g, '')
    .split(' ')
    .filter(Boolean);

/** Names that are everyday words too. */
const EVERYDAY = new Set(
  `a an the i me my you your it we us he she they them is am are be do go no yes so to of in on
  at by or and if as up all any one two may will can art bill mark max pat ray rob sue win
  hope joy grace king queen jack ace red blue green gold white black sun sky star`.split(/\s+/),
);
/** Other ways to say "bot". */
const BOTS = new Set(['bot', 'robot', 'computer', 'bought', 'boat']);
/** Words a recognizer may hear for "bot", taken only before a plain number. */
const LOOSE = new Set(['bought', 'boat']);

interface Form {
  words: string[];
  /** The number that ends the name, as in "Bot 2". */
  n?: number;
  seat: number;
}

/**
 * `heard` with each player's name replaced by `told[seat]`. The speaker's own
 * name becomes "you". `game` is the wording the model reads: a name that is
 * also one of its words stays as it is.
 */
export function hideNames(
  heard: string,
  names: readonly string[],
  told: readonly string[],
  me: number | null,
  game: readonly string[] = [],
): string {
  const known = new Set(game.flatMap(fold));
  const forms: Form[] = [];
  const parts = names.map(fold);
  const shared = (w: string) => parts.filter((p) => p.includes(w)).length > 1;
  parts.forEach((p, seat) => {
    if (!p.length || !told[seat]) return;
    const whole = p.join(' ');
    if (whole === 'you' || whole === fold(told[seat]).join(' ')) return;
    const split = p.flatMap((w) =>
      w.match(/^\p{L}+|\d+$/gu)?.join('') === w ? w.match(/^\p{L}+|\d+$/gu)! : [w],
    );
    const end = split[split.length - 1];
    if (
      split.length > 1 &&
      /^\d{1,3}$/.test(end) &&
      split.slice(0, -1).every((w) => /^\p{L}+$/u.test(w))
    ) {
      forms.push({ words: split.slice(0, -1), n: Number(end), seat });
      return;
    }
    if (
      p.length === 1 &&
      (p[0].length < 2 || /^\d+$/.test(p[0]) || known.has(p[0]) || EVERYDAY.has(p[0]))
    )
      return;
    forms.push({ words: p, seat });
    if (p.length > 1)
      for (const w of p)
        if (w.length > 2 && !shared(w) && !known.has(w) && !EVERYDAY.has(w) && !/^\d+$/.test(w))
          forms.push({ words: [w], seat });
  });
  if (!forms.length) return heard;
  forms.sort((a, b) => b.words.length - a.words.length || (b.n ?? 0) - (a.n ?? 0));

  const toks = [...heard.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].map((x) => {
    const own = /['’]s$/i.test(x[0]);
    const raw = own ? x[0].slice(0, -2) : x[0];
    return { w: fold(raw).join(''), at: x.index, end: x.index + x[0].length, own };
  });
  // "bot2" reads as two words.
  const t = toks.flatMap((x) => {
    const m = /^(\p{L}+)(\d{1,3})$/u.exec(x.w);
    return m && forms.some((f) => f.n === Number(m[2]) && f.words.at(-1) === m[1])
      ? [
          { ...x, w: m[1], own: false },
          { ...x, w: m[2] },
        ]
      : [x];
  });
  const ws = t.map((x) => x.w);
  const like = (said: string, w: string) => said === w || (w === 'bot' && BOTS.has(said));

  const match = (f: Form, i: number): number => {
    if (f.n === undefined)
      return f.words.every((w, k) => ws[i + k] === w) ? i + f.words.length : -1;
    const j = i + f.words.length;
    if (f.words.every((w, k) => ws[i + k] !== undefined && like(ws[i + k], w))) {
      const k = ['number', 'no'].includes(ws[j]) ? j + 1 : j;
      const r = numberAt(ws, k);
      if (r) return r.n === f.n ? r.end : -1;
      const sound = SOUNDS[ws[k]];
      if (
        sound &&
        Number(sound) === f.n &&
        !LOOSE.has(ws[i]) &&
        f.words[0] === 'bot' &&
        (k === ws.length - 1 || ws[k] !== 'to')
      )
        return k + 1;
      return -1;
    }
    // "the second bot".
    const k = ws[i] === 'the' ? i + 1 : i;
    return ordinalOf(ws[k]) === f.n &&
      f.words.every((w, x) => ws[k + 1 + x] !== undefined && like(ws[k + 1 + x], w)) &&
      !LOOSE.has(ws[k + 1])
      ? k + 1 + f.words.length
      : -1;
  };

  let out = '';
  let from = 0;
  for (let i = 0; i < t.length; ) {
    const hits = forms.map((f) => ({ f, end: match(f, i) })).filter((h) => h.end > 0);
    if (!hits.length) {
      i++;
      continue;
    }
    const end = Math.max(...hits.map((h) => h.end));
    const seats = [...new Set(hits.filter((h) => h.end === end).map((h) => h.f.seat))];
    const own = t[end - 1].own;
    const seat = seats[0];
    const name =
      seats.length > 1
        ? `a player${own ? "'s" : ''}`
        : seat === me
          ? own
            ? 'your'
            : 'you'
          : `${told[seat]}${own ? "'s" : ''}`;
    out += heard.slice(from, t[i].at) + name;
    from = t[end - 1].end;
    i = end;
  }
  return out + heard.slice(from);
}

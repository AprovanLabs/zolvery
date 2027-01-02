// Reads free answers and asks each area what a command means.
import type { Json, MiniAction, MiniAnswered, MiniCueKind } from 'zolvery/runtime';
import {
  afterLead,
  dictatedText,
  distinctLabels,
  fixedCommand,
  matchKnown,
  meantAnswer,
  plainWords,
  spokenAmount,
  spokenLetter,
  spokenSpan,
  spokenText,
  spokenWord,
  VOICE_LIMITS,
} from 'zolvery/voice';
import { AREAS, type AreaReading, type AreaStep, type Hearing, type VoiceArea } from './areas';
import type { Choice, Moment } from './choices';
import { unnamedWords } from './unnamed';

/** One way to read words as an answer. Several values are offered to choose among. */
export interface Guess {
  a: MiniAction;
  values: Json[];
  /** Whether the player said outright that this is an answer. */
  meant: boolean;
}

/** An area that fails leaves the command to the others. */
function safely<T>(fn: () => T | null | undefined): T | null {
  try {
    return fn() ?? null;
  } catch (e) {
    console.error(e);
    return null;
  }
}

const cuesOf = (m: Moment, name: MiniCueKind) => m.seen.cues?.[name];
const hearing = (x: VoiceArea, m: Moment, list: readonly Choice[], heard: string): Hearing => ({
  m,
  list,
  heard,
  cues: cuesOf(m, x.name),
});

/** The choices of a moment as the areas adjust them. */
export function areaChoices(m: Moment, list: Choice[]): Choice[] {
  let out = list;
  for (const x of AREAS)
    if (x.choices) out = safely(() => x.choices!(m, out, cuesOf(m, x.name))) ?? out;
  return out;
}

/** What the first area to understand `heard` makes of it. */
export function areaReading(
  when: 'read' | 'fallback',
  m: Moment,
  list: readonly Choice[],
  heard: string,
): AreaReading | null {
  for (const x of AREAS) {
    const r = x[when] && safely(() => x[when]!(hearing(x, m, list, heard)));
    if (r) return r;
  }
  return null;
}

export function areaFollow(step: AreaStep, m: Moment, heard: string): AreaReading | null {
  const x = AREAS.find((y) => y.name === step.area);
  return x?.follow ? safely(() => x.follow!(step, hearing(x, m, step.among, heard))) : null;
}

export function areaShortlist(list: readonly Choice[], heard: string, m: Moment): Choice[] | null {
  for (const x of AREAS) {
    const r = x.shortlist && safely(() => x.shortlist!(list, heard, m));
    if (r) return r;
  }
  return null;
}

export const answersIn = (m: Moment) =>
  m.seen.actions.filter((a) => a.kind === 'answer' && a.answer);

/** The answer that takes whatever is said, for the hint shown while waiting. */
export const openAnswer = (m: Moment): MiniAction | null =>
  answersIn(m).find((a) => a.answer!.open === 'always') ?? null;

const wordsOf = (t: string) => plainWords(t).split(' ').filter(Boolean);
const set = (t: string) => new Set(t.trim().split(/\s+/));
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');

/** Words that ask for something else in most games. */
const ASIDE = set(`
hint hints clue clues reveal pass skip next continue quit concede surrender forfeit resign
undo reset restart shuffle repeat huh hmm umm um uh okay ok yeah thanks sorry
dunno idk`);
const ASKING =
  /\b(i (don'?t|do not) know|no idea|not sure|no clue|give up|give me a|show me|tell me|let me (think|see)|hold on|hang on|one (sec|second|moment)|what (is|are|was|does)|how (do|does|many|much)|can you|could you|thank you)\b/;
/** Everyday words that may be an answer or only talk. */
const TALK = set(`
back what sure why who how wow whoa oops cool nice great really pardon hello hey hi bye please
maybe again done finish check show stuck hard easy never nothing good bad right wrong`);
const FILLER = set(
  'a an the me my i to please can could get give use want need have some one it this that',
);

/** Whether words said outright ask for another move instead of answering. */
function aside(m: Moment, a: MiniAction, heard: string): boolean {
  const h = plainWords(heard);
  const w = wordsOf(h);
  if (fixedCommand(h)) return true;
  const written = a.answer!.verbatim;
  if (ASKING.test(h) && !(written && w.length > 4)) return true;
  if (w.length <= 4 && w.some((x) => ASIDE.has(x))) return true;
  const own = new Set([a.label, ...(a.aliases ?? [])].flatMap(wordsOf).map(stem));
  const other = new Set(
    m.seen.actions
      .filter((x) => x !== a && x.kind !== 'answer')
      .flatMap((x) => [x.label, ...(x.aliases ?? [])].flatMap(wordsOf))
      .filter((x) => x.length > 2 && !FILLER.has(x))
      .map(stem)
      .filter((x) => !own.has(x)),
  );
  const said = w.filter((x) => !FILLER.has(x));
  const shared = said.filter((x) => other.has(stem(x))).length;
  return shared > 0 && shared * 2 >= said.length;
}

/** The values `heard` gives for answer `a`. */
function valuesOf(m: Moment, a: MiniAction, heard: string, asked: boolean): Json[] {
  const s = a.answer!;
  const one = (v: Json | null) => (v === null ? [] : [v]);
  switch (s.kind) {
    case 'number':
      // "20 to 50" is a span, even when asked for one number.
      return spokenSpan(heard) ? [] : one(spokenAmount(heard, asked));
    case 'span':
      return one(spokenSpan(heard, asked));
    case 'letter':
      return one(spokenLetter(heard, asked));
    case 'custom': {
      const x = AREAS.find((y) => y.name === s.reader);
      return x?.value ? one(safely(() => x.value!(heard, a, m, asked))) : [];
    }
    case 'text': {
      const text = s.verbatim
        ? dictatedText(heard)
        : s.words === 1
          ? spokenWord(heard)
          : spokenText(heard);
      if (!text) return [];
      if (s.known) {
        const hit = matchKnown(heard, s.known, asked, VOICE_LIMITS.options);
        if (hit) return hit.names;
        if (!s.loose) return [];
      }
      if (!asked && (aside(m, a, heard) || text.split(' ').length > s.words)) return [];
      return [text];
    }
  }
}

/** Reads `heard` for an answer the player opened. */
export function askedGuess(m: Moment, a: MiniAction, heard: string): Guess | null {
  const led = a.answer!.lead ? afterLead(heard, a.answer!.lead) : null;
  const values = valuesOf(m, a, led || heard, true);
  return values.length ? { a, values, meant: true } : null;
}

const RANK = { custom: 0, span: 1, number: 2, letter: 3, text: 4 };

/** Ways to read words said outright as an answer, most likely first. */
export function openGuesses(m: Moment, heard: string): Guess[] {
  const all = answersIn(m);
  const out: Guess[] = [];
  for (const a of all) {
    const rest = a.answer!.lead ? afterLead(heard, a.answer!.lead) : null;
    const values = rest ? valuesOf(m, a, rest, true) : [];
    if (values.length) out.push({ a, values, meant: true });
    // "At least 20 and at most 50" gives the whole span.
    else if (rest && a.answer!.kind === 'number' && spokenSpan(rest))
      for (const b of all)
        if (b.answer!.kind === 'span') out.push({ a: b, values: [spokenSpan(rest)!], meant: true });
  }
  if (out.length) return out;
  const meant = meantAnswer(heard);
  const rank = (a: MiniAction) => RANK[a.answer!.kind] - (a.answer!.known ? 0.5 : 0);
  for (const a of all
    .filter((x) => x.answer!.open === 'always')
    .sort((x, y) => rank(x) - rank(y))) {
    const values = valuesOf(m, a, heard, false);
    if (values.length) out.push({ a, values, meant });
  }
  return out;
}

/** A choice named after a lead-in, as in "I think it's B" or "option two", in voice-only views. */
export function ledChoice(m: Moment, list: readonly Choice[], heard: string): Choice | null {
  if (!m.frame.shown.voiceOnly) return null;
  const said = plainWords(spokenText(heard));
  const h = said
    .replace(/^(?:(?:choose|pick|select|take|option|answer|choice|letter|number|the) )+(?=\S)/, '')
    .replace(/ (?:one|option|answer|choice)$/, '');
  if (!h) return null;
  // "B: Roasted chestnuts" answers to its words alone.
  const body = (c: Choice) => plainWords(c.label.replace(/^[A-Z0-9]{1,2}[:.)] /, ''));
  const bare = (t: string) => t.replace(/^(?:the|an?) /, '');
  const hits = list.filter(
    (c) =>
      c.move &&
      (c.names.includes(h) ||
        c.names.includes(said) ||
        bare(plainWords(c.label)) === bare(said) ||
        bare(body(c)) === bare(said)),
  );
  return hits.length === 1 ? hits[0] : null;
}

/** Whether an answer said outright deserves a second look. */
export const doubtful = (g: Guess, heard: string) =>
  !g.meant && g.a.answer!.kind === 'text' && !g.a.answer!.known && TALK.has(plainWords(heard));

/** The choices that play what an answer became. */
export function answered(m: Moment, a: MiniAction, results: readonly MiniAnswered[]): Choice[] {
  const list = results.slice(0, VOICE_LIMITS.options);
  const labels = distinctLabels(list);
  const texts = unnamedWords(m, list);
  return list.map((r, i) => {
    const icon = r.icon ?? a.icon ?? 'word';
    const act: MiniAction = {
      kind: 'move',
      label: labels[i],
      icon,
      move: r.move,
      targets: r.targets,
      ...(r.about ? { about: r.about } : {}),
      ...(r.aliases ? { aliases: r.aliases } : {}),
    };
    return {
      label: labels[i],
      text: texts[i],
      icon,
      move: r.move,
      caution: r.caution ?? a.caution,
      ...(r.quick ? { quick: true } : {}),
      names: [labels[i], ...(r.aliases ?? [])].map(plainWords).filter(Boolean),
      touch: {
        m,
        a: act,
        targets: r.targets,
        ...(r.travels ? { travels: true } : r.targets.length > 2 ? { set: true } : {}),
      },
    };
  });
}

// Understands commands for large boards and ciphers.
import type { Json, MiniAction, MiniThing } from 'zolvery/runtime';
import {
  type BoardDone,
  type BoardLine,
  type BoardReading,
  boardMove,
  boardSize,
  type CipherReading,
  type CipherStep,
  cellDrawn,
  cellName,
  describeChoice,
  fixedCommand,
  guessAt,
  guessCipher,
  keyName,
  LARGE_GRID,
  type MiniBoardCommand,
  type MiniBoardCue,
  type MiniBoardPiece,
  type MiniBoardTravel,
  type MiniCipherPlay,
  pieceName,
  plainWords,
  reachOf,
  readCipher,
  readPlace,
  readRanges,
  readTravel,
  shortlistAny,
  wordName,
} from 'zolvery/voice';
import type { Choice, Moment, Touch } from '../choices';
import type { AreaReading, AreaStep, Hearing, VoiceArea } from './types';

type Held = { from: number } | { line: BoardLine } | CipherStep;

const ABC = 'abcdefghijklmnopqrstuvwxyz';
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const cueOf = (m: Moment, given?: unknown) =>
  (given ?? m.seen.cues?.board ?? m.frame.shown.cues?.board) as MiniBoardCue | undefined;
const answerOf = (m: Moment) =>
  m.seen.actions.find((a) => a.kind === 'answer' && a.answer?.reader === 'board');

interface Board {
  m: Moment;
  b: MiniBoardCue;
  things: Map<number, MiniThing>;
  made: Map<string, Choice>;
}

const boards = new WeakMap<Moment, Board>();
function boardOf(m: Moment, given?: unknown): Board | null {
  const b = cueOf(m, given);
  if (!b?.play) return null;
  let got = boards.get(m);
  if (!got) {
    const things = new Map<number, MiniThing>();
    for (const g of m.told.groups)
      for (const t of g.things) if (t.target !== undefined) things.set(t.target, t);
    got = { m, b, things, made: new Map() };
    boards.set(m, got);
  }
  return got;
}

const factsAt = (B: Board, t: number) => {
  const x = B.things.get(t);
  if (!x) return [];
  const holds = x.label
    .split(', ')
    .slice(B.b.names === 'rows' ? 2 : 1)
    .filter((f) => f !== 'empty');
  return [...holds, ...(x.derived ?? []).filter((f) => !/^row \d+ from top/.test(f))];
};

const touchOf = (m: Moment, a: MiniAction, more: Partial<Touch> = {}): Touch => ({
  m,
  a,
  targets: a.targets,
  ...more,
});

function choiceOf(B: Board, d: BoardDone, facts: string[] = []): Choice {
  const key = JSON.stringify(d.move);
  const had = B.made.get(key);
  if (had) return had;
  const a: MiniAction = {
    kind: 'move',
    label: d.label,
    icon: d.icon,
    targets: d.targets,
    move: d.move,
    ...(d.about ? { about: d.about } : {}),
  };
  const c: Choice = {
    label: d.label,
    text: describeChoice({ label: d.label, about: d.about, derived: facts }),
    icon: d.icon,
    move: d.move,
    names: [plainWords(d.label)],
    ...(d.targets.length
      ? {
          touch: touchOf(B.m, a, {
            ...(d.travels ? { travels: true } : {}),
            ...(d.set ? { set: true } : {}),
          }),
        }
      : {}),
  };
  B.made.set(key, c);
  return c;
}

function made(B: Board, cmd: MiniBoardCommand): Choice | string {
  const d = boardMove(B.b, cmd);
  if ('no' in d) return d.no;
  const facts =
    'go' in cmd
      ? [
          ...factsAt(B, cmd.go[0]).map((f) => `from: ${f}`),
          ...factsAt(B, cmd.go[1]).map((f) => `to: ${f}`),
        ]
      : 'put' in cmd
        ? factsAt(B, cmd.put)
        : [];
  return choiceOf(B, d, facts.slice(0, 8));
}

const only = (l: (Choice | string)[]) => l.filter((c): c is Choice => typeof c !== 'string');

function opener(
  B: Board,
  label: string,
  hint: string,
  state: Held,
  among: Choice[],
  targets: number[],
  facts: string[] = [],
  icon: Choice['icon'] = 'choose',
): Choice {
  const a: MiniAction = { kind: 'move', label, icon, targets };
  return {
    label,
    text: describeChoice({ label, about: facts }),
    icon,
    names: [plainWords(label)],
    next: { area: { area: 'board', hint, among, state, quiet: true } },
    ...(targets.length ? { touch: touchOf(B.m, a, { set: true }) } : {}),
  };
}

function pickPiece(B: Board, p: MiniBoardTravel, x: MiniBoardPiece): Choice {
  const among = only(reachOf(p, x).map((t) => made(B, { go: [x.at, t] })));
  if (x.stay !== undefined) among.push(...only([made(B, { go: [x.at, x.stay] })]));
  const hint =
    p.ask ?? (x.name ? `Where should the ${x.name} go?` : `Where to from ${cellName(B.b, x.at)}?`);
  return opener(
    B,
    pieceName(B.b, p, x),
    hint,
    { from: x.at },
    among,
    [x.at],
    [...(x.about ?? []), ...factsAt(B, x.at)],
    p.icon ?? 'move',
  );
}

function pickLine(B: Board, line: BoardLine): Choice {
  const p = B.b.play;
  const name = `${line.axis === 'row' ? 'row' : 'column'} ${line.n + 1}`;
  const len = (line.axis === 'row' ? B.b.cols : B.b.rows) ?? 1;
  const cells = Array.from({ length: len }, (_, k) =>
    line.axis === 'row' ? cellDrawn(B.b, line.n, k) : cellDrawn(B.b, k, line.n),
  );
  const values =
    p?.kind === 'paint'
      ? line.value !== undefined
        ? [line.value]
        : [...p.tools.map((t) => t.value), 0]
      : [];
  const among = only(values.map((value) => made(B, { paint: { value, cells } })));
  const other = line.axis === 'row' ? 'columns' : 'rows';
  return opener(
    B,
    cap(name),
    `Which ${other} of ${name}?`,
    { line },
    among,
    [cells[0], cells[len - 1]],
    [],
    'place',
  );
}

function pickKey(B: Board, p: MiniCipherPlay, k: number): Choice {
  const among = only([...ABC].map((l) => made(B, { set: [[k, l]] })));
  if (guessAt(p, k)) among.push(...only([made(B, { set: [[k, '']] })]));
  const now = guessAt(p, k);
  return opener(
    B,
    `Choose ${keyName(p.keys[k])}`,
    `Which letter is ${keyName(p.keys[k])}?`,
    { key: k },
    among,
    p.targets?.[k] ?? [],
    [now ? `now ${now.toUpperCase()}` : 'empty'],
    'word',
  );
}

const pickWord = (B: Board, p: MiniCipherPlay, w: number) =>
  opener(
    B,
    `Choose ${wordName(p, w)}`,
    `What is ${wordName(p, w)}?`,
    { word: w },
    [],
    p.spans?.[w] ?? [],
    [],
    'word',
  );

/** Turns what was read into what voice control does. */
function act(B: Board, r: BoardReading | CipherReading | null): AreaReading | null {
  if (!r) return null;
  const p = B.b.play!;
  if ('no' in r) return { say: r.no };
  if ('from' in r) {
    const x = p.kind === 'travel' ? p.pieces.find((q) => q.at === r.from) : undefined;
    return x && p.kind === 'travel' ? { go: pickPiece(B, p, x) } : null;
  }
  if ('line' in r) return { go: pickLine(B, r.line) };
  if ('key' in r) return p.kind === 'cipher' ? { go: pickKey(B, p, r.key) } : null;
  if ('word' in r) return p.kind === 'cipher' ? { go: pickWord(B, p, r.word) } : null;
  const got = r.do.map((c) => made(B, c));
  const list = only(got);
  if (!list.length) return { say: got[0] as string };
  if (list.length > 1 || r.doubt) return { ask: list.slice(0, 3) };
  const a = answerOf(B.m);
  return a ? { answer: a, value: r.do[0] as unknown as Json } : { go: list[0] };
}

function parse(B: Board, heard: string, held?: Held): BoardReading | CipherReading | null {
  const p = B.b.play!;
  switch (p.kind) {
    case 'travel':
      return readTravel(B.b, p, heard, held && 'from' in held ? held.from : undefined);
    case 'place':
      return readPlace(B.b, heard);
    case 'paint':
      return readRanges(B.b, p, heard, held && 'line' in held ? held.line : undefined);
    case 'cipher':
      return readCipher(p, heard, held && ('key' in held || 'word' in held) ? held : undefined);
  }
  return null;
}

/** Whether the words name another move on offer, such as "keep current orders". */
const elsewhere = (h: Hearing) => {
  const t = plainWords(h.heard);
  return h.list.some((c) => c.move && c.names.includes(t));
};

/** Examples of marking a stretch, so the help list shows how. */
function stretches(B: Board): Choice[] {
  const p = B.b.play;
  if (p?.kind !== 'paint') return [];
  const rows = B.b.rows ?? 0;
  const cols = B.b.cols ?? 0;
  const out: Choice[] = [];
  p.tools.forEach((t, k) => {
    for (let r = Math.min(k, rows - 1), n = 0; n < rows; n++, r = (r + 1) % rows) {
      const cells = Array.from({ length: Math.min(3, cols) }, (_, c) => cellDrawn(B.b, r, c));
      if (cells.some((i) => p.cells[i] !== '0')) continue;
      const c = made(B, { paint: { value: t.value, cells } });
      if (typeof c !== 'string') {
        out.push(c);
        break;
      }
    }
  });
  return out;
}

export const board: VoiceArea = {
  name: 'board',

  choices(m, list, cues) {
    const B = boardOf(m, cues);
    if (!B) return list;
    const a = answerOf(m);
    const rest = list.filter(
      (c) => !(a && (c.touch?.a === a || (c.next && 'ask' in c.next && c.next.ask === a))),
    );
    const p = B.b.play!;
    let mine: Choice[] = [];
    if (p.kind === 'travel') mine = p.pieces.map((x) => pickPiece(B, p, x));
    else if (p.kind === 'place')
      mine = only(Array.from({ length: boardSize(B.b) }, (_, i) => made(B, { put: i })));
    else if (p.kind === 'paint') mine = stretches(B);
    else if (p.kind === 'cipher')
      mine = p.keys.flatMap((_, k) => (p.fixed.includes(k) ? [] : [pickKey(B, p, k)]));
    return [...mine, ...rest];
  },

  read(h) {
    const B = boardOf(h.m, h.cues);
    if (!B || fixedCommand(h.heard) || elsewhere(h)) return null;
    return act(B, parse(B, h.heard));
  },

  fallback(h) {
    const B = boardOf(h.m, h.cues);
    const p = B?.b.play;
    if (!B || p?.kind !== 'cipher' || fixedCommand(h.heard)) return null;
    const t = plainWords(h.heard);
    if (h.list.some((c) => c.move && c.names.some((n) => n.split(' ').includes(t)))) return null;
    return act(B, guessCipher(p, h.heard));
  },

  value(heard, _a, m) {
    const B = boardOf(m);
    const r = B && parse(B, heard);
    return r && 'do' in r && r.do.length === 1 && !r.doubt ? (r.do[0] as unknown as Json) : null;
  },

  follow(step: AreaStep, h) {
    const B = boardOf(h.m, h.cues);
    if (!B || fixedCommand(h.heard)) return null;
    const held = step.state as Held;
    const r = act(B, parse(B, h.heard, held));
    if (r) return r;
    // "all of it" after choosing a line.
    if ('line' in held) {
      const t = plainWords(h.heard).replace(
        /\b(the )?(whole|entire) (thing|line|one)\b|\ball of (it|them)\b/,
        'all',
      );
      if (t !== plainWords(h.heard)) return act(B, parse(B, t, held));
    }
    return null;
  },

  shortlist(list, heard, m) {
    const B = boardOf(m);
    if (B) {
      const p = B.b.play!;
      let pool = [...list];
      // Words that name a piece or a place bring its moves within reach.
      if (p.kind === 'travel' && pool.some((c) => c.next && 'area' in c.next)) {
        const t = ` ${plainWords(heard).replace(/\b([a-z]) (\d)/g, '$1$2')} `;
        const named = (i: number) => t.includes(` ${plainWords(cellName(B.b, i))} `);
        const spots = (B.b.spots ?? [])
          .filter((s) => s.names.some((n) => t.includes(` ${n} `)))
          .map((s) => s.at);
        const from = p.pieces.filter(
          (x) =>
            named(x.at) || [x.name, ...(x.aliases ?? [])].some((n) => n && t.includes(` ${n} `)),
        );
        const extra = (from.length ? from : p.pieces).flatMap((x) =>
          reachOf(p, x)
            .filter((to) => from.length > 0 || named(to) || spots.includes(to))
            .map((to) => made(B, { go: [x.at, to] })),
        );
        if (extra.length) {
          const opened = new Set(from.map((x) => x.at));
          pool = [
            ...pool.filter(
              (c) =>
                !(
                  c.next &&
                  'area' in c.next &&
                  opened.has((c.next.area.state as { from: number }).from)
                ),
            ),
            ...only(extra),
          ];
        } else if (list.length <= LARGE_GRID) return null;
      } else if (list.length <= LARGE_GRID) return null;
      const keep = shortlistAny(
        pool.map((c) => c.text),
        heard,
      );
      return keep ? keep.map((i) => pool[i]) : pool;
    }
    return null;
  },
};

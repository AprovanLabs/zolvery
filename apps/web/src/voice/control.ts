// Follows spoken commands through one match: hear, decide, count down, play.
import type {
  Json,
  MatchHost,
  MiniAction,
  MiniAnswered,
  MiniAnswering,
  MiniSession,
  Outcome,
} from 'zolvery/runtime';
import {
  type Decider,
  fixedCommand,
  nthChoice,
  pastTense,
  placesIn,
  plainWords,
  readAsk,
  strayEntry,
  VOICE_LIMITS,
  type VoiceDecision,
  type VoiceIcon,
} from 'zolvery/voice';
import {
  answered,
  areaFollow,
  areaReading,
  askedGuess,
  doubtful,
  type Guess,
  ledChoice,
  openAnswer,
  openGuesses,
} from './answers';
import type { AreaReading } from './areas';
import { type Chip, chipsFit, helpChips, optionsRow, pickChips } from './chips';
import {
  type Choice,
  choicesOf,
  directInput,
  exactChoice,
  firstTry,
  inputFor,
  inputHint,
  type Moment,
  onlyInput,
  pickChoices,
  type Step,
  situationOf,
  toldOf,
  within,
} from './choices';
import {
  cellHint,
  commandEntry,
  entryTip,
  gridChoice,
  helpList,
  localChoice,
  picksIn,
  type Reading,
  stepBeside,
  undoIn,
} from './local';
import { NOISE, noiseWatch } from './noise';
import type { Deaf, Recognizer } from './speech';
import { hideSpoken } from './unnamed';
import { placeExample } from './wording';

export type Glyph = VoiceIcon | 'x' | 'q' | 'again';

/** What the pill shows. */
export type Face =
  | { kind: 'idle'; note?: string }
  | { kind: 'paused'; why?: string; tip?: string }
  | { kind: 'hear'; heard: string; busy?: boolean }
  | {
      kind: 'go';
      label: string;
      heard: string;
      icon: Glyph;
      /** Length of the countdown, or 0 while waiting for a yes. */
      ms: number;
      held?: boolean;
      /** Why this move waits for a yes. */
      caution?: string;
      /** The one thing unclear words may have meant, on a longer countdown. */
      guess?: true;
    }
  | {
      kind: 'ask';
      title: string;
      options: string[];
      /** How the options are laid out. */
      form?: Form;
      /** Words every option starts with, said once before `parts`. */
      lead?: string;
      parts?: string[];
      chosen?: number;
    }
  | { kind: 'done'; label: string }
  | {
      kind: 'note';
      label: string;
      heard?: string;
      /** Advice under the label. */
      tip?: string;
      icon: Glyph;
      shake?: boolean;
      list?: Chip[];
      /** How many more there are than `list` holds. */
      more?: number;
      /** `some` shows as many examples as fit. */
      form?: Form | 'some';
    };

/**
 * How choices are laid out: `row` keeps to the pill's usual height, `board`
 * leaves them to the highlights on the board, and `open` grows to hold them.
 */
export type Form = 'row' | 'board' | 'open';

/** The words of a list, for reading aloud. */
export const listed = (f: { list?: Chip[]; more?: number }) =>
  [...(f.list ?? []).map((c) => c.label), ...(f.more ? [`and ${f.more} more`] : [])].join('. ');

/** The choices the pill is about, for pointing them out on the board. */
export interface Aim {
  /** One choice about to play, or several offered. */
  list: Choice[];
  ask: boolean;
  /** Outlines everything that can be picked, without numbers. */
  all?: boolean;
  /** Numbers everything that can be picked. */
  numbered?: boolean;
  /** The index of the one being played. */
  played?: number;
}

export interface Setup {
  host: MatchHost;
  game: string;
  /** Describes the match as it stands. Null when it can't be described. */
  look(): Promise<Moment | null>;
  /** Plays moves and keeps drafts, when `look` uses one. */
  session?: Pick<MiniSession, 'edits' | 'watch' | 'move' | 'news'> &
    Partial<Pick<MiniSession, 'answer'>>;
  decide: Decider;
  /** Null when commands are typed. */
  recognizer: Recognizer | null;
  /** Milliseconds before a move plays, or 0 to wait for a yes. */
  wait(): number;
  /** Milliseconds a chosen option stays marked before it plays. */
  linger?: number;
  /** Width the pill may take, in pixels. */
  wide?(): number;
  /** Whether each of these choices can be pointed out on the board. */
  points?(list: Choice[], ask: boolean): Promise<boolean>;
  /** Listens for one command at a time. */
  once(): boolean;
  again?(): void;
  /** Reads text aloud when the player asked for that. */
  say?(text: string): Promise<void>;
  /** Whether the player wants replies read aloud now. Defaults to true. */
  speaks?(): boolean;
  /** Words for when the controls belong to the app around its games. */
  words?: { miss: string; moved: string; say: string; none: string };
  /** Reads commands for the app around the match, on the device. */
  outside?(heard: string): Outside | null;
  /** Whether a failure ends voice control for now. */
  over(e: unknown): boolean;
  explain(e: unknown): string;
}

/** A command for the app around a match. */
export type Outside = { go: Choice } | { ask: Choice[] } | { say: string };

const GAME = {
  miss: "That move isn't available",
  moved: 'The game moved on',
  say: 'Say a move',
  none: 'Make this move by hand',
};

const DEAF: Record<Deaf, string> = {
  blocked: 'Allow the microphone to use voice',
  none: "Speech recognition isn't available",
  offline: "Speech recognition can't connect",
  failed: 'Listening stopped',
};
const SHOW = 1800;
const HELP = 8000;
const IDLE = 3 * 60_000;
/** How long speech holds a countdown after the latest words. */
const HOLD = 4000;
/** How many times the usual countdown a guess waits. */
const GUESS = 2;
const NOISY = 'Lots of background talk';
const NOISY_TIP = 'Tap to talk helps in a noisy room';
/** Most things listed when picking begins. */
const LISTED = 12;
/** Most that one row may hold, as a hand of cards. */
const HAND = 14;
const AGAIN = /^(play again|again|new game|another (game|one)|one more( game)?|rematch|restart)$/;

/** Shows how to enter a word that is also a command. */
const tipChip = (c: Choice): Chip => ({ label: entryTip(c), text: entryTip(c) });

/** Puts a label as a question. */
export const wondered = (label: string) => `${label.replace(/[.!?:]+$/, '')}?`;

/** Asks aloud whether to play a move that waits for a yes. */
export const question = (label: string, caution?: string) =>
  `${label}? ${caution ? `${caution.replace(/[.!?]+$/, '')}. ` : ''}Say yes or cancel.`;

type Along = { at: Step; seq: number; aim?: Aim };

export function createControl(s: Setup) {
  const words = s.words ?? GAME;
  let face: Face = { kind: 'paused' };
  const watchers = new Set<() => void>();
  let stop: (() => void) | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let doze: ReturnType<typeof setTimeout> | undefined;
  /** Bumped whenever what is under way no longer counts. */
  let turn = 0;
  let asking: AbortController | null = null;
  /** `until` ends the time other speech may hold the countdown. */
  let pending: {
    c: Choice;
    seq: number;
    heard: string;
    ms: number;
    guess?: true;
    until?: number;
  } | null = null;
  let offered: {
    list: Choice[];
    seq: number;
    title: string;
    heard: string;
    icon?: VoiceIcon;
    form: Form;
    lead?: string;
    parts?: string[];
  } | null = null;
  /** `aim` outlines the cell that a step asks about. */
  let step: Along | null = null;
  let playing = false;
  let seen: { seq: number; m: Promise<Moment | null> } | null = null;
  let spoke = 0;
  let hints: string[] = [];
  let aim: Aim | null = null;
  const noise = noiseWatch(s.game);
  /** Whether other talk may be reaching the microphone. */
  const open = () => !!s.recognizer && !s.once();
  const noisy = () => open() && noise.noisy();
  /**
   * Set while words heard over a waiting move or question are weighed. What
   * waits stays unless they name a move. Holds the step to go back to.
   */
  let kept: { step: Along | null; m?: Moment } | null = null;
  let chain = 0;

  const show = (f: Face) => {
    if (closed) return;
    face = f;
    for (const w of watchers) w();
  };
  // Each edit of a draft makes a new moment, as each move does.
  const seq = () => s.host.get().seq * 1e6 + (s.session?.edits() ?? 0);

  const look = () => {
    const now = seq();
    if (seen?.seq !== now) {
      const m = s.look().catch(() => null);
      seen = { seq: now, m };
      void m.then((x) => {
        if (x?.seen.actions.length) hints = choicesOf(x).map((c) => c.label);
        if (x && noise.noisy()) noise.learn(x);
      });
    }
    return seen.m;
  };

  const forget = () => {
    turn++;
    clearTimeout(timer);
    asking?.abort();
    asking = null;
    pending = null;
    offered = null;
    aim = null;
    kept = null;
  };

  const speaks = () => (s.speaks?.() === false ? undefined : s.say);

  let talking = false;
  const listening = () => !!stop || talking || !s.recognizer;

  async function rest() {
    if (closed || pending || offered || playing || asking) return;
    if (!listening()) return show({ kind: 'paused' });
    const o = s.host.get();
    const mine = turn;
    let note: string | undefined;
    if (o.result) note = s.again ? 'Say “play again”' : 'Game over';
    else if (o.me === null || !o.turn.includes(o.me)) note = 'Waiting for your turn';
    else if (step && 'ask' in step.at) note = inputHint(step.at.ask);
    else if (step && 'area' in step.at) note = step.at.area.hint;
    else if (step && 'cell' in step.at) note = cellHint(step.at.cell, step.at.among);
    else if (step && 'pick' in step.at)
      note = `${step.at.pick.label}: ${step.at.picked.length} chosen`;
    else {
      const m = await look();
      if (mine !== turn || closed || pending || offered || playing || asking) return;
      if (face.kind === 'hear' && !face.busy) return;
      if (!m || (!m.own && !m.seen.actions.some((a) => a.kind !== 'open'))) note = words.none;
      else {
        const a = onlyInput(m) ?? openAnswer(m);
        if (a) note = inputHint(a);
        else if (noisy()) note = 'Listening for moves';
      }
    }
    if (step?.aim && listening() && !o.result) aim = step.aim;
    show(listening() ? { kind: 'idle', note } : { kind: 'paused' });
  }

  const after = (ms: number, fn: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };

  const hush = () => {
    talking = false;
    clearTimeout(doze);
    stop?.();
    stop = null;
  };

  /** Says something aloud with the microphone off, so it isn't heard back. */
  const aloud = async (text: string) => {
    const say = speaks();
    if (!say || !text) return;
    const was = !!stop || talking;
    const n = ++spoke;
    hush();
    talking = was;
    await say(text);
    if (n !== spoke) return;
    talking = false;
    if (was && !closed) wake(true);
  };

  const settle = () => {
    if (s.once() && !pending && !offered && !step) hush();
  };

  const note = (label: string, more: Partial<Extract<Face, { kind: 'note' }>> = {}, ms = SHOW) => {
    if (kept) return keep();
    show({ kind: 'note', label, icon: 'x', ...more });
    settle();
    void aloud(
      more.list ? `${label}. ${listed(more)}` : more.tip ? `${label}. ${more.tip}.` : label,
    );
    after(ms, () => {
      aim = step?.aim && listening() ? step.aim : null;
      void rest();
    });
  };
  const wide = () => s.wide?.() ?? 360;

  /** The layout for choices too long for one row. Null when overtaken meanwhile. */
  async function roomy(list: Choice[], ask: boolean): Promise<Form | null> {
    if (!s.points || list.length > LISTED) return 'open';
    const mine = turn;
    const ctl = new AbortController();
    asking = ctl;
    const found = await s.points(list, ask).catch(() => false);
    if (mine !== turn || closed) return null;
    asking = null;
    return found ? 'board' : 'open';
  }

  /** Offers the things that can be picked. */
  async function offerPicks(label: string, all: Choice[], icon: Glyph, ms: number) {
    const whole = all.length <= HAND ? pickChips(all) : null;
    const fits = !!whole && chipsFit(whole, wide());
    const some = fits ? all : all.slice(0, LISTED);
    const list = fits ? whole! : pickChips(some);
    const more = all.length - some.length;
    const form: Form | null = fits ? 'row' : await roomy(all, false);
    if (!form) return;
    if (form === 'board') aim = { list: some, ask: false, all: true };
    note(label, { icon, list, form, ...(more ? { more } : {}) }, ms);
  }
  const miss = (heard: string) => note(words.miss, { heard, shake: true });

  /** Lets words pass without an answer. */
  function ignore() {
    if (kept) return keep();
    if (face.kind !== 'hear') return;
    face = { kind: 'idle' };
    void rest();
  }

  /** Counts words that chose nothing. True when that made the room noisy and said so. */
  function strayed(half = false): boolean {
    if (!open() || !noise.stray(half)) return false;
    stir();
    if (kept) return false;
    note(NOISY, { tip: NOISY_TIP, icon: 'q' }, 5000);
    return true;
  }

  function wake(again = false) {
    if (!s.recognizer || stop || closed) return;
    let gone = false;
    const end = s.recognizer.listen(
      {
        partial,
        final: (t) => void hear(t),
        stopped(why) {
          gone = true;
          stop = null;
          clearTimeout(doze);
          forget();
          show({ kind: 'paused', why: DEAF[why] });
        },
      },
      hints,
    );
    if (gone) return;
    stop = end;
    stir(again);
  }
  let stirred = 0;
  /** Puts off the pause after a quiet while. `again` keeps the time already counted. */
  const stir = (again = false) => {
    clearTimeout(doze);
    if (!again || !noisy()) stirred = Date.now();
    if (stop)
      doze = setTimeout(
        () => {
          forget();
          hush();
          show({ kind: 'paused', why: 'Paused after a quiet while' });
        },
        Math.max(0, stirred + IDLE - Date.now()),
      );
  };

  function count() {
    const p = pending;
    if (!p) return;
    show(pendingFace());
    if (p.ms) after(p.ms, () => void play(p.c, p.seq, p.guess ? p.heard : ''));
  }

  /** Holds the countdown. Other talk in the room can hold one countdown only so long. */
  function hold() {
    const p = pending;
    if (!p?.ms) return;
    let ms = HOLD;
    if (open()) {
      p.until ??= Date.now() + NOISE.hold;
      ms = p.until - Date.now();
      if (ms <= 0) return;
    }
    if (!(face.kind === 'go' && face.held)) show({ ...pendingFace(), held: true });
    after(ms, count);
  }

  /** Goes on with what was waiting. */
  function keep() {
    if (!kept) return;
    step = kept.step;
    kept = null;
    if (pending && face.kind === 'go' && face.held && !talking) count();
  }

  function partial(text: string) {
    if (closed || playing) return;
    if (!noisy()) stir();
    if (pending) {
      // Speaking holds the countdown, so "cancel" has time to arrive.
      return hold();
    }
    if (offered || asking) return;
    if (noisy()) {
      const o = s.host.get();
      if (o.result || o.me === null || !o.turn.includes(o.me)) return;
      if (!(face.kind === 'hear' || noise.mentions(text))) return;
    }
    turn++;
    show({ kind: 'hear', heard: text });
    after(5000, () => {
      face = { kind: 'idle' };
      void rest();
    });
  }
  const pendingFace = (): Extract<Face, { kind: 'go' }> => ({
    kind: 'go',
    label: pending!.c.label,
    heard: pending!.heard,
    icon: pending!.c.icon,
    ms: pending!.ms,
    ...(pending!.c.caution ? { caution: pending!.c.caution } : {}),
    ...(pending!.guess ? { guess: true as const } : {}),
  });

  /** The player was heard, so the room is taken as quiet again. */
  const understood = () => {
    const was = noise.noisy();
    noise.calm();
    if (was) stir();
  };

  async function play(c: Choice, at: number, heard = '', which = 0) {
    const was = aim;
    forget();
    understood();
    if (at !== seq() && !c.run) return note(words.moved, { heard });
    if (c.next) {
      step = { at: c.next, seq: at };
      const m = await look();
      if (!m) return note('Make this move by hand', { heard });
      if ('cell' in c.next) {
        if (c.touch) aim = step.aim = { list: [c], ask: false };
        return note(cellHint(c.next.cell, c.next.among), { icon: 'q' }, 4000);
      }
      if ('ask' in c.next && c.next.ask.answer) {
        const a = c.next.ask;
        // The model may have chosen this for words that already hold a number.
        const kind = a.answer!.kind;
        const g =
          (kind === 'number' || kind === 'span') && !exactChoice([c], heard)
            ? askedGuess(m, a, heard)
            : null;
        if (g && (await answer([g], m, at, heard, true))) return;
        return note(inputHint(a), { icon: c.icon }, 2500);
      }
      if ('ask' in c.next) {
        const given = inputFor(m, c.next.ask, heard);
        if (given) return propose(given, at, heard);
        return note(inputHint(c.next.ask), { icon: c.icon }, 2500);
      }
      if ('area' in c.next) {
        const { hint, among } = c.next.area;
        if (c.touch?.targets.length) aim = step.aim = { list: [c], ask: false };
        if (c.next.area.numbered) aim = step.aim = { list: among, ask: true, numbered: true };
        if (!among.length || c.next.area.quiet) return note(hint, { icon: c.icon }, 4000);
        const some = among.slice(0, LISTED);
        const more = among.length - some.length;
        const chips = helpChips(some);
        const form: Form | null = chipsFit(chips, wide()) ? 'row' : await roomy(among, false);
        if (!form) return;
        if (form === 'board') aim = step.aim = { list: among, ask: false, all: true };
        return note(
          hint,
          { icon: c.icon, list: chips, form, ...(more ? { more } : {}) },
          Math.max(4000, some.length * 700),
        );
      }
      const { pick, picked } = c.next;
      const given =
        picked.length || fixedCommand(heard) || nthChoice(heard, 3) >= 0
          ? null
          : picksIn(m, pick, picked, heard);
      if (given) return propose(given, at, heard);
      if (picked.length >= (pick.max ?? 1)) {
        const all = pickChoices(m, pick, picked)[0];
        if (all) return propose(all, at, heard);
      }
      if (picked.length) return note(pastTense(c.label), { icon: c.icon }, 1200);
      const all = pickChoices(m, pick, picked).filter((x) => x.next);
      const eg =
        pick.min === pick.max
          ? placeExample(
              all.map((x) => x.label),
              pick.max ?? 0,
            )
          : null;
      if (eg)
        return note(
          `Choose ${pick.max}`,
          { icon: c.icon, list: [{ label: eg, text: eg }], form: 'some' },
          5000,
        );
      return offerPicks(
        `Choose ${pick.min === pick.max ? pick.max : `up to ${pick.max}`}`,
        all,
        c.icon,
        Math.max(4000, Math.min(LISTED, all.length) * 700),
      );
    }
    step = null;
    playing = true;
    const mine = turn;
    if (was) {
      aim = { ...was, played: which };
      for (const w of watchers) w();
    }
    let out: Outcome;
    try {
      out = await (c.run ? c.run() : (s.session ?? s.host).move(c.move!));
    } catch (e) {
      out = { ok: false, reason: s.explain(e) };
    }
    const news =
      !out.ok || !s.session || c.run
        ? undefined
        : c.move![0] === 'check'
          ? await look().then(() => s.session!.news())
          : s.session.news();
    playing = false;
    // The played aim stays until the next one, so a quick move still shows its landing.
    if (mine === turn && !out.ok) aim = null;
    if (closed || mine !== turn) return;
    if (!out.ok) return note(out.reason || words.miss, { shake: true }, 2600);
    if (c.enters) {
      const next = seq();
      const m = await look();
      if (closed || mine !== turn) return;
      const a = m?.seen.actions.find((x) => x.kind === 'enter');
      const given = m && a ? inputFor(m, a, `enter ${c.enters}`) : null;
      if (given) return propose(given, next, heard);
      if (a) return note(inputHint(a), { heard, icon: a.icon, shake: true }, 2600);
    }
    if (c.afterward && chain < 4) {
      chain++;
      try {
        aim = null;
        await hear(c.afterward);
      } finally {
        chain--;
      }
      return;
    }
    const label = news ?? pastTense(c.label);
    show({ kind: 'done', label });
    settle();
    void aloud(label);
    after(news ? SHOW * 2 : SHOW, () => void rest());
  }

  function propose(c: Choice, at: number, heard: string, sure = false, which = 0) {
    if (sure && !c.caution) return void play(c, at, heard, which);
    forget();
    understood();
    // A step toward a move can be taken back, so it goes at once. The move
    // it completes asks for itself.
    if (c.next || (c.quick && !c.caution)) return void play(c, at, heard);
    holdUp({ c, seq: at, heard, ms: c.caution ? 0 : s.wait() });
  }

  /** Shows a move that waits for its countdown or for a yes. */
  function holdUp(p: NonNullable<typeof pending>) {
    const { c, ms } = p;
    pending = p;
    aim = { list: [c], ask: false };
    if (speaks()) {
      show({ ...pendingFace(), held: !!ms });
      const said = !ms ? question(c.label, c.caution) : p.guess ? wondered(c.label) : c.label;
      void aloud(said).then(() => {
        if (pending === p) count();
      });
    } else count();
  }

  /** Whether words take up a guess, as they would the only option offered. */
  const accepts = (c: Choice, heard: string) =>
    nthChoice(heard, 1) === 0 || !!exactChoice([c], heard);

  const askFace = (q: NonNullable<typeof offered>): Extract<Face, { kind: 'ask' }> => ({
    kind: 'ask',
    title: q.title,
    options: q.list.map((c) => c.label),
    form: q.form,
    ...(q.lead ? { lead: q.lead, parts: q.parts } : {}),
  });

  /** Takes an entry, asking first when it could be stray talk. */
  function enter(c: Choice, at: number, heard: string) {
    const a = c.touch?.a;
    const number = a?.kind === 'range' || !!a?.keys?.every((k) => /^\d$/.test(k));
    if (noisy() && a && strayEntry(heard, number, a.label)) return void offer([c], at, heard);
    propose(c, at, heard);
  }

  /** `idle` marks a fixed word that has nothing else to do here. */
  async function offer(list: Choice[], at: number, heard: string, icon?: VoiceIcon, idle = false) {
    // A doubtful reading replaces what waits only when it sounds meant for the game.
    if (kept && (noisy() || !noise.mentions(heard, kept.m))) return keep();
    if (noisy() && noise.mentions(heard)) stir();
    forget();
    // One guess goes ahead after a longer wait. In a noisy room it waits for an answer.
    if (list.length === 1 && s.wait() && !idle && !noisy()) {
      if (at !== seq() && !list[0].run) return note(words.moved, { heard });
      const c = withIcon(list[0], icon);
      if (c.caution) return propose(c, at, heard);
      return holdUp({ c, seq: at, heard, ms: s.wait() * GUESS, guess: true });
    }
    const title = list.length === 1 ? 'Did you mean this?' : 'Which one?';
    const row = optionsRow(
      list.map((c) => c.label),
      wide(),
    );
    const form: Form | null = row ? 'row' : list.length > 1 ? await roomy(list, true) : 'open';
    if (!form) return;
    if (at !== seq()) return note(words.moved, { heard });
    offered = { list, seq: at, title, heard, icon, form, ...(row?.lead ? row : {}) };
    aim = { list, ask: true };
    show(askFace(offered));
    void aloud(
      list.length === 1
        ? `${list[0].label}? Say yes or cancel.`
        : `${title} ${list.map((c, i) => `${i + 1}, ${c.label}.`).join(' ')}`,
    );
  }

  function act(r: Reading, at: number, heard: string) {
    if ('go' in r && r.go.touch?.a.kind === 'enter' && !r.go.enters) enter(r.go, at, heard);
    else if ('go' in r) propose(r.go, at, heard);
    else if ('ask' in r) void offer(r.ask, at, heard);
    else miss(heard);
  }

  /** Works out what a value becomes. Null when overtaken meanwhile. */
  async function resolve(a: MiniAction, value: Json, heard: string): Promise<MiniAnswering | null> {
    if (!s.session?.answer) return { ok: false, reason: 'Make this move by hand' };
    const mine = turn;
    asking = new AbortController();
    if (a.answer?.resolves && !offered && !kept) show({ kind: 'hear', heard, busy: true });
    let out: MiniAnswering;
    try {
      out = await s.session.answer(a, value);
    } catch {
      out = { ok: false, reason: "That move isn't available" };
    }
    if (mine !== turn || closed) return null;
    asking = null;
    if (face.kind === 'hear' && face.busy) face = { kind: 'hear', heard };
    return out;
  }

  /**
   * Takes the first guess that leads somewhere. False when none did and the
   * words may mean something else. `refused` hears why a guess failed.
   */
  async function answer(
    guesses: Guess[],
    m: Moment,
    at: number,
    heard: string,
    asked: boolean,
    refused?: (why: string) => void,
  ): Promise<boolean> {
    for (const g of guesses) {
      const found: MiniAnswered[] = [];
      let why = '';
      for (const v of g.values) {
        const out = await resolve(g.a, v, heard);
        if (!out) return true;
        if (at !== seq()) {
          note(words.moved, { heard });
          return true;
        }
        if (out.ok) found.push(...out.results);
        else why ||= out.reason;
      }
      if (!found.length) {
        if (!why) continue;
        if (!asked && !g.meant && refused) {
          refused(why);
          continue;
        }
        note(why, { heard, icon: g.a.icon, shake: true }, 2600);
        return true;
      }
      const list = hideSpoken(answered(m, g.a, found), m, s.host.get());
      const kind = g.a.answer!.kind;
      const number = kind === 'number' || kind === 'span';
      if (list.length > 1) void offer(list, at, heard);
      else if (
        !asked &&
        (doubtful(g, heard) || (noisy() && !g.meant && strayEntry(heard, number, g.a.label)))
      )
        void offer(list, at, heard);
      else propose(list[0], at, heard);
      return true;
    }
    return false;
  }

  async function heed(r: AreaReading, m: Moment, at: number, heard: string) {
    if ('say' in r) return note(r.say, { heard, icon: 'q' }, 3000);
    if ('pass' in r) {
      if (!open()) return miss(heard);
      if (!strayed()) ignore();
      return;
    }
    if ('answer' in r) {
      const g = { a: r.answer, values: [r.value], meant: true };
      if (!(await answer([g], m, at, heard, true))) miss(heard);
      return;
    }
    act(r, at, heard);
  }

  const withIcon = (c: Choice, icon?: VoiceIcon): Choice => (icon ? { ...c, icon } : c);

  /** Takes option `i` of those offered, after showing which it was. */
  function take(i: number, icon?: VoiceIcon) {
    const q = offered;
    if (!q?.list[i] || (face.kind === 'ask' && face.chosen !== undefined)) return;
    if (kept) {
      // An answer by hand outranks words still being weighed.
      keep();
      turn++;
      asking?.abort();
      asking = null;
    }
    const c = withIcon(q.list[i], icon ?? q.icon);
    if (c.caution || !s.linger || !c.move) return propose(c, q.seq, q.heard, true, i);
    show({ ...askFace(q), chosen: i });
    after(s.linger, () => propose(c, q.seq, q.heard, true, i));
  }

  async function decide(
    heard: string,
    m: Moment,
    all: Choice[],
  ): Promise<{
    d: VoiceDecision;
    list: Choice[];
  } | null> {
    const o = s.host.get();
    const told = toldOf(
      m,
      heard,
      (o.seats ?? []).map((x) => x.name),
      o.me,
    );
    let list = within(all, told, m);
    const askOf = (l: Choice[]) =>
      readAsk({
        heard: told,
        game: s.game,
        situation: situationOf(m),
        choices: l.map((c) => c.text),
      });
    const ask = askOf(list);
    if (!ask) return { d: { kind: 'miss' }, list };
    const few = firstTry(all, told, m);
    const first = few && askOf(few);
    const mine = turn;
    const ctl = new AbortController();
    asking = ctl;
    if (!offered && !kept && !(noisy() && !noise.mentions(heard, m)))
      show({ kind: 'hear', heard, busy: true });
    try {
      let d = await s.decide(first ?? ask, ctl.signal);
      if (mine !== turn || closed) return null;
      if (few && first) {
        if (d.kind !== 'miss') list = few;
        // The few may have left out what was meant.
        else {
          d = await s.decide(ask, ctl.signal);
          if (mine !== turn || closed) return null;
        }
      }
      asking = null;
      return { d, list };
    } catch (e) {
      if (mine !== turn || closed) return null;
      if (kept && !s.over(e)) {
        asking = null;
        keep();
        return null;
      }
      forget();
      if (s.over(e)) {
        hush();
        show({ kind: 'paused', why: s.explain(e) });
      } else note(s.explain(e), {}, 2600);
      return null;
    }
  }

  async function hear(raw: string) {
    const heard = raw.trim().slice(0, VOICE_LIMITS.heard);
    if (closed || !plainWords(heard)) return;
    const cmd = fixedCommand(heard);
    if (cmd || !noisy()) stir();
    if (cmd === 'pause') {
      const idle = !pending && !offered && !asking && !playing && !step;
      forget();
      step = null;
      hush();
      show({ kind: 'paused' });
      if (!idle || plainWords(heard).includes(' ')) return;
      const mine = turn;
      const m = await look();
      const word = m && mine === turn ? commandEntry(m, heard) : null;
      if (word) show({ kind: 'paused', tip: `To enter it, say “${entryTip(word).toLowerCase()}”` });
      return;
    }
    if (playing) return;
    // Words still being weighed give way to a plain answer and outlast other talk.
    if (kept) {
      const plain =
        cmd ||
        (offered && nthChoice(heard, offered.list.length) >= 0) ||
        (pending?.guess && accepts(pending.c, heard)) ||
        (kept.m && exactChoice(choicesOf(kept.m), heard));
      if (!plain) return;
      keep();
      turn++;
      asking?.abort();
      asking = null;
    }
    const keeps = open() && cmd !== 'help';
    let weighed = false;
    const weigh = (m?: Moment) => {
      kept = { step, m };
      hold();
    };

    if (pending) {
      const p = pending;
      if (cmd === 'cancel' || cmd === 'undo') {
        forget();
        step = null;
        return note('Cancelled', { heard });
      }
      if (cmd === 'confirm' || (p.guess && accepts(p.c, heard)))
        return void play(p.c, p.seq, p.heard);
      // Anything else may replace the move that was waiting.
      if (keeps) weigh();
      else forget();
    } else if (offered) {
      const q = offered;
      if (face.kind === 'ask' && face.chosen !== undefined) return;
      if (cmd === 'cancel') {
        forget();
        return note('Cancelled', { heard });
      }
      const n = cmd === 'confirm' && q.list.length === 1 ? 0 : nthChoice(heard, q.list.length);
      if (n >= 0) return take(n);
      const m = await look();
      if (offered !== q || !m || kept) return;
      const hit = exactChoice(q.list, heard);
      if (hit) return take(q.list.indexOf(hit));
      const g = q.list.length > 1 ? gridChoice(q.list, heard) : null;
      if (g && 'go' in g && q.list.includes(g.go)) return take(q.list.indexOf(g.go));
      if (noisy() && !cmd && !noise.mentions(heard, m) && !noise.passes()) return;
      if (keeps) weigh(m);
      if (q.list.length > 1) {
        const r = await decide(heard, m, q.list);
        if (!r) return;
        if (r.d.kind === 'go') {
          const c = r.list[r.d.pick];
          return take(q.list.indexOf(c), r.d.icon);
        }
        if (kept && r.d.kind === 'miss' && r.d.aside && !noise.mentions(heard, m)) {
          strayed();
          return keep();
        }
      }
      if (!kept) forget();
      weighed = true;
    } else if (cmd === 'cancel' && (asking || step)) {
      forget();
      step = null;
      return note('Cancelled', { heard });
    }
    if (asking) return;

    const o = s.host.get();
    if (!kept) forget();
    if (s.outside && !step && cmd !== 'help' && cmd !== 'confirm' && cmd !== 'cancel') {
      const waiting = !!o.result || o.me === null || !o.turn.includes(o.me);
      const mine = turn;
      const m = waiting ? null : await look();
      if (mine !== turn || closed) return;
      // The game's own moves come first, and "go back" stays its undo.
      const own = !waiting && (cmd === 'undo' || (m && exactChoice(choicesOf(m), heard)));
      const out =
        own || (s.again && o.result && AGAIN.test(plainWords(heard))) ? null : s.outside(heard);
      if (out) {
        if ('say' in out) return note(out.say, { heard, icon: 'q' }, 3000);
        return act(out, seq(), heard);
      }
    }
    if (o.result) {
      if (s.again && AGAIN.test(plainWords(heard))) {
        show({ kind: 'done', label: 'New game' });
        return s.again();
      }
      if (noisy() && !cmd) return ignore();
      return note(s.again ? 'Say “play again”' : 'The game is over', { heard, icon: 'again' });
    }
    if (o.me === null || !o.turn.includes(o.me))
      return noisy() && !cmd ? ignore() : note("It's not your turn", { heard });

    const at = seq();
    const mine = turn;
    const m = await look();
    if (mine !== turn || closed) return;
    if (at !== seq()) return note(words.moved, { heard });
    if (!m) return note(words.none, { heard });
    if (kept) kept.m = m;
    if (step && step.seq !== at) step = null;

    /** Answers words that fit no entry. */
    const unfit = (a: MiniAction, ms?: number) => {
      if (!cmd && noisy()) return ignore();
      if (!cmd && plainWords(heard).split(' ').length > 2 && strayed()) return;
      note(inputHint(a), { heard, icon: a.icon, shake: true }, ms);
    };

    if (step && 'ask' in step.at && step.at.ask.answer) {
      const a = step.at.ask;
      if (cmd === 'help') return note(inputHint(a), { icon: 'q' }, 3000);
      const g = cmd ? null : askedGuess(m, a, heard);
      if (g && (await answer([g], m, at, heard, true))) return;
      return unfit(a, 2600);
    }
    if (step && 'area' in step.at) {
      const here = step.at.area;
      if (cmd === 'help')
        return here.among.length
          ? note(
              here.hint,
              { icon: 'q', list: helpChips(here.among.slice(0, 6)), form: 'some' },
              HELP,
            )
          : note(here.hint, { icon: 'q' }, 3000);
      if (cmd === 'undo') {
        step = null;
        return note('Cancelled', { heard });
      }
      const r = cmd ? null : areaFollow(here, m, heard);
      if (r) return heed(r, m, at, heard);
      const hit = exactChoice(here.among, heard);
      if (hit) return propose(hit, at, heard);
      if (!cmd && here.among.length) {
        const g = gridChoice(here.among, heard);
        if (g && !('miss' in g)) return act(g, at, heard);
        if (!exactChoice(choicesOf(m), heard)) {
          const d = await decide(heard, m, here.among);
          if (!d) return;
          if (at !== seq()) return note(words.moved, { heard });
          if (d.d.kind === 'go') return propose(withIcon(d.list[d.d.pick], d.d.icon), at, heard);
          if (d.d.kind === 'ask')
            return void offer(
              d.d.options.map((i) => d.list[i]),
              at,
              heard,
              d.d.icon,
            );
        }
      }
      if (!cmd && noisy() && !noise.mentions(heard, m)) return ignore();
      if (here.alone && !cmd) return miss(heard);
      step = null;
    }
    if (step && 'ask' in step.at) {
      const a = step.at.ask;
      const c = inputFor(m, a, heard);
      return c ? enter(c, at, heard) : unfit(a);
    }
    if (step && 'cell' in step.at) {
      const { cell, among } = step.at;
      if (cmd === 'help')
        return note(
          'You can say',
          { icon: 'q', list: helpChips(among.slice(0, 6)), form: 'some' },
          HELP,
        );
      const r = cmd || placesIn(heard).places.length ? null : gridChoice(among, heard, cell);
      if (r) return act(r, at, heard);
      if (!cmd && noisy() && !noise.mentions(heard, m)) return ignore();
      // Anything else is a command of its own.
      step = null;
    }
    const list =
      step && 'pick' in step.at ? pickChoices(m, step.at.pick, step.at.picked) : choicesOf(m);
    // A fixed word such as "stop" may be the word to enter.
    const word = cmd && !step ? commandEntry(m, heard) : null;
    if (cmd === 'help') {
      const a = onlyInput(m);
      if (a)
        return word
          ? note(inputHint(a), { icon: 'q', list: [tipChip(word)], form: 'some' }, HELP)
          : note(inputHint(a), { icon: 'q' }, 3000);
      if (!list.length && !m.own) return note(words.none);
      if (step) {
        const left = list.filter((c) => c.next);
        if (left.length) return offerPicks('You can say', left, 'q', HELP);
      }
      const { some, more } = helpList(m, list);
      const chips = [...(word ? [tipChip(word)] : []), ...helpChips(some)];
      return note(
        'You can say',
        { icon: 'q', list: chips, form: 'some', ...(more ? { more } : {}) },
        HELP,
      );
    }
    if (!step && (m.own || (!cmd && !exactChoice(list, heard)))) {
      const r = areaReading(cmd ? 'fixed' : 'read', m, list, heard);
      if (r) return heed(r, m, at, heard);
    }
    if (!step) {
      const c = directInput(m, heard);
      if (c) return enter(c, at, heard);
      const a = onlyInput(m);
      if (a && word) return void offer([word], at, heard, undefined, true);
      if (a) return cmd === 'cancel' ? note('Nothing to cancel', { heard }) : unfit(a, 2600);
    }
    if (!list.length && !m.own) return note(words.none, { heard });

    const hit = m.own
      ? null
      : (exactChoice(list, heard) ??
        (cmd
          ? null
          : step && 'pick' in step.at
            ? picksIn(m, step.at.pick, step.at.picked, heard)
            : null));
    if (hit) return propose(hit, at, heard);
    if (!cmd && !step) {
      const r = m.own ? null : localChoice(m, list, heard);
      if (r) return act(r, at, heard);
      const led = ledChoice(m, list, heard);
      if (led) return propose(led, at, heard);
    }
    if (cmd === 'confirm' && step && 'pick' in step.at && list[0].move)
      return propose(list[0], at, heard);
    // "Cancel" and "yes" never reach the model. A game's own use of one, such as
    // "stop" for banking, is asked about here.
    if ((cmd === 'cancel' || cmd === 'confirm') && !step) {
      const meant = list.filter((c) => c.names.includes(plainWords(heard)));
      if (meant.length)
        return void offer(meant.slice(0, VOICE_LIMITS.options), at, heard, undefined, true);
    }
    let why = '';
    if (!cmd && !step) {
      const guesses = openGuesses(m, heard);
      if (guesses.length) {
        const took = await answer(guesses, m, at, heard, false, (w) => {
          why ||= w;
        });
        if (took) return;
      }
      const r = areaReading('fallback', m, list, heard);
      if (r) return heed(r, m, at, heard);
      if (why) {
        if (noisy()) return ignore();
        return note(why, { heard, shake: true }, 2600);
      }
    }
    let from = list;
    // An answer that takes any words has already passed on these.
    const waiting = !cmd && !step ? openAnswer(m) : null;
    if (waiting) {
      from = list.filter((c) => {
        const x = c.next && 'ask' in c.next ? c.next.ask.answer : undefined;
        return x?.open !== 'always' || x.kind === 'custom';
      });
      if (!from.length) return unfit(waiting, 2600);
    }
    if (cmd) {
      if (word && cmd !== 'undo') return void offer([word], at, heard, undefined, true);
      if (cmd === 'cancel') return note('Nothing to cancel', { heard });
      if (cmd === 'confirm') return note(words.say, { heard, icon: 'q' });
      if (cmd === 'undo') {
        if (step && 'pick' in step.at && step.at.picked.length) {
          step = { at: { pick: step.at.pick, picked: step.at.picked.slice(0, -1) }, seq: at };
          return note('Took back the last pick', { icon: 'undo' });
        }
        // Only "undo" may reach the model, and only to choose among ways back.
        const back = step ? null : stepBeside(m, list, heard);
        if (back) return propose(back, at, heard);
        from = step ? [] : undoIn(m, list);
        if (from.length === 1) return propose(from[0], at, heard);
        if (!from.length && word) return void offer([word], at, heard, undefined, true);
        if (!from.length) return note("That can't be undone", { heard, icon: 'undo' });
      }
    }

    if (m.own && !within(from, heard, m).length) return heed({ pass: true }, m, at, heard);
    const off = open() && !cmd && !noise.mentions(heard, m);
    if (off && !weighed && !noise.passes()) return ignore();
    const r = await decide(heard, m, from);
    if (!r) return;
    if (at !== seq()) return note(words.moved, { heard });
    const { d } = r;
    if (d.kind === 'go') propose(withIcon(r.list[d.pick], d.icon), at, heard);
    else if (d.kind === 'ask' && off && noisy()) ignore();
    else if (d.kind === 'ask')
      void offer(
        d.options.map((i) => r.list[i]),
        at,
        heard,
        d.icon,
      );
    else if (cmd === 'undo') note("That can't be undone", { heard, icon: 'undo' });
    else if (noisy()) ignore();
    else if (!(open() && d.aside && strayed(!off))) {
      const a = step ? null : openAnswer(m);
      if (off && d.aside) ignore();
      else if (a) unfit(a, 2600);
      else miss(heard);
    }
  }

  let last = seq();
  const movers = new Set<() => void>();
  const follow = () => {
    const now = seq();
    if (now === last) return;
    last = now;
    for (const w of movers) w();
    if (step?.aim && aim === step.aim) {
      aim = null;
      for (const w of watchers) w();
    }
    step = null;
    if (playing) return;
    if (pending || offered || asking) forget();
    else if (face.kind !== 'idle') return;
    void rest();
  };
  const unfollow = s.host.subscribe(follow);
  const unwatch = s.session?.watch(follow);
  const off = () => {
    unfollow();
    unwatch?.();
  };

  return {
    get: () => face,
    aim: () => aim,
    /** The match as it stands, or null once it is over. */
    moment: () => (closed || s.host.get().result ? Promise.resolve(null) : look()),
    /** Hears whenever the match moves on. */
    onMove(fn: () => void) {
      movers.add(fn);
      return () => void movers.delete(fn);
    },
    subscribe(fn: () => void) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    start() {
      forget();
      noise.calm();
      wake();
      if (listening()) void rest();
    },
    pause() {
      spoke++;
      forget();
      if (s.say) globalThis.speechSynthesis?.cancel();
      hush();
      show({ kind: 'paused' });
    },
    /** Whether a command, question, or step is under way. */
    busy: () => !!(pending || offered || asking || playing || step),
    /** Whether the microphone is open, or closed only while a reply is read aloud. */
    listening: () => !!stop || talking,
    /** Takes a typed command. */
    hear: (text: string) => void hear(text),
    confirm() {
      if (pending) void play(pending.c, pending.seq, pending.heard);
    },
    cancel() {
      forget();
      step = null;
      note('Cancelled');
    },
    choose(i: number) {
      take(i);
    },
    close() {
      forget();
      hush();
      off();
      closed = true;
      watchers.clear();
      movers.clear();
      if (s.say) globalThis.speechSynthesis?.cancel();
    },
  };
}
export type Control = ReturnType<typeof createControl>;

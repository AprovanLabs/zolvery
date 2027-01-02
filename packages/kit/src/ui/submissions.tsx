// Pieces for rounds where everyone submits at once and entries are revealed together.
import {
  type ClipboardEvent,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Outcome, Seat } from '../api';
import { countWords, type EndedLine, longestText, type TextLimits } from '../play/submissions';
import { RECAP } from '../runtime/drafts';
import { MatchContext } from '../view/context';
import { draftTurn, dropDraft, keptDraft, tellRecap, watchDrafts } from '../view/drafts';
import { lag, sound } from '../view/sound';
import { Button, cx, vars } from './base';
import type { Cover } from './council';
import { useAutoFocus, useKeys } from './keys';
import { flip, land, shake, useChange } from './motion';
import type { Tone } from './pieces';
import { Controls, ToolButton } from './puzzle';
import { useDraft, useSend, useTable } from './table';
import {
  type Box,
  type BoxRule,
  boxOf,
  cleanOf,
  type Drafts,
  draftFor,
  type EntryProblem,
  faults,
  keepFor,
  lineOf,
  liveFault,
  markOf,
  nextBlank,
  type Refusal,
  settle,
  starterAt,
  toggleMark,
  typedOf,
} from './writing';

export type { EntryProblem } from './writing';

type Sent = Promise<Outcome> | void;
type Field = HTMLInputElement | HTMLTextAreaElement;

/** Guidance shown under an entry while it is written. */
export interface EntryAdvice {
  text: string;
  /** `hold` for a nudge, `good` when it reads well, `bad` to word a problem yourself. */
  tone?: 'good' | 'bad' | 'hold';
  /** The box it is about. With tone `bad`, that box is marked. */
  at?: number;
}
type Advice = string | EntryAdvice | null | undefined;

/** A look at the finished entry before it is sent. */
export interface EntryReview<T> {
  /** The button that opens it. Defaults to "Review". */
  button?: ReactNode;
  /** Shown under the entry, such as "Entries can't be changed." */
  note?: string;
  /** Draws the entry. Defaults to the text as written. */
  show?: (text: T) => ReactNode;
}

/** A way out without writing, which asks first. */
export interface EntrySkip {
  onSkip: () => Sent;
  /** Defaults to "Skip". */
  label?: string;
  /** The question asked first. */
  ask?: string;
}

/** Tools of your own inside one box. `write` replaces its text. */
type Extra = (text: string, write: (text: string) => void) => ReactNode;

interface EntryHelp<T> {
  /** The same limits the rules give `readText`. */
  limits?: TextLimits;
  /** A new `id` starts a new draft. Returning to a recent one brings its draft back. */
  id?: string | number;
  /** Holds the text yourself, with `onChange`. Leave out to let the editor keep the draft. */
  value?: T;
  /** Hears the text as it is typed. */
  onChange?: (text: T) => void;
  /** Live guidance under the box. With it or `meter`, problems show while typing. */
  advice?: (text: T, at: number) => Advice;
  /** Wraps the text and shows at least this many rows. The box grows with its text. */
  rows?: number;
  /** Counts words against `limits.words`. */
  meter?: boolean;
  /** Prompts an Idea button offers one at a time. */
  ideas?: readonly string[];
  /** Text the Idea button puts in an empty box. It never replaces the writer's own words. */
  starters?: readonly string[];
  /** Shows the finished entry before sending it. */
  review?: boolean | EntryReview<T>;
  skip?: EntrySkip;
  /** Adds a Clear button, which can be undone. */
  clear?: boolean;
  /**
   * What Enter does in the last box. `send` sends, `done` moves to the button,
   * and `newline` starts a line, the default when `limits.lines` is above 1.
   * Ctrl or Cmd with Enter always sends.
   */
  enter?: 'send' | 'done' | 'newline';
  button?: ReactNode;
  disabled?: boolean;
  /** Hears refusals, to show them yourself. */
  onError?: (problem: string | null) => void;
  /** Shown between the boxes and the buttons. */
  below?: ReactNode;
  /** More `ToolButton`s beside the send button. */
  children?: ReactNode;
  className?: string;
}

/** One box of an `EntryForm`. */
export interface EntryPart {
  /** Shown above the box, such as "Sly half". */
  label: string;
  placeholder?: string;
  /** Limits for this box alone. */
  limits?: TextLimits;
  /** Why else the text of this box can't be used, or null. */
  check?: (text: string) => Refusal;
  /** Fixed words that end the line, shown after the text and left out of the text sent. */
  ending?: string;
  /** A letter or number beside a line with an `ending`, such as its rhyme. */
  badge?: string;
  /** Tools of your own under the text, such as buttons that change a number in it. */
  extra?: Extra;
}

const MARKS: Record<string, string> = {
  ',': 'Comma',
  '.': 'Period',
  '?': 'Question mark',
  '!': 'Exclamation mark',
};
const NONE: Drafts = [];
const ALL = 'all';

const fine = () => matchMedia('(pointer: fine)').matches;
const outcome = (o: Sent): Promise<Outcome> => Promise.resolve(o).then((r) => r ?? { ok: true });

function Meter({ n, limits }: { n: number; limits: TextLimits }) {
  const most = limits.words ?? 12;
  const least = limits.fewest ?? 0;
  return (
    <span
      className="z-entry-meter"
      role="img"
      aria-label={`${n} of ${most} words`}
      data-fit={n > most ? 'over' : n >= Math.max(1, least) ? 'full' : undefined}
    >
      {most <= 20 && (
        <span aria-hidden="true">
          {Array.from({ length: most }, (_, i) => (
            <i key={i} data-on={i < n || undefined} data-need={i < least || undefined} />
          ))}
        </span>
      )}
      <b aria-hidden="true">
        {n}/{most}
      </b>
    </span>
  );
}

const Ending = ({ line }: { line: EndedLine }) => (
  <span className="z-entry-end">
    {line.open}
    <b>{line.ending}</b>
    {line.close}
  </span>
);

interface EditorProps extends EntryHelp<string[]> {
  parts: readonly EntryPart[];
  onSend: (texts: string[]) => Sent;
  check?: (texts: string[]) => Refusal;
  initial?: readonly string[];
  marks?: boolean;
  columns?: number;
  swap?: boolean | string;
  paste?: (pasted: string, at: number, texts: string[]) => string[] | null | undefined;
  kept: string;
  /** One box beside its button. */
  inline?: boolean;
  masked?: boolean;
}

function Editor({
  parts,
  onSend,
  limits,
  check,
  value,
  onChange,
  advice,
  rows,
  meter,
  ideas = [],
  starters = [],
  review,
  skip,
  clear,
  enter,
  id = '',
  initial,
  button = 'Submit',
  disabled: off,
  onError,
  below,
  children,
  className,
  marks,
  columns = 1,
  swap,
  paste,
  kept,
  inline,
  masked,
}: EditorProps): JSX.Element {
  const disabled = off || masked;
  const help = useId();
  const slot = String(id);
  const [drafts, setDrafts] = useDraft<Drafts>(NONE, ALL, value ? undefined : kept);
  const [problem, setProblem] = useDraft<EntryProblem | null>(null, id);
  const [stage, setStage] = useDraft<'write' | 'read' | 'skip'>('write', id);
  const [idea, setIdea] = useDraft({ n: -1, on: false, dealt: 0 }, id);
  const [undone, setUndone] = useDraft<Box[] | null>(null, id);
  const root = useRef<HTMLDivElement>(null);
  const boxes = useRef<(Field | null)[]>([]);

  const rules: BoxRule[] = parts.map((p) => ({
    limits: p.limits ?? limits ?? {},
    ending: p.ending,
    marks: !!marks && !!p.ending,
    check: p.check,
  }));
  const held = draftFor(drafts, slot);
  const draft: Box[] = rules.map((r, i) => {
    const h = held?.[i];
    if (value) return h && typedOf(h) === (value[i] ?? '') ? h : boxOf(value[i] ?? '', r);
    return h ?? boxOf(initial?.[i] ?? '', r);
  });
  const latest = useRef(draft);
  latest.current = draft;
  const [at, setAt] = useDraft<number | null>(null, id);
  const here = Math.min(
    at ??
      Math.max(
        0,
        draft.findIndex((b) => !b.t.trim()),
      ),
    parts.length - 1,
  );
  const typed = draft.map(typedOf);
  const clean = cleanOf(draft, rules);
  const full = clean.every(Boolean);

  const live = !inline && (!!advice || !!meter);
  const all = faults(clean, rules, check, live);
  const ready = !all.length;
  const said = advice?.(typed, here);
  const tip: EntryAdvice | null = !said ? null : typeof said === 'string' ? { text: said } : said;
  const loud = live ? liveFault(clean, all, here) : null;
  const counted = (f: EntryProblem) =>
    !!meter && f.at >= 0 && countWords(clean[f.at]) < (rules[f.at].limits.fewest ?? 1);
  const bad = (i: number) =>
    problem?.at === i ||
    (live &&
      !!clean[i] &&
      ((tip?.tone === 'bad' && tip.at === i) ||
        all.some((f) => f.at === i && (!f.unfinished || (full && i !== here)))));

  const focus = (i: number, end = false) => {
    const box = boxes.current[i];
    if (!box) return;
    box.focus({ preventScroll: inline });
    if (end) box.setSelectionRange(box.value.length, box.value.length);
  };
  const find = (q: string) => root.current?.querySelector<HTMLElement>(q) ?? null;
  const tell = (f: EntryProblem | null) => {
    setProblem(f);
    onError?.(f?.why ?? null);
    if (!f) return;
    const shaken = inline ? boxes.current[0] : root.current?.firstElementChild;
    if (shaken) shake(shaken);
    if (!inline && f.at >= 0) focus(f.at);
  };

  const store = (next: Box[]) => {
    latest.current = next;
    setDrafts(keepFor(drafts, slot, next));
    onChange?.(next.map(typedOf));
  };
  const write = (next: Box[]) => {
    store(next);
    if (problem) tell(null);
    if (undone) setUndone(null);
    if (idea.on) setIdea({ ...idea, on: false });
    if (stage === 'skip') setStage('write');
  };
  const update = (i: number, b: Box) => write(latest.current.map((x, j) => (j === i ? b : x)));
  const settled = () =>
    latest.current.map((b, i) => (rules[i].marks ? settle(b, rules[i].ending!) : b));
  const forget = () => {
    if (value) return;
    // The text stays in view until the game moves on, except beside a quick answer.
    setDrafts(keepFor(drafts, slot, inline ? [{ t: '', m: '' }] : latest.current));
    dropDraft(kept, ALL);
  };

  const send = useSend((o) => (o.ok ? forget() : tell({ at: -1, why: o.reason })));
  const leave = useSend((o) => {
    if (o.ok) return forget();
    setStage('write');
    tell({ at: -1, why: o.reason });
  });
  const look: EntryReview<string[]> | null = review === true ? {} : review || null;

  const submit = () => {
    if (disabled) return;
    const texts = cleanOf(latest.current, rules);
    if (inline && !texts[0]) return focus(0);
    const [f] = faults(texts, rules, check, live);
    tell(f ?? null);
    if (f) return;
    if (look && stage !== 'read') {
      if (marks) store(settled());
      setStage('read');
      return;
    }
    send(() => outcome(onSend(texts)));
  };

  useAutoFocus(!disabled && fine() && (inline || live), id, () => focus(inline ? 0 : here, true));
  const was = useRef(stage);
  useEffect(() => {
    const before = was.current;
    was.current = stage;
    if (before === stage) return;
    if (stage === 'read') find('[data-primary]')?.focus({ preventScroll: true });
    else if (stage === 'skip') find('.z-tool')?.focus({ preventScroll: true });
    else if (before === 'read' || fine()) focus(here, true);
    else find('[data-tool="skip"]')?.focus();
  }, [stage]);
  // Typing anywhere lands in the box.
  useKeys(
    disabled || stage !== 'write' || !(inline || live)
      ? undefined
      : (k) => {
          if (k.length === 1 && k !== ' ') focus(here);
        },
  );

  const modeOf = (i: number) => enter ?? ((rules[i].limits.lines ?? 1) > 1 ? 'newline' : 'send');
  const onKey = (e: KeyboardEvent<Field>, i: number) => {
    if (e.nativeEvent.isComposing) return;
    const box = e.currentTarget;
    const last = i === parts.length - 1;
    if (e.key === 'ArrowDown' && !last && box.selectionEnd === box.value.length) {
      e.preventDefault();
      focus(i + 1, true);
      return;
    }
    if (e.key === 'ArrowUp' && i > 0 && box.selectionStart === 0) {
      e.preventDefault();
      focus(i - 1, true);
      return;
    }
    if (e.key !== 'Enter') return;
    const force = e.metaKey || e.ctrlKey;
    const mode = modeOf(i);
    if (mode === 'newline' && !force) return;
    e.preventDefault();
    if (e.repeat) return;
    if (force || inline) return submit();
    const gap = nextBlank(latest.current.map(typedOf), i);
    if (gap >= 0) return focus(gap, true);
    if (!last && !ready) return focus(i + 1, true);
    if (mode === 'send' || !ready) return submit();
    if (fine()) find('[data-primary]')?.focus();
    else box.blur();
  };

  const field = (i: number) => {
    const p = parts[i];
    const { limits: l, ending, marks: marked } = rules[i];
    const tall = (l.lines ?? 1) > 1;
    const wraps = !inline && (rows !== undefined || tall || !!ending);
    const hint =
      modeOf(i) === 'newline'
        ? 'enter'
        : i < parts.length - 1
          ? 'next'
          : modeOf(i) === 'done' || look
            ? 'done'
            : 'send';
    const props = {
      ref: (el: Field | null) => {
        boxes.current[i] = el;
      },
      id: inline ? undefined : `${help}-${i}`,
      'aria-label': ending ? `${p.label}, ending in ${ending}` : p.label,
      'aria-invalid': (inline ? !!problem : bad(i)) || undefined,
      'aria-describedby': inline ? undefined : help,
      placeholder: masked ? 'Hidden' : (p.placeholder ?? (inline ? p.label : undefined)),
      value: masked ? '' : draft[i].t,
      maxLength: longestText(l) + (marked ? ending!.length + 5 : meter ? 40 : 0),
      disabled,
      autoComplete: 'off',
      autoCapitalize: inline && l.words === 1 ? 'off' : 'sentences',
      ...(inline ? { autoCorrect: 'off', spellCheck: false } : {}),
      enterKeyHint: hint as 'send',
      onFocus: () => {
        if (at !== i) setAt(i);
        if (i !== here && idea.on) setIdea({ ...idea, on: false });
      },
      onBlur: () => {
        if (!marked) return;
        const now = latest.current[i];
        const s = settle(now, ending!);
        if (s !== now) store(latest.current.map((x, j) => (j === i ? s : x)));
      },
      onKeyDown: (e: KeyboardEvent<Field>) => onKey(e, i),
      onPaste: paste
        ? (e: ClipboardEvent<Field>) => {
            const next = paste(e.clipboardData.getData('text'), i, latest.current.map(typedOf));
            if (!next) return;
            e.preventDefault();
            write(rules.map((r, j) => boxOf(next[j] ?? '', r)));
          }
        : undefined,
      onChange: (e: { target: { value: string } }) => {
        const t = tall ? e.target.value : e.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
        update(i, { t, m: t.trim() ? latest.current[i].m : '' });
        if (at !== i) setAt(i);
      },
    };
    if (!wraps) return <input {...props} />;
    return <textarea {...props} rows={ending ? 1 : (rows ?? Math.min(l.lines ?? 2, 5))} />;
  };

  if (inline)
    return (
      <div ref={root} className={cx('z-entry', className)}>
        <div className="z-entry-row">
          {field(0)}
          <Button
            primary
            disabled={disabled || !clean[0]}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submit}
          >
            {button}
          </Button>
        </div>
        {!onError && (
          <p className="z-entry-problem" role="alert">
            {problem?.why}
          </p>
        )}
      </div>
    );

  const verse = parts.some((p) => p.ending) || undefined;
  const reading = stage === 'read' && look;
  const asking = stage === 'skip' && skip;
  const sparking = idea.on && ideas.length > 0;
  const target = starters.length ? starterAt(typed, starters) : -1;
  const inspire = () => {
    if (target < 0) {
      tell(null);
      setIdea({ ...idea, n: idea.n + 1, on: true });
      return;
    }
    const free = starters.filter((s) => !typed.includes(s));
    const pick = free.length ? free[idea.dealt % free.length] : starters[0];
    update(target, boxOf(pick, rules[target]));
    setIdea({ ...idea, on: false, dealt: idea.dealt + 1 });
    const gap = nextBlank(latest.current.map(typedOf), target);
    if (gap >= 0) {
      setAt(gap);
      if (fine()) focus(gap);
    }
  };

  const spoken = loud && tip?.tone !== 'bad' ? loud.why : null;
  const error = onError || asking ? null : (problem?.why ?? (reading ? null : spoken));
  const guided = !!advice || !!meter || !!skip || !!look || ideas.length > 0;
  const status = reading
    ? reading.note
    : asking
      ? (asking.ask ?? "Skip this? You can't add an entry later.")
      : sparking
        ? ideas[idea.n % ideas.length]
        : tip?.text;
  const tone = reading || sparking ? undefined : asking ? 'hold' : tip?.tone;
  const badges = [...new Set(parts.map((p) => p.badge))];
  const grid = {
    'data-verse': verse,
    'data-columns': columns > 1 || undefined,
    style: columns > 1 ? vars({ '--z-cols': columns }) : undefined,
  };

  const sheet = reading ? (
    <div className="z-entry-sheet z-entry-read z-rise" {...(reading.show ? {} : grid)}>
      {reading.show
        ? reading.show(clean)
        : parts.map((p, i) => {
            if (!p.ending)
              return (
                <div key={i}>
                  {parts.length > 1 && <small>{p.label}</small>}
                  <p>{clean[i]}</p>
                </div>
              );
            const l = lineOf(clean[i], rules[i]);
            return (
              <p key={i}>
                {l.lead}
                {l.gap}
                <Ending line={l} />
              </p>
            );
          })}
    </div>
  ) : (
    <div className="z-entry-sheet" {...grid}>
      {parts.map((p, i) => {
        const b = draft[i];
        const l = rules[i].limits;
        if (p.ending) {
          const line = lineOf(typed[i], rules[i]);
          const empty = !b.t;
          const gap = empty ? ' ' : /\s$/.test(b.t) || line.open ? '' : line.gap;
          return (
            <div
              key={i}
              className="z-entry-verse"
              data-now={(i === here && parts.length > 1) || undefined}
              data-filled={!!clean[i] || undefined}
              data-bad={bad(i) || undefined}
              data-badge={p.badge ? true : undefined}
            >
              {p.badge && (
                <span
                  className="z-entry-badge"
                  data-kind={badges.indexOf(p.badge) % 4}
                  aria-hidden="true"
                >
                  {p.badge}
                </span>
              )}
              <div className="z-entry-flow">
                <div aria-hidden="true">
                  {empty ? <span className="z-entry-blank" /> : <span>{b.t}</span>}
                  {gap}
                  <Ending line={{ ...line, open: '', close: clean[i] ? b.m : '' }} />
                </div>
                {field(i)}
              </div>
            </div>
          );
        }
        const grows = rows !== undefined || (l.lines ?? 1) > 1;
        return (
          <div key={i} className="z-entry-part" data-bad={bad(i) || undefined}>
            <label htmlFor={`${help}-${i}`}>
              <span className="z-entry-top">
                <span>{p.label}</span>
                {meter && <Meter n={countWords(b.t)} limits={l} />}
              </span>
              {grows ? (
                <span className="z-entry-grow" data-text={masked ? ' ' : `${b.t} `}>
                  {field(i)}
                </span>
              ) : (
                field(i)
              )}
            </label>
            {p.extra && !masked && (
              <fieldset className="z-entry-extra" disabled={disabled}>
                {p.extra(typed[i], (t) => update(i, boxOf(t, rules[i])))}
              </fieldset>
            )}
          </div>
        );
      })}
      {swap && parts.length === 2 && (
        <button
          type="button"
          className="z-entry-swap"
          aria-label="Swap"
          title="Swap"
          disabled={disabled || !clean.some(Boolean)}
          onClick={() => write([latest.current[1], latest.current[0]])}
        >
          {swap === true ? '⇄' : swap}
        </button>
      )}
      {rules[here]?.marks && (
        <fieldset className="z-entry-marks" disabled={disabled || !clean[here]}>
          <legend className="z-hidden">Punctuation after {parts[here].ending}</legend>
          <span aria-hidden="true">
            After <b>{parts[here].ending}</b>
          </span>
          {Object.keys(MARKS).map((m) => (
            <button
              key={m}
              type="button"
              aria-label={MARKS[m]}
              aria-pressed={markOf(draft[here], parts[here].ending!) === m}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => update(here, toggleMark(latest.current[here], parts[here].ending!, m))}
            >
              <i data-low={m === ',' || m === '.' || undefined}>{m}</i>
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );

  return (
    <div ref={root} className={cx('z-entry z-entry-form', className)}>
      {sheet}
      {!reading && below}
      <div id={help} className="z-entry-foot">
        <Controls
          toolbar
          status={status || (guided ? '\u00a0' : undefined)}
          tone={tone}
          error={error}
        >
          {reading ? (
            <>
              <ToolButton
                tool="notes"
                onClick={() => {
                  tell(null);
                  setStage('write');
                }}
              >
                Keep writing
              </ToolButton>
              <Button primary disabled={disabled} onClick={submit}>
                {button}
              </Button>
            </>
          ) : asking ? (
            <>
              <ToolButton onClick={() => setStage('write')}>Keep writing</ToolButton>
              <ToolButton
                tool="skip"
                data-weight="lead"
                onClick={() => leave(() => outcome(asking.onSkip()))}
              >
                Yes, skip
              </ToolButton>
            </>
          ) : (
            <>
              {skip && (
                <ToolButton tool="skip" disabled={disabled} onClick={() => setStage('skip')}>
                  {skip.label ?? 'Skip'}
                </ToolButton>
              )}
              {clear &&
                (undone ? (
                  <ToolButton tool="undo" disabled={disabled} onClick={() => write(undone)} />
                ) : (
                  <ToolButton
                    tool="clear"
                    disabled={disabled || !clean.some(Boolean)}
                    onClick={() => {
                      const before = latest.current;
                      write(before.map(() => ({ t: '', m: '' })));
                      setUndone(before);
                      setAt(0);
                    }}
                  />
                ))}
              {children}
              {(ideas.length > 0 || starters.length > 0) && (
                <ToolButton
                  tool="hint"
                  disabled={disabled || (target < 0 && !ideas.length)}
                  onMouseDown={(e) => fine() && e.preventDefault()}
                  onClick={inspire}
                >
                  {sparking || (target >= 0 && starters.includes(typed[target]))
                    ? 'Another'
                    : 'Idea'}
                </ToolButton>
              )}
              <Button
                primary
                disabled={
                  disabled ||
                  !full ||
                  // What nothing on screen explains is explained on a press.
                  (live && all.some((f) => !f.unfinished || counted(f)))
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={submit}
              >
                {look ? (look.button ?? 'Review') : button}
              </Button>
            </>
          )}
        </Controls>
      </div>
    </div>
  );
}

const one = <R,>(f: ((t: string) => R) | undefined) => f && ((t: string[]) => f(t[0]));

/**
 * A text box with a send button for an answer players write. It checks the
 * text with `textProblem` before sending and keeps the draft while others
 * move and across a reload. A new `id` starts a new draft. `check` adds the
 * game's own reasons to refuse. With `onError`, show refusals yourself, as in
 * `Controls`; otherwise they appear under the box. For longer writing add
 * `rows`, `meter`, `advice`, `ideas`, or `review`, which put the buttons
 * under the box.
 */
export function EntryField({
  label,
  placeholder,
  extra,
  onSend,
  check,
  initial = '',
  button = 'Send',
  cover,
  value,
  onChange,
  advice,
  review,
  ...rest
}: EntryHelp<string> & {
  /** What a screen reader calls the box, such as "Your clue". Shown above a longer box. */
  label: string;
  /** Sends the tidied text, usually as `move('answer', text)`. */
  onSend: (text: string) => Sent;
  /** Why else this text can't be used, or null. */
  check?: (text: string) => Refusal;
  /** Text the box starts with, as when a player comes back to edit it. */
  initial?: string;
  placeholder?: string;
  /** Tools of your own under the text. */
  extra?: Extra;
  /** Masks the draft while this `useCover` is shut, as beside a `<HideButton>`. */
  cover?: Cover;
}): JSX.Element {
  const rich =
    rest.rows !== undefined ||
    (rest.limits?.lines ?? 1) > 1 ||
    !!(
      rest.meter ||
      advice ||
      rest.ideas?.length ||
      rest.starters?.length ||
      review ||
      rest.skip ||
      rest.clear ||
      rest.below ||
      rest.children ||
      extra
    );
  return (
    <Editor
      {...rest}
      parts={[{ label, placeholder, check, extra }]}
      kept={`entry:${label}`.slice(0, 100)}
      inline={!rich}
      masked={!!cover && !cover.open}
      initial={[initial]}
      button={button}
      value={value === undefined ? undefined : [value]}
      onChange={one(onChange)}
      advice={advice && ((t) => advice(t[0], 0))}
      onSend={one(onSend)!}
      review={typeof review === 'object' ? { ...review, show: one(review.show) } : review}
    />
  );
}

/**
 * Several text boxes sent together, such as two choices or the lines of a
 * poem. Checks each with `textProblem` and keeps the draft across a reload.
 * `check` adds the game's own reason to refuse the whole, as text or as
 * `{ at, why }`. `advice` hears the texts and the box in hand while the player types.
 */
export function EntryForm(
  props: EntryHelp<string[]> & {
    parts: readonly EntryPart[];
    /** Sends the tidied texts in order. */
    onSend: (texts: string[]) => Sent;
    check?: (texts: string[]) => Refusal;
    initial?: readonly string[];
    /**
     * Lets punctuation follow each `ending`. It stays at the end of the text
     * sent, and `endLine(text, ending)` builds the line in the rules.
     */
    marks?: boolean;
    /** Boxes side by side, such as 2 for a pair of choices. */
    columns?: number;
    /** A button between two boxes that swaps them. Text labels it, such as "or". */
    swap?: boolean | string;
    /** Takes over a paste by returning the texts of every box, or null to paste as usual. */
    paste?: (pasted: string, at: number, texts: string[]) => string[] | null | undefined;
  },
): JSX.Element {
  return <Editor {...props} kept={`form:${props.parts[0]?.label ?? ''}`.slice(0, 100)} />;
}

export interface EntryCard {
  /** What was written or drawn. Leave out while it is hidden or missing. */
  text?: ReactNode;
  /** Whose entry it is. Leave out to keep entries anonymous. */
  seat?: Seat;
  /** Several authors, as for a group from `groupEntries`. */
  seats?: readonly Seat[];
  /** Submitted but still hidden. Without `text` or this, the place is empty. */
  sealed?: boolean;
  /** Crosses the entry out, as for a duplicate. */
  struck?: boolean;
  /** A short note in place of the authors, or beside them. */
  note?: ReactNode;
  tone?: Tone;
}

/**
 * The entries of a round as cards: empty while awaited, sealed once in, and
 * turned over one by one when revealed. A new `id` replays the reveal.
 */
export function EntryList({
  entries,
  id = '',
  label = 'Answers',
  columns,
  compact,
  empty,
  className,
}: {
  entries: readonly EntryCard[];
  id?: string | number;
  label?: string;
  /** Cards across. Defaults to two, or one for long text. */
  columns?: number;
  /** Shorter cards, for tables with many entries. */
  compact?: boolean;
  /** Shown when there are no entries. */
  empty?: ReactNode;
  className?: string;
}): JSX.Element {
  const table = useTable();
  const ref = useRef<HTMLUListElement>(null);
  const state = (e: EntryCard) => (e.text != null && e.text !== '' ? 'up' : e.sealed ? 's' : 'w');
  const marks = entries.map((e) => state(e)[0]).join('');
  const turn = (from: string) => {
    let k = 0;
    for (let i = 0; i < marks.length; i++) {
      const el = ref.current?.children[i];
      if (!el || from[i] === marks[i]) continue;
      if (marks[i] === 'u') flip(el, k++ * 110);
      else if (marks[i] === 's') land(el.querySelector('svg'));
    }
  };
  useLayoutEffect(() => turn(''), []);
  useChange(
    `${id}|${marks}`,
    (was) => {
      const cut = was.lastIndexOf('|');
      turn(was.slice(0, cut) === String(id) ? was.slice(cut + 1) : '');
    },
    (was) => {
      const cut = was.lastIndexOf('|');
      const from = was.slice(0, cut) === String(id) ? was.slice(cut + 1) : '';
      let k = 0;
      for (let i = 0; i < marks.length; i++) {
        if (from[i] === marks[i]) continue;
        if (marks[i] === 'u') sound('flip', { material: 'paper', delay: lag(k++ * 110) });
        else if (marks[i] === 's') sound('card', { force: 0.7 });
      }
    },
  );
  const long = entries.some((e) => typeof e.text === 'string' && e.text.length > 22);
  const across = columns ?? (long || entries.length === 1 ? 1 : 2);
  if (!entries.length)
    return <p className={cx('z-entries-empty', className)}>{empty ?? 'Nothing here'}</p>;
  return (
    <ul
      ref={ref}
      className={cx('z-entries', className)}
      aria-label={label}
      data-compact={compact || undefined}
      style={vars({ '--z-cols': across })}
    >
      {entries.map((e, i) => {
        const s = state(e);
        const who = (e.seats ?? (e.seat === undefined ? [] : [e.seat])).map((x) => table.name(x));
        const by = who.join(', ');
        return (
          <li
            key={i}
            data-state={s === 's' ? 'sealed' : s === 'w' ? 'waiting' : 'shown'}
            data-tone={e.tone}
            data-struck={e.struck || undefined}
          >
            {s === 'up' ? (
              <b>
                {e.struck ? <s>{e.text}</s> : e.text}
                {e.struck && <span className="z-hidden"> (crossed out)</span>}
              </b>
            ) : s === 's' ? (
              <b>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                </svg>
                <span className="z-hidden">Submitted</span>
              </b>
            ) : (
              <b>
                <span aria-hidden="true">…</span>
                <span className="z-hidden">Waiting</span>
              </b>
            )}
            {(by || e.note != null) && (
              <small>
                {by}
                {by && e.note != null ? ' · ' : ''}
                {e.note}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** How `useRecap` holds finished rounds. */
export interface RecapOptions {
  /** A new `key`, as for a fresh deal, starts over with nothing held. */
  key?: string | number;
  /** Holds only the latest finished round, and moves on past all of them. */
  latest?: boolean;
  /** The words on the button that moves on, which voice control then uses. Defaults to "Next round". */
  label?: string | ((at: number) => string);
}

/**
 * Holds the outcome of a round on this player's screen until they move on,
 * while the rules have already begun the next. `done` counts finished rounds.
 * Nobody waits for anyone else, and rounds computer players finish meanwhile
 * are each shown in turn. Voice control moves on with "next" too.
 */
export function useRecap(
  done: number,
  { key = '', latest = false, label }: RecapOptions = {},
): {
  /** Index of the finished round to show, or null. */
  at: number | null;
  /** Moves on to the current round. */
  next: () => void;
} {
  const match = useContext(MatchContext);
  const [held, setHeld] = useState({ key, seen: done, turn: draftTurn(RECAP) });
  const turn = useSyncExternalStore(watchDrafts, recapTurn, recapTurn);
  let seen = held.key === key ? Math.min(held.seen, done) : done;
  if (turn !== held.turn && held.key === key) {
    const told = (keptDraft(RECAP, key) as { seen?: unknown } | undefined)?.seen;
    if (typeof told === 'number' && told > seen) seen = Math.min(told, done);
  }
  if (held.key !== key || held.seen !== seen || held.turn !== turn) setHeld({ key, seen, turn });

  const at = done > seen ? (latest ? done - 1 : seen) : null;
  const to = latest ? done : seen + 1;
  const live = at !== null && !!match && !match.result && match.me !== null;
  const said = live ? (typeof label === 'function' ? label(at) : label) : undefined;
  useEffect(() => {
    tellRecap(key, live ? { at, to, ...(said ? { label: said.slice(0, 40) } : {}) } : null);
  }, [key, live, at, to, said]);
  useEffect(() => () => tellRecap('', null), []);

  return { at, next: () => setHeld({ key, seen: to, turn }) };
}

const recapTurn = () => draftTurn(RECAP);

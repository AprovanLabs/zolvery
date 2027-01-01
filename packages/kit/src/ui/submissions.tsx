// Pieces for rounds where everyone submits at once and entries are revealed together.
import { type JSX, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Outcome, Seat } from '../api';
import { cleanText, longestText, type TextLimits, textProblem } from '../play/submissions';
import { dropDraft } from '../view/drafts';
import { Button, cx, vars } from './base';
import type { Cover } from './council';
import { useKeys } from './keys';
import { flip, land, shake, useChange } from './motion';
import type { Tone } from './pieces';
import { useDraft, useSend, useTable } from './table';

/**
 * A text box with a send button for an answer players write. It checks the
 * text with `textProblem` before sending and keeps the draft while others
 * move and across a reload. A new `id` clears it. `check` adds the game's own reasons to refuse.
 * With `onError`, show refusals yourself, as in `Controls`; otherwise they
 * appear under the box.
 */
export function EntryField({
  label,
  onSend,
  limits,
  check,
  onError,
  id = '',
  initial = '',
  button = 'Send',
  placeholder,
  disabled: off,
  cover,
  className,
}: {
  /** What a screen reader calls the box, such as "Your clue". */
  label: string;
  /** Sends the tidied text, usually as `move('answer', text)`. */
  onSend: (text: string) => Promise<Outcome> | void;
  /** The same limits the rules give `readText`. */
  limits?: TextLimits;
  /** Why else this text can't be used, or null. */
  check?: (text: string) => string | null | undefined;
  onError?: (problem: string | null) => void;
  id?: string | number;
  /** Text the box starts with, as when a player comes back to edit it. */
  initial?: string;
  button?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  /** Masks the draft while this `useCover` is shut, as beside a `<HideButton>`. */
  cover?: Cover;
  className?: string;
}): JSX.Element {
  const masked = !!cover && !cover.open;
  const disabled = off || masked;
  const kept = `entry:${label}`.slice(0, 100);
  const [text, setText] = useDraft(initial, id, kept);
  const [problem, setProblem] = useDraft<string | null>(null, id);
  const box = useRef<HTMLInputElement>(null);
  const tell = (why: string | null) => {
    setProblem(why);
    onError?.(why);
    if (why && box.current) shake(box.current);
  };
  const send = useSend((o) => {
    if (o.ok) {
      setText('');
      dropDraft(kept, id);
    } else tell(o.reason);
  });
  const submit = () => {
    if (disabled) return;
    const clean = cleanText(text);
    if (!clean) {
      box.current?.focus({ preventScroll: true });
      return;
    }
    const why = textProblem(clean, limits) ?? check?.(clean);
    if (why) {
      tell(why);
      return;
    }
    tell(null);
    send(() => Promise.resolve(onSend(clean)).then((o) => o ?? { ok: true }));
  };
  useEffect(() => {
    if (!disabled && matchMedia('(pointer: fine)').matches)
      box.current?.focus({ preventScroll: true });
  }, [id, disabled]);
  // Typing anywhere lands in the box.
  useKeys(
    disabled
      ? undefined
      : (k) => {
          if (k.length === 1 && k !== ' ') box.current?.focus({ preventScroll: true });
        },
  );
  const one = limits?.words === 1;
  return (
    <div className={cx('z-entry', className)}>
      <div className="z-entry-row">
        <input
          ref={box}
          aria-label={label}
          aria-invalid={!!problem || undefined}
          placeholder={masked ? 'Hidden' : (placeholder ?? label)}
          value={masked ? '' : text}
          maxLength={longestText(limits)}
          disabled={disabled}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize={one ? 'off' : 'sentences'}
          spellCheck={false}
          enterKeyHint="send"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (!e.repeat) submit();
          }}
          onChange={(e) => {
            setText(e.target.value);
            if (problem) tell(null);
          }}
        />
        <Button
          primary
          disabled={disabled || !text.trim()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={submit}
        >
          {button}
        </Button>
      </div>
      {!onError && (
        <p className="z-entry-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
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
  useChange(`${id}|${marks}`, (was) => {
    const cut = was.lastIndexOf('|');
    turn(was.slice(0, cut) === String(id) ? was.slice(cut + 1) : '');
  });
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

/**
 * Holds the outcome of a round on this player's screen until they move on,
 * while the rules have already begun the next. `done` counts finished rounds.
 * Nobody waits for anyone else, and rounds computer players finish meanwhile
 * are each shown in turn.
 */
export function useRecap(done: number): {
  /** Index of the finished round to show, or null. */
  at: number | null;
  /** Moves on to the current round. */
  next: () => void;
} {
  const [seen, setSeen] = useState(done);
  if (done < seen) setSeen(done);
  return { at: done > seen ? seen : null, next: () => setSeen(seen + 1) };
}

// Reviewing one queue of puzzles, many at a time.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPLY,
  type SupplyGame,
  type SupplyItem,
  type SupplyPage,
  type SupplyState,
  type SupplyStatus,
} from 'zolvery/platform';
import { useAction, useMedia } from '../app/actions';
import { useApi } from '../app/api';
import { number, plural } from '../app/format';
import { Dock, Empty, Toolbar } from '../app/manage';
import { recall, remember } from '../app/memory';
import {
  Button,
  ButtonLink,
  Detail,
  Dialog,
  Icon,
  Meter,
  Pick,
  Problem,
  SearchField,
  Spinner,
  TextButton,
} from '../app/ui';
import { decide, useHeld } from './held';
import {
  ANY,
  capital,
  type Filter,
  filtering,
  LEVEL,
  mark,
  matching,
  SIZE,
  SIZES,
  settle,
  tally,
  verdict,
} from './model';
import { supplyPath } from './path';

const n = (v: number) => number.format(v);

/** One puzzle as a reviewer reads it. */
export function Entry({
  item,
  out,
  here,
  brief,
  lead,
  action,
}: {
  item: SupplyItem;
  out?: boolean;
  /** Marks the item the keyboard is on. */
  here?: boolean;
  /** Leaves out the detail. */
  brief?: boolean;
  lead?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li
      className="supply-item"
      data-id={item.id}
      data-out={out || undefined}
      data-here={here || undefined}
      data-lead={lead ? true : undefined}
    >
      {lead && <div className="supply-lead">{lead}</div>}
      <div className="supply-text">
        <p className="supply-ask">{item.ask}</p>
        {item.detail && !brief && <p className="supply-detail">{item.detail}</p>}
        {item.error && <p className="supply-detail">{item.error}</p>}
      </div>
      <p className="supply-answer">{item.answer}</p>
      <div className="supply-meta">
        {(item.group || item.level) && (
          <span>
            {[item.group && capital(item.group), item.level && LEVEL[item.level]]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
        <span className="supply-sources">
          {item.sources.map((s) => (
            <a key={s.url} className="text-link" href={s.url} target="_blank" rel="noreferrer">
              {s.label}
            </a>
          ))}
        </span>
      </div>
      {action && <div className="supply-act">{action}</div>}
    </li>
  );
}

const KEYS: [string, string][] = [
  ['J or ↓', 'Next item'],
  ['K or ↑', 'Previous item'],
  ['X', 'Reject or keep this item'],
  ['Shift + click', 'Reject every item in between'],
  ['A', 'Approve this page'],
  ['N', 'Skip to the next page'],
  ['P', 'Back to the previous page'],
  ['U', 'Undo the last decision'],
  ['/', 'Search'],
];

function Keys({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <div>
        {KEYS.map(([k, what]) => (
          <Detail key={k} label={what}>
            <kbd className="supply-key">{k}</kbd>
          </Detail>
        ))}
      </div>
    </Dialog>
  );
}

/** What moves items out of a queue that was already decided. */
const MOVE: Record<
  Exclude<SupplyState, 'waiting'>,
  { to: SupplyState; one: string; did: string }
> = {
  approved: { to: 'rejected', one: 'Reject', did: 'Rejected #' },
  rejected: { to: 'waiting', one: 'Review again', did: 'Sent # back for review' },
};

interface Done {
  items: SupplyItem[];
  /** Items marked when it happened. */
  marked: number[];
  text: string;
  at: number;
}

const EMPTY: Record<SupplyState, [string, string]> = {
  waiting: ['All caught up.', 'Approved puzzles fill the next open days.'],
  approved: ['No spares.', 'No approved items are waiting for a day.'],
  rejected: ['Nothing rejected.', 'Items you reject wait here.'],
};

function NextGame({ slug }: { slug: string }) {
  const st = useApi<SupplyStatus>('/supply');
  const next = st.status === 'ready' && st.data.games.find((g) => g.game !== slug && g.waiting > 0);
  return next ? (
    <ButtonLink to={supplyPath(next.game)}>Review {next.name}</ButtonLink>
  ) : (
    <ButtonLink kind="secondary" to={supplyPath()}>
      All puzzles
    </ButtonLink>
  );
}

const savedSize = () => {
  const v = recall<number>('supply.size');
  return v && SIZES.includes(v) ? v : SIZE;
};

export function Queue({
  first,
  state,
  changed,
}: {
  first: SupplyPage;
  state: SupplyState;
  changed: (g: SupplyGame) => void;
}) {
  const slug = first.game.game;
  const reviewing = state === 'waiting';
  const held = useHeld(first, state);
  const act = useAction();
  const keys = useMedia('(hover: hover) and (pointer: fine)');
  const [size, setSize] = useState(savedSize);
  const [brief, setBrief] = useState(() => recall<boolean>('supply.brief') === true);
  const [filter, setFilter] = useState(ANY);
  const [from, setFrom] = useState(0);
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const [cursor, setCursor] = useState<number | null>(null);
  const [last, setLast] = useState<Done | null>(null);
  const [reviewed, setReviewed] = useState(0);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [dialog, setDialog] = useState<'keys' | 'all' | null>(null);
  const anchor = useRef<number | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const found = useMemo(() => matching(held.items, filter), [held.items, filter]);
  const groups = useMemo(() => tally(held.items, (i) => i.group), [held.items]);
  const batches = useMemo(() => tally(held.items, (i) => i.batch), [held.items]);
  const leveled = useMemo(() => held.items.some((i) => i.level), [held.items]);
  const start = settle(from, found.length, size);
  const shown = found.slice(start, start + size);
  const ids = shown.map((i) => i.id);
  const out = ids.filter((i) => marked.has(i));
  const kept = ids.filter((i) => !marked.has(i));
  const narrowed = filtering(filter);
  const beyond = start + size < found.length;

  const narrow = (f: Partial<Filter>) => {
    setFilter({ ...filter, ...f });
    setFrom(0);
    setCursor(null);
  };
  const toTop = () => {
    setCursor(null);
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView();
  };
  const turn = (by: number) => {
    setFrom(Math.max(0, start + by * size));
    toTop();
  };
  const toggle = (id: number, range: boolean) => {
    setMarked(mark(marked, ids, id, range ? anchor.current : null));
    anchor.current = id;
  };
  const markAll = (on: boolean) => {
    const next = new Set(marked);
    for (const i of ids) {
      if (on) next.add(i);
      else next.delete(i);
    }
    setMarked(next);
  };

  /** Sends decisions in parts, dropping each part from the list once it is saved. */
  const send = (items: SupplyItem[], moves: [number[], SupplyState][], text: string) =>
    act.run(async () => {
      const byId = new Map(items.map((i) => [i.id, i]));
      const saved: SupplyItem[] = [];
      const was = items.filter((i) => marked.has(i.id)).map((i) => i.id);
      setProgress({ done: 0, of: items.length });
      try {
        for (const [some, to] of moves)
          await decide(slug, some, to, (part, game) => {
            for (const id of part) saved.push(byId.get(id)!);
            held.take(part);
            changed(game);
            setProgress({ done: saved.length, of: items.length });
          });
      } finally {
        setProgress(null);
        if (saved.length) {
          setMarked((m) => {
            const next = new Set(m);
            for (const i of saved) next.delete(i.id);
            return next;
          });
          setLast({ items: saved, marked: was, text, at: start });
          setReviewed((r) => r + saved.length);
        }
      }
      setFrom(start);
      toTop();
    });

  const review = (items: SupplyItem[]) => {
    const no = items.filter((i) => marked.has(i.id)).map((i) => i.id);
    const yes = items.filter((i) => !marked.has(i.id)).map((i) => i.id);
    const text = [
      yes.length && `Approved ${n(yes.length)}`,
      no.length && `rejected ${n(no.length)}`,
    ]
      .filter(Boolean)
      .join(', ');
    return send(
      items,
      [
        [no, 'rejected'],
        [yes, 'approved'],
      ],
      capital(text),
    );
  };
  const move = (items: SupplyItem[]) => {
    if (state === 'waiting') return;
    const m = MOVE[state];
    return send(items, [[items.map((i) => i.id), m.to]], m.did.replace('#', n(items.length)));
  };
  const undo = () =>
    last &&
    act.run(async () => {
      const byId = new Map(last.items.map((i) => [i.id, i]));
      let back = 0;
      try {
        await decide(slug, [...byId.keys()], state, (part, game) => {
          held.put(part.map((id) => byId.get(id)!));
          back += part.length;
          changed(game);
        });
        setMarked((m) => new Set([...m, ...last.marked]));
        setFrom(last.at);
        setLast(null);
        toTop();
      } catch (e) {
        if (back) setLast(null);
        throw e;
      } finally {
        setReviewed((r) => r - back);
      }
    });

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || dialog) return;
    const el = e.target as HTMLElement;
    if (el.closest('input:not([type="checkbox"]), .pick, textarea, dialog')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const i = cursor === null ? -1 : ids.indexOf(cursor);
    const go = (to: number) => {
      const id = ids[Math.min(ids.length - 1, Math.max(0, to))];
      if (id === undefined) return;
      setCursor(id);
      list.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    const once = (f: () => unknown) => {
      if (!e.repeat && !act.busy) f();
    };
    if (k === 'j' || (k === 'ArrowDown' && i >= 0)) go(i + 1);
    else if (k === 'k' || (k === 'ArrowUp' && i >= 0)) go(i - 1);
    else if (k === 'x' && i >= 0) {
      once(() => toggle(ids[i], e.shiftKey));
      if (!e.repeat && !act.busy) go(i + 1);
    } else if (k === 'a' && reviewing && ids.length) once(() => review(shown));
    else if (k === 'u' && last) once(undo);
    else if (k === 'n' && beyond) turn(1);
    else if (k === 'p' && start > 0) turn(-1);
    else if (k === '/') top.current?.querySelector('input')?.focus();
    else if (k === '?' && reviewing) setDialog('keys');
    else if (k === 'Escape' && i >= 0) setCursor(null);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => onKey.current(e);
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, []);

  const problem = (
    <>
      <Problem>{act.error}</Problem>
      {held.failed && (
        <Problem>
          Some items didn't load. {held.failed}{' '}
          <TextButton onClick={held.retry}>Try again</TextButton>
        </Problem>
      )}
    </>
  );
  const undoButton = last && (
    <Button kind="quiet" disabled={act.busy} onClick={undo} title={keys ? 'Undo (U)' : undefined}>
      <Icon name="undo" />
      Undo
    </Button>
  );

  if (!held.items.length) {
    if (held.filling) return <Spinner />;
    if (held.failed) return problem;
    return (
      <div className="supply-done">
        {problem}
        <Empty
          title={EMPTY[state][0]}
          action={
            <div className="actions">
              {reviewing && <NextGame slug={slug} />}
              {undoButton}
            </div>
          }
        >
          {last ? `${last.text}. ` : ''}
          {EMPTY[state][1]}
        </Empty>
      </div>
    );
  }

  const total =
    state === 'waiting'
      ? first.game.waiting
      : state === 'approved'
        ? first.game.spare
        : first.game.rejected;
  const left = held.more ? Math.max(held.items.length, total - reviewed) : held.items.length;
  const options = (all: string, list: [string, number][], chosen: string) => [
    { value: '', label: all },
    ...(chosen && !list.some(([v]) => v === chosen)
      ? [{ value: chosen, label: `${capital(chosen)} (0)` }]
      : []),
    ...list.map(([value, c]) => ({ value, label: `${capital(value)} (${n(c)})` })),
  ];
  const outOfAll = dialog === 'all' ? found.filter((i) => marked.has(i.id)).length : 0;
  const busyText =
    progress && progress.of > SUPPLY.decide
      ? `Saving ${n(progress.done)} of ${n(progress.of)}`
      : null;
  const pager = found.length > size && (
    <span className="supply-pager">
      <Button
        kind="quiet"
        className="bar-compact"
        aria-label="Previous page"
        title={keys ? 'Previous page (P)' : undefined}
        disabled={!start || act.busy}
        onClick={() => turn(-1)}
      >
        <Icon name="prev" />
      </Button>
      <span>
        {n(start + 1)}–{n(start + shown.length)} of {n(found.length)}
      </span>
      <Button
        kind="quiet"
        className="bar-compact"
        aria-label="Next page"
        title={keys ? 'Next page (N)' : undefined}
        disabled={!beyond || act.busy}
        onClick={() => turn(1)}
      >
        <Icon name="next" />
      </Button>
    </span>
  );

  return (
    <>
      <div ref={top} className="supply-tools">
        {reviewing && (
          <div className="supply-progress">
            <p>
              <b>{n(left)} to review</b>
              <span>
                {reviewed > 0 && `${n(reviewed)} done · `}
                {plural(Math.floor(left / Math.max(1, first.game.per)), 'day')} of puzzles
                {reviewed <= 0 && ` · ${batches.map(([b]) => b).join(', ')}`}
              </span>
            </p>
            {reviewed > 0 && <Meter value={reviewed} max={reviewed + left} />}
          </div>
        )}
        <Toolbar>
          <SearchField
            label="Search items"
            value={filter.q}
            onChange={(q) => narrow({ q })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                narrow({ q: '' });
                e.currentTarget.blur();
              }
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <div className="supply-picks">
            {(batches.length > 1 || filter.batch) && (
              <Pick
                field
                label="Batch"
                value={filter.batch}
                options={options('All batches', batches, filter.batch)}
                onChange={(batch) => narrow({ batch })}
              />
            )}
            {(groups.length > 1 || filter.group) && (
              <Pick
                field
                label="Topic"
                value={filter.group}
                options={options('All topics', groups, filter.group)}
                onChange={(group) => narrow({ group })}
              />
            )}
            {leveled && (
              <Pick
                field
                label="Difficulty"
                value={filter.level}
                options={[
                  { value: 0, label: 'Any level' },
                  ...[1, 2, 3].map((value) => ({ value, label: LEVEL[value] })),
                ]}
                onChange={(level) => narrow({ level })}
              />
            )}
            <Pick
              field
              label="Items per page"
              value={size}
              options={SIZES.map((value) => ({ value, label: `${value} per page` }))}
              onChange={(v) => {
                setSize(v);
                setFrom(Math.floor(start / v) * v);
                remember('supply.size', v);
              }}
            />
          </div>
        </Toolbar>
        <div className="supply-note">
          {reviewing ? (
            <span className="hint" data-needed={held.filling || narrowed || undefined}>
              {held.filling
                ? `Loading… ${n(held.items.length)} of ${n(left)}`
                : narrowed
                  ? `${plural(found.length, 'match', 'matches')}.`
                  : 'Reject anything wrong, then approve the rest.'}
            </span>
          ) : (
            <label className="supply-check">
              <input
                type="checkbox"
                checked={ids.length > 0 && out.length === ids.length}
                disabled={!ids.length || act.busy}
                onChange={(e) => markAll(e.target.checked)}
              />
              Select page
              {state === 'approved' && (
                <span className="hint">These join a day once {first.game.per} are approved.</span>
              )}
            </label>
          )}
          <div className="actions">
            {narrowed && <TextButton onClick={() => narrow(ANY)}>Clear filters</TextButton>}
            {marked.size > 0 && reviewing && (
              <TextButton
                title={
                  marked.size > out.length
                    ? `${n(marked.size - out.length)} marked on other pages`
                    : undefined
                }
                onClick={() => setMarked(new Set())}
              >
                Clear marks
              </TextButton>
            )}
            {reviewing && narrowed && kept.length > 0 && (
              <TextButton onClick={() => markAll(true)}>Mark {n(kept.length)} to reject</TextButton>
            )}
            <TextButton
              aria-pressed={brief}
              onClick={() => {
                setBrief(!brief);
                remember('supply.brief', !brief);
              }}
            >
              {brief ? 'Show details' : 'Hide details'}
            </TextButton>
            {reviewing && beyond && (
              <TextButton disabled={act.busy || held.filling} onClick={() => setDialog('all')}>
                Decide all {n(found.length)}
              </TextButton>
            )}
            {reviewing && keys && (
              <Button
                kind="quiet"
                className="bar-compact"
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                onClick={() => setDialog('keys')}
              >
                <Icon name="keys" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {shown.length ? (
        <ul ref={list} className="supply-list">
          {shown.map((i) => {
            const on = marked.has(i.id);
            return reviewing ? (
              <Entry
                key={i.id}
                item={i}
                out={on}
                here={cursor === i.id}
                brief={brief}
                action={
                  <Button
                    small
                    kind={on ? 'secondary' : 'quiet'}
                    aria-pressed={on}
                    disabled={act.busy}
                    onClick={(e) => toggle(i.id, e.shiftKey)}
                  >
                    <Icon name={on ? 'undo' : 'close'} size={14} />
                    {on ? 'Keep' : 'Reject'}
                  </Button>
                }
              />
            ) : (
              <Entry
                key={i.id}
                item={i}
                here={cursor === i.id}
                brief={brief}
                lead={
                  <input
                    type="checkbox"
                    aria-label={`Select ${i.ask}`}
                    checked={on}
                    disabled={act.busy}
                    onChange={(e) => toggle(i.id, (e.nativeEvent as MouseEvent).shiftKey)}
                  />
                }
                action={
                  <Button kind="quiet" disabled={act.busy} onClick={() => move([i])}>
                    {MOVE[state as 'approved'].one}
                  </Button>
                }
              />
            );
          })}
        </ul>
      ) : (
        <Empty
          icon="search"
          title="Nothing matches."
          action={
            <Button small onClick={() => narrow(ANY)}>
              Clear filters
            </Button>
          }
        >
          {last ? `${last.text}. ` : ''}Try other words or another filter.
        </Empty>
      )}

      {(reviewing || out.length > 0 || last || pager || act.error || held.failed) && (
        <Dock
          above={
            <>
              {problem}
              {busyText && progress && <Meter value={progress.done} max={progress.of} />}
            </>
          }
          end={
            <>
              {undoButton}
              {reviewing
                ? shown.length > 0 && (
                    <Button
                      kind="primary"
                      disabled={act.busy}
                      title={keys ? 'A' : undefined}
                      onClick={() => review(shown)}
                    >
                      {busyText ?? verdict(kept.length, out.length)}
                    </Button>
                  )
                : out.length > 0 && (
                    <Button
                      kind="primary"
                      disabled={act.busy}
                      onClick={() => move(shown.filter((i) => marked.has(i.id)))}
                    >
                      {MOVE[state as 'approved'].one} ({n(out.length)})
                    </Button>
                  )}
            </>
          }
        >
          {pager}
          {last ? (
            <span role="status">{last.text}</span>
          ) : (
            !pager && <span>{plural(shown.length, 'item')}</span>
          )}
        </Dock>
      )}

      {dialog === 'keys' && <Keys onClose={() => setDialog(null)} />}
      {dialog === 'all' && (
        <Dialog
          title={`Decide all ${n(found.length)} items?`}
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button kind="quiet" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                kind="primary"
                onClick={() => {
                  setDialog(null);
                  void review(found);
                }}
              >
                {verdict(found.length - outOfAll, outOfAll)}
              </Button>
            </>
          }
        >
          <p>
            This covers every {narrowed ? 'matching ' : ''}item on every page, including ones you
            haven't opened. Approved items go on the calendar right away.
          </p>
          <p className="muted">You can undo it until you leave this list.</p>
        </Dialog>
      )}
    </>
  );
}

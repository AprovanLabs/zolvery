// Voting on any board's entries, on the leaderboard page or under a result.
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { can, type GameDetail, type VoteEntry, type VoteSheet } from 'zolvery/platform';
import { counts, type ManifestBoard, matchKinds } from 'zolvery/runtime';
import { ApiFailure, api, useLoad, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, Icon, Load, Strip } from '../app/ui';
import { playPath } from '../play/model';
import { Entry } from './Entry';
import { nextBatch, ownStatus, plural } from './format';

type Board = Extract<ManifestBoard, { kind: 'votes' }>;
type Rules = Board['votes'];

const BATCH = 5;

// Every view of one board on a page follows the others' changes.
const listeners = new Set<(path: string, from: object) => void>();
export const announce = (path: string, from: object) => {
  for (const l of listeners) l(path, from);
};
export function useChanges(path: string, self: object, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const l = (p: string, from: object) => p === path && from !== self && latest.current();
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, [path, self]);
}

/** The mode in which a player can enter this board. */
function modeFor({ manifest }: GameDetail, board: Board) {
  const kind = matchKinds(manifest).find((k) => counts(board, k));
  return kind === 'daily' ? 'daily' : kind === 'solo' ? 'ranked' : undefined;
}

const isLike = ({ range: [min, max] }: Rules) => min === 0 && max === 1;

function Rate({
  rules,
  mine,
  label,
  cast,
}: {
  rules: Rules;
  mine: number | null;
  label: string;
  cast: (value: number) => Promise<boolean>;
}) {
  const [min, max] = rules.range;
  const wide = max - min > 9;
  const confirms = wide || rules.start !== undefined;
  const [draft, setDraft] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const settled = confirms && mine !== null && !editing;
  // Keep keyboard focus in place when the control swaps.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const el = box.current;
    (
      el?.querySelector<HTMLElement>('[aria-pressed="true"], input') ?? el?.querySelector('button')
    )?.focus();
  }, [settled]);
  const value = draft ?? mine ?? rules.start ?? (wide ? Math.round((min + max) / 2) : null);
  const send = async (v: number) => {
    moved.current = confirms && !!box.current?.contains(document.activeElement);
    if (v !== mine && !(await cast(v))) {
      moved.current = false;
      return;
    }
    setEditing(false);
    setDraft(null);
  };
  const pick = (v: number) => (confirms ? setDraft(v) : send(v));

  if (settled) {
    return (
      <div className="board-rated" ref={box}>
        <span>
          <Icon name="check" /> You rated it <b>{mine}</b>
        </span>
        <button
          type="button"
          className="board-link"
          aria-label={`Change rating for ${label}`}
          onClick={() => {
            moved.current = true;
            setEditing(true);
          }}
        >
          Change
        </button>
      </div>
    );
  }

  const onKey = (e: KeyboardEvent<HTMLFieldSetElement>) => {
    if (wide || (isLike(rules) && !confirms) || e.metaKey || e.ctrlKey || e.altKey) return;
    const buttons = [...e.currentTarget.querySelectorAll('button')];
    const at = buttons.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step) {
      e.preventDefault();
      const to = Math.min(buttons.length - 1, Math.max(0, at + step));
      buttons[to].focus();
      if (confirms) setDraft(min + to);
    } else if (/^\d$/.test(e.key) && Number(e.key) >= min && Number(e.key) <= max) {
      e.preventDefault();
      buttons[Number(e.key) - min].focus();
      pick(Number(e.key));
    } else if (e.key === 'Enter' && confirms && value === min + at) {
      e.preventDefault();
      send(value);
    }
  };

  return (
    <div className="board-control" ref={box}>
      {wide ? (
        <div className="board-slide">
          <input
            type="range"
            min={min}
            max={max}
            step={1}
            value={value!}
            aria-label={`Rate ${label}`}
            onChange={(e) => setDraft(Number(e.target.value))}
          />
          <output>{value}</output>
        </div>
      ) : (
        <fieldset className="board-rate" aria-label={`Rate ${label}`} onKeyDown={onKey}>
          {(isLike(rules) && !confirms
            ? [1]
            : Array.from({ length: max - min + 1 }, (_, k) => min + k)
          ).map((v) => (
            <button key={v} type="button" aria-pressed={value === v} onClick={() => pick(v)}>
              {isLike(rules) && !confirms ? (mine === v ? 'Voted' : 'Vote') : v}
            </button>
          ))}
        </fieldset>
      )}
      {confirms && (
        <div className="board-confirm">
          {editing && (
            <Button
              kind="quiet"
              onClick={() => {
                moved.current = true;
                setEditing(false);
                setDraft(null);
              }}
            >
              Cancel
            </Button>
          )}
          <Button disabled={value === null} onClick={() => send(value!)}>
            {editing ? `Save ${value}` : `Vote ${value}`}
          </Button>
        </div>
      )}
    </div>
  );
}

function Sheet({
  path,
  game,
  sheet,
  board,
  self,
  update,
  reload,
  inline,
  done,
}: {
  path: string;
  game: GameDetail;
  sheet: VoteSheet;
  board: Board;
  self: object;
  update: (s: VoteSheet) => void;
  reload: () => void;
  inline: boolean;
  done: ReactNode;
}) {
  const { actor } = useSession();
  const allowed = can(actor, 'vote.cast', { hidden: game.hidden, ownerId: game.ownerId });
  const moderates = can(actor, 'moderate');
  const rules = board.votes;
  const size = rules.batch ?? BATCH;
  const [batch, setBatch] = useState(() => nextBatch(sheet, size));
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id?: string; text: string }>();
  const [hidden, setHidden] = useState<string>();
  const [review, setReview] = useState(false);
  const title = useId();
  const head = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);

  const byId = new Map(sheet.entries.map((e) => [e.id, e]));
  const shown = batch.flatMap((id) => byId.get(id) ?? []);
  const waiting = shown.filter((e) => e.mine === null);
  const rated = sheet.entries.filter((e) => e.mine !== null && !batch.includes(e.id));
  const fresh = nextBatch(sheet, size, skipped);
  const again = fresh.length ? fresh : nextBatch(sheet, size);
  const spare = sheet.entries.filter(
    (e) => e.mine === null && !batch.includes(e.id) && !skipped.has(e.id),
  );
  const voting = allowed && !sheet.locked;
  const browsing = !allowed || sheet.locked;

  const run = async (id: string | undefined, work: () => Promise<void>) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      announce(path, self);
      return true;
    } catch (e) {
      setError({ id, text: (e as Error).message });
      // The entry filled up or went away, so fetch what is current.
      if (e instanceof ApiFailure && (e.status === 404 || e.status === 409)) reload();
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const cast = (id: string, value: number) =>
    run(id, async () => update(await api<VoteSheet>(`${path}/entries/${id}`, { value })));
  const hide = (id: string, on: boolean) =>
    run(id, async () => {
      await api(`${path}/hide`, { entry: id, hidden: on });
      setHidden(on ? id : undefined);
      reload();
    });
  const skip = (id: string) => {
    setSkipped(new Set([...skipped, id]));
    setBatch(batch.map((b) => (b === id ? spare[0].id : b)));
  };
  const more = () => {
    if (!fresh.length) setSkipped(new Set());
    setBatch(again);
    setReview(false);
    head.current?.focus();
  };

  const card = (e: VoteEntry, i: number, live: boolean) => {
    const label = `entry ${i + 1}`;
    const open = voting && (e.mine !== null || sheet.left > 0);
    const skips = live && e.mine === null && spare.length > 0;
    return (
      <article className="board-card" key={e.id} data-rated={e.mine !== null || undefined}>
        <div className="board-card-top">
          {e.example && <span className="board-tag">Example</span>}
          <span className="board-card-tools">
            {moderates && (
              <button
                type="button"
                className="board-link"
                aria-label={`Hide ${label}`}
                disabled={busy}
                onClick={() => hide(e.id, true)}
              >
                Hide
              </button>
            )}
            {skips && (
              <button
                type="button"
                className="board-link"
                aria-label={`Skip ${label}`}
                onClick={() => skip(e.id)}
              >
                Skip
              </button>
            )}
            <Slot
              name="board.entry"
              props={{
                game,
                board,
                entry: e,
                label,
                changed: () => {
                  reload();
                  announce(path, self);
                },
              }}
            />
          </span>
        </div>
        <Entry entry={e.entry} format={board.format} />
        {open && <Rate rules={rules} mine={e.mine} label={label} cast={(v) => cast(e.id, v)} />}
        {error?.id === e.id && (
          <p className="board-error" role="alert">
            {error.text}
          </p>
        )}
      </article>
    );
  };

  const status = ownStatus(sheet.ownVotes, rules.minimum);
  const listed = browsing ? sheet.entries : shown;
  const lost = error && !listed.concat(review ? rated : []).some((e) => e.id === error.id);
  const finished = voting && (!waiting.length || !sheet.left);

  return (
    <section className="board-votes" data-inline={inline || undefined} aria-labelledby={title}>
      <div className="board-votes-head">
        <h2 id={title} ref={head} tabIndex={-1} className={inline ? undefined : 'sr-only'}>
          Vote on entries
        </h2>
        {voting && (sheet.entries.length > 0 || !inline) && (
          <p className="board-note" role="status">
            {sheet.left
              ? `${plural(sheet.left, 'vote')} left`
              : 'No votes left. You can still change one.'}
          </p>
        )}
      </div>

      {!allowed && (
        <p className="board-note">
          {actor.id
            ? "You can't vote on this board."
            : sheet.locked
              ? 'Sign in and enter to start voting.'
              : 'Sign in to vote on these entries.'}
        </p>
      )}
      {allowed && sheet.locked && (
        <Strip end={<Link to={playPath(game.slug, modeFor(game, board))}>Play now</Link>}>
          Enter first to start voting.
        </Strip>
      )}
      {lost && (
        <p className="board-error" role="alert">
          {error.text}
        </p>
      )}
      {hidden && (
        <p className="board-note" role="status">
          Hid that entry.{' '}
          <button type="button" className="board-link" onClick={() => hide(hidden, false)}>
            Undo
          </button>
        </p>
      )}

      {sheet.own !== null &&
        (inline ? (
          status && <p className="board-note board-own">Your entry · {status}</p>
        ) : (
          <div className="board-card" data-own>
            <div className="board-card-top">
              <small>Your entry</small>
              {status && <small>{status}</small>}
            </div>
            <Entry entry={sheet.own} format={board.format} />
          </div>
        ))}

      {!sheet.entries.length && !sheet.locked && (
        <p className="board-note">No entries to vote on yet. Check back later.</p>
      )}
      {listed.map((e, i) => card(e, i, voting))}

      {finished && sheet.entries.length > 0 && (
        <div className="board-round">
          {shown.length > 0 && sheet.left > 0 && (
            <p className="board-note">
              {again.length ? 'Round complete.' : "You've rated every entry so far."}
            </p>
          )}
          {!shown.length && rated.length > 0 && sheet.left > 0 && !again.length && (
            <p className="board-note">You've rated every entry so far.</p>
          )}
          <div className="board-next">
            {again.length > 0 && (
              <Button kind={inline ? 'primary' : 'secondary'} onClick={more}>
                Rate {again.length} more
              </Button>
            )}
            {done}
          </div>
        </div>
      )}

      {voting && rated.length > 0 && (
        <div className="board-review">
          <button
            type="button"
            className="board-link"
            aria-expanded={review}
            onClick={() => setReview(!review)}
          >
            {review ? 'Hide your earlier votes' : `Your earlier votes (${rated.length})`}
          </button>
          {review && rated.map((e, i) => card(e, shown.length + i, false))}
        </div>
      )}
    </section>
  );
}

/**
 * Voting for one board. `inline` suits the space under a result, where the
 * game already shows the player's entry. `done` is offered after each round.
 */
export function Voting({
  path,
  game,
  version = 0,
  inline = false,
  done,
}: {
  path: string;
  game: GameDetail;
  version?: number;
  inline?: boolean;
  done?: ReactNode;
}) {
  const { actor } = useSession();
  const [self] = useState(() => ({}));
  const loaded = useLoad(
    `${path}/entries@${version}.${actor.id}`,
    () => api<VoteSheet>(`${path}/entries`),
    { keep: true },
  );
  const [after, setAfter] = useState<{ from: VoteSheet; sheet: VoteSheet }>();
  useChanges(path, self, loaded.retry);

  return (
    <Load of={loaded} loading={inline ? null : undefined}>
      {(from) => {
        const sheet = after?.from === from ? after.sheet : from;
        const { board } = sheet;
        if (board.kind !== 'votes') return null;
        if (!sheet.open) return inline ? null : <p className="board-note">Voting is closed.</p>;
        if (inline && sheet.locked) return null;
        return (
          <Sheet
            path={path}
            game={game}
            sheet={sheet}
            board={board}
            self={self}
            update={(s) => setAfter({ from, sheet: s })}
            reload={loaded.retry}
            inline={inline}
            done={done}
          />
        );
      }}
    </Load>
  );
}

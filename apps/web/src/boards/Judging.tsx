// The ballot of a judged board: one dealt batch at a time, each vote final.
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  type GameDetail,
  hasAccount,
  offered,
  partsOf,
  splitOf,
  type VoteEntry,
  type VoteSheet,
} from 'zolvery/platform';
import { type Json, pictureOf, type VoteManifest } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, useSession } from '../app/api';
import { plural } from '../app/format';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, Icon, Notice, Problem, Strip, TextButton } from '../app/ui';
import { playPath } from '../play/model';
import { Choices, Entry } from './Entry';
import { JUDGING, PAUSED, playedLine, roundLabel, until, waitingLine } from './format';
import { announce, modeFor } from './shared';
import './judging.css';

/** Votes asked for before offering a rest. */
const SITTING = 5;
/** How long a pick stays marked before the next batch. */
const BEAT = 320;

/** What everyone answered in a round. */
export function Prompt({ prompt, compact }: { prompt: Json | undefined; compact?: boolean }) {
  if (prompt == null) return null;
  return (
    <div className="judge-prompt" data-compact={compact || undefined}>
      <Entry entry={prompt} whole calm={compact} />
    </div>
  );
}

/** Answers one split entry and then shows how others answered. */
export function Split({
  entry,
  cast,
  busy,
}: {
  entry: Pick<VoteEntry, 'entry' | 'mine' | 'votes' | 'sum'>;
  cast?: (value: number) => void;
  busy?: boolean;
}) {
  const { choices = [] } = partsOf(entry.entry);
  const more = Object.keys(partsOf(entry.entry)).some((k) => k !== 'choices' && k !== 'preview');
  return (
    <>
      {more && <Entry entry={entry.entry} whole bare />}
      {choices.length > 0 && (
        <Choices
          choices={choices}
          mine={entry.mine}
          split={entry.votes ? splitOf(entry.sum ?? 0, entry.votes) : undefined}
          onPick={cast}
          busy={busy}
        />
      )}
    </>
  );
}

/** Keeps a box from shrinking while its content changes. */
function useSteady() {
  const box = useRef<HTMLDivElement | null>(null);
  const attach = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    box.current = el;
    const watch = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (h > (Number.parseFloat(el.style.minHeight) || 0)) el.style.minHeight = `${h}px`;
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      box.current = null;
    };
  }, []);
  return { box, attach };
}

export function Judging({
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
  board: VoteManifest;
  self: object;
  update: (s: VoteSheet) => void;
  reload: () => void;
  inline: boolean;
  done: ReactNode;
}) {
  const { actor, day: today } = useSession();
  const allowed = offered(actor, 'vote.cast', { hidden: game.hidden, ownerId: game.ownerId });
  const rules = board.votes;
  const style = rules.style!;
  const words = JUDGING[style];
  const { busy, error, run } = useAction();
  const [chosen, setChosen] = useState<{ id: string; value: number }>();
  const [answered, setAnswered] = useState<VoteEntry>();
  // A reloaded sheet may leave out the entry just answered.
  const [seen, setSeen] = useState(sheet);
  if (seen !== sheet) {
    setSeen(sheet);
    if (!sheet.answered) setAnswered(undefined);
  }
  const [given, setGiven] = useState(0);
  const [goal, setGoal] = useState(SITTING);
  const [hidden, setHidden] = useState<string>();
  const [review, setReview] = useState(false);
  const title = useId();
  const head = useRef<HTMLHeadingElement>(null);
  const stage = useSteady();
  const focus = useRef(false);

  const round = sheet.round;
  const ownRound = sheet.ownRound ?? round;
  const left = sheet.entries.length ? sheet.left : 0;
  const resting = !answered && given >= goal && left > 0;
  const active = style !== 'play' && allowed && sheet.open && !sheet.locked;
  const voting = active && (!!answered || (left > 0 && !resting));
  const shown = answered ? [answered] : sheet.entries;

  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    head.current?.focus({ preventScroll: true });
  });

  const cast = (id: string, value: number) =>
    run(async () => {
      setChosen({ id, value });
      try {
        const [next] = await Promise.all([
          api<VoteSheet>(`${path}/entries/${id}`, { value }),
          style === 'split' ? null : new Promise((r) => setTimeout(r, BEAT)),
        ]);
        setGiven((n) => n + 1);
        setAnswered(next.answered);
        if (!next.answered) focus.current = !!stage.box.current?.contains(document.activeElement);
        update(next);
        announce(path, self);
      } catch (e) {
        if (e instanceof ApiFailure && (e.status === 404 || e.status === 409)) reload();
        throw e;
      } finally {
        setChosen(undefined);
      }
    });
  const hide = (id: string, on: boolean) =>
    run(async () => {
      await api(`${path}/hide`, { entry: id, hidden: on });
      setHidden(on ? id : undefined);
      reload();
      announce(path, self);
    });

  const tools = (e: VoteEntry, label: string) => (
    <span className="board-card-tools">
      {e.example && <span className="tag">Example</span>}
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
          hide: () => void hide(e.id, true),
        }}
      />
    </span>
  );

  const showcase = rules.showcase ? (
    <Slot name="board.showcase" props={{ game, board, inline }} />
  ) : null;
  if (!round)
    return (
      <>
        {!inline && <Notice title={sheet.paused ? 'Entries are paused' : 'Voting is closed'} />}
        {showcase}
      </>
    );
  const earlier = round.ends <= Date.now();
  const when = roundLabel(board, round.day, today);
  const status = ownRound ? waitingLine(board, sheet.ownVotes ?? 0, ownRound) : '';
  const play = (
    <Link className="text-link" to={playPath(game.slug, modeFor(game, board))}>
      Play now
    </Link>
  );

  const options = sheet.ownLink && (
    <Slot
      name="board.entry"
      props={{
        game,
        board,
        day: ownRound?.day,
        entry: { id: sheet.ownLink, entry: sheet.own, mine: null },
        own: sheet.ownLink,
        label: 'your entry',
        changed: () => {
          reload();
          announce(path, self);
        },
      }}
    />
  );
  const share = sheet.ownLink && !sheet.ownHidden && (
    <span className="judge-tools">
      <Slot
        name="board.share"
        props={{ game, board, link: sheet.ownLink, own: true, over: !ownRound?.sealed }}
      />
      {options}
    </span>
  );
  const halted = sheet.paused && <p className="muted">{PAUSED}</p>;
  const own = sheet.ownHidden ? (
    sheet.ownGone === 'held' ? (
      <div className="judge-own">
        <p className="muted board-own">Your entry is on hold while a moderator looks at it.</p>
        {options}
      </div>
    ) : (
      <p className="muted">
        {sheet.ownGone === 'withdrawn' ? 'You withdrew your entry.' : 'Your entry is hidden.'}
      </p>
    )
  ) : sheet.own === null ? null : inline ? (
    <div className="judge-own">
      <p className="muted board-own">Your entry · {status}</p>
      {share}
    </div>
  ) : (
    <div className="board-card" data-own>
      <div className="board-card-top">
        <small>Your entry</small>
        <small>{status}</small>
      </div>
      <Entry entry={sheet.own} format={board.format} />
      {share && <div className="actions">{share}</div>}
    </div>
  );
  const undo = hidden && (
    <p className="muted" role="status">
      Hid that entry. <TextButton onClick={() => hide(hidden, false)}>Undo</TextButton>
    </p>
  );

  if (style === 'play') {
    if (inline && !own && !halted && !sheet.entries.length && !hidden) return showcase;
    const open = review || !inline;
    const view = (
      <section
        className="board-votes judging"
        data-inline={inline || undefined}
        aria-labelledby={title}
      >
        <div className="board-votes-head">
          <h2 id={title} className={inline ? undefined : 'sr-only'}>
            {sheet.own !== null ? "You're in" : words.ask}
          </h2>
        </div>
        {own}
        {halted}
        <Problem>{error}</Problem>
        {undo}
        {!inline && !own && !halted && !sheet.entries.length && (
          <Strip end={play}>Play to try what others made.</Strip>
        )}
        {sheet.entries.length > 0 && (
          <div className="board-review">
            {inline ? (
              <TextButton aria-expanded={review} onClick={() => setReview(!review)}>
                {review ? 'Hide what you played' : `What you played (${sheet.entries.length})`}
              </TextButton>
            ) : (
              <h3 className="judge-sub">What you played</h3>
            )}
            {open &&
              sheet.entries.map((e, i) => (
                <article className="board-card" key={e.id}>
                  <div className="board-card-top">
                    {e.mine !== null && playedLine(board, e.mine) && (
                      <small>{playedLine(board, e.mine)}</small>
                    )}
                    {tools(e, `entry ${i + 1}`)}
                  </div>
                  <Entry entry={e.entry} format={board.format} calm />
                </article>
              ))}
          </div>
        )}
        {inline && done && <div className="actions board-next">{done}</div>}
      </section>
    );
    return (
      <>
        {view}
        {showcase}
      </>
    );
  }

  if (inline && sheet.locked) return showcase;
  const total = Math.min(goal, given + left);
  const ask = rules.ask ?? words.ask;
  const pictures = shown.some((e) => pictureOf(e.entry));

  const card = (e: VoteEntry, i: number) => {
    const label = `entry ${i + 1}`;
    const mine = chosen?.id === e.id ? chosen.value : null;
    if (style === 'pick')
      return (
        <article
          className="board-card judge-pick"
          key={e.id}
          data-chosen={mine !== null || undefined}
        >
          <button
            type="button"
            className="judge-hit"
            aria-label={`Pick ${label}`}
            aria-describedby={`${title}-${i}`}
            aria-disabled={busy || undefined}
            onClick={() => cast(e.id, 1)}
          />
          <div className="board-card-top">
            <span className="judge-mark" aria-hidden="true">
              <Icon name="check" size={14} />
            </span>
            {tools(e, label)}
          </div>
          <div id={`${title}-${i}`}>
            <Entry entry={e.entry} format={board.format} whole />
          </div>
        </article>
      );
    return (
      <article className="board-card" key={e.id}>
        <div className="board-card-top">{tools(e, label)}</div>
        {style === 'split' ? (
          <Split
            entry={mine !== null ? { ...e, mine } : e}
            busy={busy}
            cast={(v) => cast(e.id, v)}
          />
        ) : (
          <>
            <Entry entry={e.entry} format={board.format} whole />
            <fieldset className="board-rate judge-rate" aria-label={`Rate ${label}`}>
              {(rules.labels ?? []).map((l, k) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={mine === rules.range[0] + k}
                  aria-disabled={busy || undefined}
                  onClick={() => cast(e.id, rules.range[0] + k)}
                >
                  {l}
                </button>
              ))}
            </fieldset>
          </>
        )}
      </article>
    );
  };

  const heading = voting
    ? ask
    : given
      ? 'Thanks for judging'
      : inline
        ? sheet.paused
          ? 'Entries are paused'
          : sheet.ownHidden
            ? ask
            : "You're in"
        : ask;
  const quiet = sheet.paused
    ? PAUSED
    : !sheet.open
      ? round.opens > Date.now()
        ? `Judging starts ${until(round.opens)}.`
        : 'Judging has closed.'
      : !sheet.left
        ? "You've judged all you can this round."
        : given
          ? "You've judged every entry so far."
          : 'No entries to judge yet. Check back later.';

  const view = (
    <section
      className="board-votes judging"
      data-inline={inline || undefined}
      aria-labelledby={title}
    >
      <div className="board-votes-head">
        <h2
          id={title}
          ref={head}
          tabIndex={-1}
          className={voting || inline || given ? undefined : 'sr-only'}
        >
          {heading}
        </h2>
        {voting && (
          <p className="muted judge-count" role="status">
            {Math.min(total, given + (answered ? 0 : 1))} of {total}
          </p>
        )}
      </div>
      {inline && own}
      {voting && earlier && (
        <p className="muted judge-when">
          {when === 'Yesterday' || when === 'Last week' ? `${when}'s entries` : when} · Results{' '}
          {until(round.closes)}
        </p>
      )}
      {(!inline || earlier) && (voting || !inline) && <Prompt prompt={round.prompt} />}
      {!allowed && !sheet.paused && (
        <p className="muted">
          {hasAccount(actor)
            ? "You can't vote on this board."
            : sheet.locked
              ? 'Sign in and enter to start voting.'
              : 'Sign in to judge these entries.'}
        </p>
      )}
      {allowed && sheet.locked && <Strip end={play}>Enter first to start voting.</Strip>}
      <Problem>{error}</Problem>
      {undo}
      {voting ? (
        <div key="stage" className="judge-stage" ref={stage.attach}>
          <div
            className="judge-batch"
            key={shown.map((e) => e.id).join()}
            data-pair={(style === 'pick' && pictures && shown.length === 2) || undefined}
          >
            {shown.map(card)}
          </div>
          {style === 'split' && (
            <div className="judge-after">
              {answered ? (
                <>
                  <span className="muted" role="status">
                    {answered.votes === 1
                      ? "You're the first to answer"
                      : `${plural(answered.votes ?? 0, 'answer')} so far`}
                  </span>
                  <Button
                    kind="primary"
                    onClick={() => {
                      focus.current = true;
                      setAnswered(undefined);
                    }}
                  >
                    {left && given < goal ? 'Next' : 'Done'}
                  </Button>
                </>
              ) : (
                <span className="muted">Choose one to see how others answered.</span>
              )}
            </div>
          )}
        </div>
      ) : (
        (allowed || sheet.paused) &&
        !sheet.locked && (
          <div className="board-round">
            <p className="muted">
              {resting
                ? `You've judged ${given}.${inline && own && ownRound === round ? '' : ` Results ${until(round.closes)}.`}`
                : quiet}
            </p>
            <div className="actions board-next">
              {resting && (
                <Button
                  kind="secondary"
                  onClick={() => {
                    focus.current = true;
                    setGoal(given + SITTING);
                  }}
                >
                  {words.more}
                </Button>
              )}
              {done}
            </div>
          </div>
        )
      )}
      {!inline && own}
    </section>
  );
  return (
    <>
      {view}
      {!voting && showcase}
    </>
  );
}

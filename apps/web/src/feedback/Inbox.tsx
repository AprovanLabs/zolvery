import { useState } from 'react';
import { FEEDBACK, type Feedback, type FeedbackList, profilePath } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago } from '../app/format';
import { Link } from '../app/router';
import { Button, Load, Problem, Section, TextButton } from '../app/ui';
import { shortDay } from '../boards/format';
import { playPath } from '../play/model';
import { supplyPath } from '../supply/path';
import './feedback.css';

/** Shown before a moderator asks for the rest. */
const FIRST = 5;

function Item({ f, removed }: { f: Feedback; removed: () => void }) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const { width, height, scale } = f.viewport;
  return (
    <li className="card feedback-item" aria-label={`Feedback on ${f.game.name}`}>
      <div className="feedback-head">
        <h3>{f.game.gone ? f.game.name : <Link to={playPath(f.game.slug)}>{f.game.name}</Link>}</h3>
        <p>
          {f.by ? (
            <Link className="text-link" to={profilePath(f.by.id)}>
              {f.by.name}
            </Link>
          ) : (
            'Not signed in'
          )}{' '}
          · {ago(f.at)}
        </p>
      </div>
      {f.mistake && (
        <p className="feedback-kind">
          <span className="tag">Mistake</span>
          {f.mistake.day && !f.game.gone ? (
            <Link className="text-link" to={supplyPath(f.game.slug, f.mistake.day)}>
              Puzzle for {shortDay(f.mistake.day)}
            </Link>
          ) : (
            <span className="hint">Practice</span>
          )}
        </p>
      )}
      <p className="feedback-text">{f.text}</p>
      {f.shot && (
        <a className="feedback-shot" href={f.shot} target="_blank" rel="noreferrer">
          <img
            src={f.shot}
            alt={`Screenshot sent with feedback on ${f.game.name}`}
            loading="lazy"
          />
        </a>
      )}
      <p className="hint">
        {width} × {height}
        {scale !== 1 && ` at ${scale}x`} ·{' '}
        <span title={f.version}>
          Version {f.version.slice(0, 8)}
          {f.game.gone ? ' (game removed)' : f.current ? ' (current)' : ' (older)'}
        </span>
      </p>
      <Problem>{act.error}</Problem>
      <div className="actions">
        {asking ? (
          <>
            <Button
              disabled={act.busy}
              onClick={() =>
                act.run(async () => {
                  await api(`/feedback/${f.id}/delete`, {});
                  removed();
                })
              }
            >
              Confirm delete
            </Button>
            <Button kind="quiet" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button kind="quiet" onClick={() => setAsking(true)}>
            Delete
          </Button>
        )}
      </div>
    </li>
  );
}

const pathOf = (mistakes: boolean, before?: number | null) => {
  const q = [before && `before=${before}`, mistakes && 'mistakes=1'].filter(Boolean).join('&');
  return q ? `/feedback?${q}` : '/feedback';
};

function List({ first, mistakes }: { first: FeedbackList; mistakes: boolean }) {
  const [list, setList] = useState(first);
  const [all, setAll] = useState(false);
  const act = useAction();
  const shown = all ? list.items : list.items.slice(0, FIRST);
  const older = () => {
    if (!all) return setAll(true);
    act.run(async () => {
      const next = await api<FeedbackList>(pathOf(mistakes, list.more ?? undefined));
      setList((l) => ({ ...next, items: [...l.items, ...next.items] }));
    });
  };
  return (
    <Section
      title={mistakes ? 'Reported mistakes' : 'Feedback'}
      aside={list.total ? String(list.total) : undefined}
    >
      {shown.length ? (
        <ul className="feedback-list">
          {shown.map((f) => (
            <Item
              key={f.id}
              f={f}
              removed={() =>
                setList((l) => ({
                  ...l,
                  total: l.total - 1,
                  items: l.items.filter((i) => i.id !== f.id),
                }))
              }
            />
          ))}
        </ul>
      ) : (
        <p className="muted">
          {list.more
            ? 'Older feedback is still here.'
            : mistakes
              ? 'No mistakes reported. Players can report one under the result of a trivia or daily word game.'
              : `No feedback yet. Players can send it from a game page, and it stays here for ${FEEDBACK.keepDays} days.`}
        </p>
      )}
      <Problem>{act.error}</Problem>
      {(shown.length < list.items.length || list.more) && (
        <p className="feedback-more">
          <TextButton disabled={act.busy} onClick={older}>
            Show older feedback
          </TextButton>
        </p>
      )}
    </Section>
  );
}

export function Inbox({ mistakes = false }: { mistakes?: boolean }) {
  const loaded = useApi<FeedbackList>(pathOf(mistakes));
  return (
    <Load of={loaded} loading={null}>
      {(first) => <List first={first} mistakes={mistakes} />}
    </Load>
  );
}

import { useState } from 'react';
import {
  type Actor,
  can,
  type DailyContent,
  type GameDetail,
  hasArchive,
  offered,
} from 'zolvery/platform';
import { cadenceDay, cadenceOf, isDay, takesContent } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { CADENCE } from '../app/format';
import { filled, Slot } from '../app/registry';
import type { Params } from '../app/router';
import { admits } from '../app/shell';
import { Button, Load, Notice, Page, Problem, Section } from '../app/ui';
import { playPath } from '../play/model';
import { periodLabel, shortDay } from './format';
import { readContent, showContent } from './text';

export const suppliesContent = (actor: Actor, game: GameDetail) =>
  takesContent(game.manifest) &&
  (game.ownerId === null
    ? can(actor, 'moderate')
    : admits(true, actor) && can(actor, 'game.edit', game));

/** Whether the author may add past days to the game's archive. */
export const addsPastDays = (actor: Actor, game: GameDetail) =>
  filled('content.more') &&
  !game.hidden &&
  hasArchive(game.manifest) &&
  can(actor, 'game.author', game) &&
  (game.ownerId === null || admits(true, actor));

function Editor({ game }: { game: GameDetail }) {
  const { day: now, actor } = useSession();
  const cadence = cadenceOf(game.manifest);
  // Weekly games keep each week's content under its first day.
  const first = (d: string) => (isDay(d) ? cadenceDay(game.manifest, d) : d);
  const label = (d: string) => (cadence === 'day' ? shortDay(d) : periodLabel(cadence, d, false));
  const today = first(now);
  const path = `/games/${encodeURIComponent(game.slug)}/content`;
  const list = useLoad(path, () => api<DailyContent[]>(path), { keep: true });
  const [day, setDay] = useState(today);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, setError, run: act } = useAction();
  const clear = () => {
    setNote('');
    setError(null);
  };
  const run = (work: () => Promise<unknown>, done: string | ((out: any) => string)) =>
    act(async () => {
      setNote('');
      const out = await work();
      setNote(typeof done === 'string' ? done : done(out));
      list.retry();
    });

  return (
    <main className="column">
      <Section title={`${CADENCE[cadence].label} content`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              async () => api(`${path}/${day}`, { content: readContent(text) }, 'PUT'),
              (d: DailyContent) =>
                d.held
                  ? `Sent ${label(day)} for review. Players get it once it's approved.`
                  : `Saved ${label(day)}.`,
            );
          }}
        >
          <label className="field">
            <span>{cadence === 'day' ? 'Day' : `Any day of the ${cadence}`}</span>
            <input
              type="date"
              required
              min={today}
              value={day}
              onChange={(e) => setDay(first(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Content</span>
            <textarea
              required
              rows={6}
              value={text}
              placeholder="Text or JSON"
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="actions board-actions">
            <Button kind="primary" type="submit" disabled={busy || !text.trim()}>
              Save content
            </Button>
            <Problem>{error}</Problem>
            {note && (
              <p className="muted" role="status">
                {note}
              </p>
            )}
          </div>
        </form>
      </Section>
      {offered(actor, 'game.author', game) && !game.hidden && (
        <Slot name="content.add" props={{ game, changed: list.retry }} />
      )}
      <Section title="Scheduled">
        <Load of={list}>
          {(days) =>
            days.length ? (
              days.map((d) => (
                <div className="board-day" key={d.day}>
                  <b>{label(d.day)}</b>
                  {d.held && <small className="tag">In review</small>}
                  <span>{showContent(d.content)}</span>
                  <Button
                    kind="quiet"
                    aria-label={`Edit ${label(d.day)}`}
                    onClick={() => {
                      setDay(d.day);
                      setText(showContent(d.content));
                      clear();
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    kind="quiet"
                    disabled={busy}
                    aria-label={`Remove ${label(d.day)}`}
                    onClick={() =>
                      run(() => api(`${path}/${d.day}`, {}, 'DELETE'), `Removed ${label(d.day)}.`)
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))
            ) : (
              <p className="muted">
                {game.manifest.daily?.generated
                  ? 'Nothing scheduled. The game makes its own content.'
                  : `Nothing scheduled. Players can play only on ${cadence}s with content.`}
              </p>
            )
          }
        </Load>
      </Section>
      {addsPastDays(actor, game) && <Slot name="content.more" props={{ game }} />}
    </main>
  );
}

export function ContentPage({ params }: { params: Params }) {
  const { actor } = useSession();
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  const back = { to: playPath(params.slug), label: 'Back to game' };
  const g = game.status === 'ready' ? game.data : undefined;
  return (
    <Page narrow title={g?.manifest.name} icon={g?.icon} back={back}>
      <Load of={game}>
        {(g) =>
          suppliesContent(actor, g) ? (
            <Editor game={g} />
          ) : addsPastDays(actor, g) ? (
            <main className="column">
              <Slot name="content.more" props={{ game: g }} />
            </main>
          ) : !takesContent(g.manifest) ? (
            <Notice title="No daily content">This game doesn't use daily content.</Notice>
          ) : (
            <Notice title="Daily content is private">Only this game's maker can see it.</Notice>
          )
        }
      </Load>
    </Page>
  );
}

import { useState } from 'react';
import { type Actor, can, type DailyContent, type GameDetail } from 'zolvery/platform';
import { type Json, takesContent } from 'zolvery/runtime';
import { api, useApi, useLoad, useSession } from '../app/api';
import type { Params } from '../app/router';
import { Button, Load, Notice, Page, Section } from '../app/ui';
import { playPath } from '../play/model';
import { shortDay } from './format';

export const suppliesContent = (actor: Actor, game: GameDetail) =>
  takesContent(game.manifest) &&
  (game.ownerId === null ? can(actor, 'moderate') : can(actor, 'game.edit', game));

const show = (c: Json) => {
  if (typeof c === 'string') {
    try {
      if (read(c) === c) return c;
    } catch {}
  }
  return JSON.stringify(c, null, 2);
};

/** Plain text stays text; anything that looks like JSON must parse. */
function read(text: string): Json {
  const t = text.trim();
  if (/^[[{"]/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      throw new Error("That JSON isn't valid");
    }
  }
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

function Editor({ game }: { game: GameDetail }) {
  const { day: today } = useSession();
  const path = `/games/${encodeURIComponent(game.slug)}/content`;
  const list = useLoad(path, () => api<DailyContent[]>(path), { keep: true });
  const [day, setDay] = useState(today);
  const [text, setText] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote(undefined);
    try {
      await work();
      setNote({ ok: true, text: done });
      list.retry();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="boards-page">
      <Section title="Daily content">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              async () => api(`${path}/${day}`, { content: read(text) }, 'PUT'),
              `Saved ${shortDay(day)}.`,
            );
          }}
        >
          <label className="field">
            <span>Day</span>
            <input
              type="date"
              required
              min={today}
              value={day}
              onChange={(e) => setDay(e.target.value)}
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
          <div className="board-actions">
            <Button kind="primary" type="submit" disabled={busy || !text.trim()}>
              Save content
            </Button>
            {note && (
              <p
                className={note.ok ? 'board-note' : 'board-error'}
                role={note.ok ? 'status' : 'alert'}
              >
                {note.text}
              </p>
            )}
          </div>
        </form>
      </Section>
      <Section title="Scheduled">
        <Load of={list}>
          {(days) =>
            days.length ? (
              days.map((d) => (
                <div className="board-day" key={d.day}>
                  <b>{shortDay(d.day)}</b>
                  <span>{show(d.content)}</span>
                  <Button
                    kind="quiet"
                    aria-label={`Edit ${shortDay(d.day)}`}
                    onClick={() => {
                      setDay(d.day);
                      setText(show(d.content));
                      setNote(undefined);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    kind="quiet"
                    disabled={busy}
                    aria-label={`Remove ${shortDay(d.day)}`}
                    onClick={() =>
                      run(
                        () => api(`${path}/${d.day}`, {}, 'DELETE'),
                        `Removed ${shortDay(d.day)}.`,
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))
            ) : (
              <p className="board-note">
                {game.manifest.daily?.generated
                  ? 'Nothing scheduled. The game makes its own content.'
                  : 'Nothing scheduled. Players can play only on days with content.'}
              </p>
            )
          }
        </Load>
      </Section>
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

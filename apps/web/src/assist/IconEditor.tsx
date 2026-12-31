// The game's icon above the conversation, and the dialog for redrawing it.
import { useRef, useState } from 'react';
import { type AssistStatus, iconOf, type SourceFile } from 'zolvery/platform';
import type { EditorHandle } from '../app/features';
import { Button, Dialog, GameIcon, Problem, TextButton } from '../app/ui';
import { dataUrl } from '../editor/Files';
import { Balance, Composer, cancel, cost, Flag, stopped, type useTalk, Working } from './parts';

const IDEAS = [
  { label: 'Simpler', text: 'Make it simpler and bolder so it reads better when small.' },
  { label: 'New color', text: 'Give it a different color. Keep everything else the same.' },
  { label: 'Playful', text: 'Make it more playful.' },
];

const urlOf = (path: string, f: SourceFile | null | undefined) => (f ? dataUrl(path, f) : null);

export function IconEditor({
  handle,
  talk,
  status,
  update,
  elsewhere,
}: {
  handle: EditorHandle;
  talk: ReturnType<typeof useTalk>;
  status: AssistStatus;
  update: (s: AssistStatus) => void;
  /** True while AI is changing the game itself. */
  elsewhere: boolean;
}) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const { jobs, put, prompt, setPrompt, act, keep, live, open, fits, waiting } = talk;
  const { files, draft } = handle;
  const path = iconOf(files);
  const now = path ? urlOf(path, files[path]) : null;
  const uploaded = !!path && path !== 'icon.svg';
  const next = open
    ? urlOf('icon.svg', open.changes!.find((c) => c.path === 'icon.svg')?.after)
    : null;
  const newest = jobs.find((j) => !stopped(j));
  // What came of the latest request, when it brought no icon to choose.
  const said = newest && !open && !waiting && !newest.accepted && !newest.discarded ? newest : null;
  const close = () => setShown(false);

  const note = waiting
    ? 'Drawing…'
    : open
      ? 'A new icon is ready to review'
      : now
        ? 'Shown wherever your game is listed'
        : 'No icon yet';
  // An uploaded picture can't be edited, only replaced by a drawing.
  const editable = !!next || (!!now && !uploaded);

  return (
    <>
      <div className="ai-icon-row">
        <GameIcon src={next ?? now} name={draft.name} size={40} />
        <div>
          <b>Icon</b>
          <span className="hint">{note}</span>
        </div>
        <Button kind={open ? 'secondary' : 'quiet'} onClick={() => setShown(true)}>
          {open || waiting
            ? 'View icon'
            : uploaded
              ? 'Replace icon'
              : now
                ? 'Edit icon'
                : 'Add icon'}
        </Button>
      </div>
      {shown && (
        <Dialog
          title="Game icon"
          onClose={close}
          footer={
            open ? (
              <>
                <Button
                  kind="quiet"
                  disabled={keep.busy || waiting}
                  onClick={() => talk.discard(open)}
                >
                  Discard
                </Button>
                <Button
                  kind="primary"
                  disabled={!fits || keep.busy || waiting}
                  onClick={async () => {
                    if (await talk.accept(open)) close();
                  }}
                >
                  Keep icon
                </Button>
              </>
            ) : undefined
          }
        >
          <div className="ai-icon-stage" data-busy={waiting || undefined}>
            {open && now && (
              <figure>
                <GameIcon src={now} name={draft.name} size={64} />
                <figcaption className="hint">Now</figcaption>
              </figure>
            )}
            <figure>
              <GameIcon src={next ?? now} name={draft.name} size={128} />
              {open && <figcaption className="hint">New</figcaption>}
            </figure>
            {(next ?? now) && (
              <figure>
                <GameIcon src={next ?? now} name={draft.name} size={30} />
                <figcaption className="hint">Small</figcaption>
              </figure>
            )}
          </div>

          {waiting ? (
            <Working job={live} icon onStop={() => live && void cancel(live.id).catch(() => {})} />
          ) : open ? (
            <section className="ai-reply" aria-label="Proposed icon">
              <div className="ai-said">
                <p>{open.summary || 'Here is a new icon.'}</p>
                <Flag job={open} drop={() => talk.discard(open)} />
              </div>
              {!fits && (
                <p className="mk-error" role="alert">
                  The icon changed since you asked. Discard this and ask again.
                </p>
              )}
              {cost(open) && <p className="hint">{cost(open)}</p>}
            </section>
          ) : said ? (
            <div className="ai-reply">
              <div className="ai-said">
                {said.status === 'failed' ? (
                  <p className="mk-error" role="alert">
                    {said.error ?? 'Something went wrong.'}
                  </p>
                ) : (
                  <p>{said.summary || 'Nothing changed.'}</p>
                )}
                <Flag job={said} drop={() => put({ ...said, reportable: undefined })} />
              </div>
              {cost(said) && <p className="hint">{cost(said)}</p>}
            </div>
          ) : (
            <p className="muted">
              {editable
                ? 'Describe what to change, or try a different one.'
                : uploaded
                  ? "This icon is an uploaded picture. AI can't edit it, but it can draw a new one to replace it."
                  : 'Describe an icon for your game, or let AI pick one.'}
              {talk.undoable && (
                <>
                  {' '}
                  <TextButton onClick={() => talk.undo('Took back the icon')}>
                    {talk.undoable.changes!.every((c) => c.before === null)
                      ? 'Remove this icon'
                      : 'Go back to the previous one'}
                  </TextButton>
                </>
              )}
            </p>
          )}
          <Problem>{keep.error ?? act.error}</Problem>
          {!waiting &&
            (elsewhere ? (
              <p className="hint">You can change the icon once AI finishes changing the game.</p>
            ) : (
              <Composer
                status={status}
                update={update}
                value={prompt}
                set={setPrompt}
                send={(text) => void talk.send(text)}
                busy={keep.busy}
                icon={{ blank: editable ? 'Try another' : 'Draw an icon', quiet: !!open }}
                label="Describe the icon"
                placeholder={editable ? 'Make it blue and add a crown…' : 'A frog on a lily pad…'}
                action={editable ? 'Redraw' : 'Draw icon'}
                ideas={editable ? IDEAS : undefined}
                box={box}
              />
            ))}
          {status.credits && <Balance credits={status.credits} />}
        </Dialog>
      )}
    </>
  );
}

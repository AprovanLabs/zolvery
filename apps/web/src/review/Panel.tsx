// Where a maker's game stands with review.
import { useState } from 'react';
import { offered, type ReviewState, type Submission, submitPath } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import type { EditorHandle } from '../app/features';
import { ago, plural } from '../app/format';
import { navigate } from '../app/router';
import { Button, ButtonLink, Dialog, Load, Problem, Section } from '../app/ui';
import { contentPage, playPath } from '../play/model';
import { makerPath, reviews, sharedGames } from './data';
import { STATUS, subject } from './model';
import { Invites } from './share';

export const reviewState = (id: string, version?: number) =>
  api<ReviewState>(`${makerPath(id)}/review${version ? `?version=${version}` : ''}`);

export function forget() {
  reviews.forget();
  sharedGames.forget();
}

function explain(s: Submission, state: ReviewState) {
  switch (s.status) {
    case 'open':
      if (s.kind === 'content')
        return `${plural(state.held, 'day')} of daily content ${state.held === 1 ? 'is' : 'are'} waiting for a reviewer.`;
      return state.listed
        ? `Players keep the approved version while a reviewer looks at version ${s.number}.`
        : `A reviewer will play version ${s.number}. You can keep editing meanwhile.`;
    case 'approved':
      if (s.kind === 'content') return 'Your daily content is live.';
      return state.listed
        ? `Version ${s.number} was approved.`
        : `Version ${s.number} was approved before. Submit the game again to list it.`;
    case 'changes':
      return s.kind === 'content'
        ? 'The reviewer asked for changes to your daily content. Upload it again when ready.'
        : 'The reviewer asked for changes. Submit again when they are done.';
    case 'declined':
      return s.kind === 'content'
        ? 'The reviewer declined your daily content.'
        : 'The reviewer declined to list this version.';
    case 'delisted':
      return 'A reviewer took this game out of the public catalog. You can submit it again.';
    default:
      return '';
  }
}

/** The latest submission and what the reviewer said. */
export function Standing({
  id,
  state,
  changed,
}: {
  id: string;
  state: ReviewState;
  changed: () => void;
}) {
  const { busy, error, run } = useAction();
  const s = state.latest;
  if (!s) return null;
  return (
    <div className="rv-standing" data-status={s.status}>
      <div className="rv-standing-head">
        <b>{STATUS[s.status]}</b>
        <small>
          {s.status !== 'delisted' && `${subject(s)} · `}
          {ago(s.decidedAt ?? s.submittedAt)}
        </small>
      </div>
      <p>{explain(s, state)}</p>
      {s.reply && (
        <blockquote className="rv-note">
          <small>From the reviewer</small>
          {s.reply}
        </blockquote>
      )}
      {s.status === 'open' && (
        <div className="actions">
          <Button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api(`${makerPath(id)}/withdraw`, {});
                forget();
                changed();
              })
            }
          >
            {s.kind === 'content' ? 'Discard content' : 'Withdraw'}
          </Button>
        </div>
      )}
      <Problem>{error}</Problem>
    </div>
  );
}

export function Unlist({ id, name, done }: { id: string; name: string; done: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <>
      <Button kind="quiet" onClick={() => setOpen(true)}>
        Unlist game
      </Button>
      {open && (
        <Dialog title={`Unlist ${name}?`} onClose={() => setOpen(false)}>
          <p className="muted">
            The game becomes private again, and only players you invite can reach it. Listing it
            again needs a new review and starts its leaderboards fresh.
          </p>
          <Problem>{error}</Problem>
          <Button
            kind="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api(`${makerPath(id)}/unlist`, {});
                forget();
                setOpen(false);
                done();
              })
            }
          >
            Unlist
          </Button>
        </Dialog>
      )}
    </>
  );
}

/** The review section of the editor's Publish panel. */
export function Panel({ draft, files, save, refresh }: EditorHandle) {
  const { actor } = useSession();
  const loaded = useLoad(
    `${draft.id}:${draft.live}:${draft.listed}:${draft.seq}`,
    () => reviewState(draft.id),
    { keep: true },
  );
  const [inviting, setInviting] = useState(false);
  const act = useAction();
  const may = offered(actor, 'game.submit', draft);
  const changed = () => {
    loaded.retry();
    void refresh?.();
  };
  const submit = () =>
    act.run(async () => {
      await save();
      navigate(submitPath(draft.id));
    });
  return (
    <Load of={loaded}>
      {(state) => {
        const waiting = state.latest?.status === 'open' && state.latest.kind === 'game';
        const same =
          state.current &&
          Object.keys(files).length === Object.keys(draft.files).length &&
          Object.keys(files).every((f) => files[f] === draft.files[f]);
        return (
          <>
            {draft.slug && !state.listed && may && (
              <Section title="Players">
                <p className="muted">
                  {state.players
                    ? `${plural(state.players, 'player')} can play this game.`
                    : 'Only you can play this game so far.'}
                </p>
                <Button onClick={() => setInviting(true)}>Invite players</Button>
                {inviting && (
                  <Dialog
                    title={`Invite to ${draft.name}`}
                    onClose={() => {
                      setInviting(false);
                      loaded.retry();
                    }}
                  >
                    <Invites slug={draft.slug} name={draft.name} />
                  </Dialog>
                )}
              </Section>
            )}
            <Section title={state.listed ? 'Public catalog' : 'List publicly'}>
              {state.unlisted && (
                <p className="muted">
                  A moderator unlisted this game. Only you and moderators can play it until a
                  moderator relists it. Its leaderboards are kept, and updates still need review.
                </p>
              )}
              {state.listed && !state.unlisted && (
                <p className="muted">
                  Version {draft.live} is in the public catalog. Updates go live once a reviewer
                  approves them.{same && !waiting && ' Edit the game to submit one.'}
                </p>
              )}
              {!state.listed && !state.latest && (
                <p className="muted">
                  A reviewer plays your game before everyone on Zolvery can find it.
                </p>
              )}
              <Standing id={draft.id} state={state} changed={changed} />
              {!may && state.listed && (
                <p className="muted">A moderator hid this game, so it can't be updated now.</p>
              )}
              <Problem>{act.error}</Problem>
              <div className="actions">
                {may && !waiting && !same && (
                  <Button
                    kind={state.listed || (draft.live && !draft.changed) ? 'primary' : 'secondary'}
                    disabled={act.busy}
                    onClick={submit}
                  >
                    {state.listed ? 'Submit update' : 'Submit for review'}
                  </Button>
                )}
                {state.listed && draft.slug && (
                  <ButtonLink kind="secondary" to={playPath(draft.slug)}>
                    Play
                  </ButtonLink>
                )}
                {state.held > 0 && draft.slug && (
                  <ButtonLink kind="quiet" to={contentPage(draft.slug)}>
                    Daily content
                  </ButtonLink>
                )}
                {state.listed && !state.unlisted && offered(actor, 'game.delete', draft) && (
                  <Unlist id={draft.id} name={draft.name} done={changed} />
                )}
              </div>
            </Section>
          </>
        );
      }}
    </Load>
  );
}

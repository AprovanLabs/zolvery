// The maker's page for sharing a game and submitting it for review.
import { useMemo, useState } from 'react';
import {
  type CheckReport,
  type CheckResult,
  type Draft,
  iconOf,
  needsPlaythrough,
  offered,
  type Playthrough,
  REVIEW_LIMITS,
  type ReviewState,
  restartedBoards,
  type ScanBuild,
  type SubmitRequest,
  type SubmitResult,
} from 'zolvery/platform';
import { takesContent } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, useLoad, useSession } from '../app/api';
import { plural } from '../app/format';
import { localRules } from '../app/local';
import { Slot } from '../app/registry';
import { type Params, useSearch } from '../app/router';
import {
  Button,
  ButtonLink,
  GameIcon,
  Load,
  Page,
  Problem,
  Section,
  SwitchRow,
  TextButton,
} from '../app/ui';
import { MakersOnly } from '../editor/common';
import { Report, Restarts } from '../editor/Panels';
import { contentPage, playPath } from '../play/model';
import { editorPath, makerPath } from './data';
import { needsContent } from './model';
import { forget, reviewState, Standing, Unlist } from './Panel';
import { Invites } from './share';
import { LayoutCheck, Trial } from './Trial';

/** What a listing needs, checked before the server is asked. */
function missing(draft: Draft, build: ScanBuild) {
  return [
    !iconOf(draft.files) && 'An icon named icon.svg, icon.png, or icon.webp',
    !build.manifest.description.trim() && 'A description in defineGame',
    !(typeof draft.files['rules.md'] === 'string' && draft.files['rules.md'].trim()) &&
      'Rules in rules.md',
  ].filter((x): x is string => !!x);
}

function Recorder({
  build,
  play,
  set,
}: {
  build: ScanBuild;
  play: Playthrough | null;
  set: (p: Playthrough | null) => void;
}) {
  const rules = useMemo(() => localRules(build.rules), [build]);
  const [open, setOpen] = useState(!play);
  const [long, setLong] = useState(false);
  const many = build.manifest.seats.max > 1;
  return (
    <Section title="Playthrough">
      {open ? (
        <div className="rv-group">
          <p className="muted">
            This game has no bot, so play one full match to show that it ends.
            {many && ' You take every seat.'}
          </p>
          {long && (
            <Problem>That match was too long. Play one under {REVIEW_LIMITS.moves} moves.</Problem>
          )}
          <div className="rv-board">
            <Trial
              frame={build.frame}
              manifest={build.manifest}
              rules={rules}
              content={build.content}
              onFinish={(p) => {
                const fits = p.moves.length <= REVIEW_LIMITS.moves;
                setLong(!fits);
                if (!fits) return;
                set(p);
                setOpen(false);
              }}
            />
          </div>
          {play && <TextButton onClick={() => setOpen(false)}>Keep the earlier one</TextButton>}
        </div>
      ) : (
        <div className="rv-done" role="status">
          <span>Recorded a match of {plural(play?.moves.length ?? 0, 'move')}.</span>
          <TextButton onClick={() => setOpen(true)}>Record another</TextButton>
        </div>
      )}
    </Section>
  );
}

function Form({
  draft,
  state,
  version,
  build,
  done,
}: {
  draft: Draft;
  state: ReviewState;
  version?: number;
  build: ScanBuild;
  done: () => void;
}) {
  const m = build.manifest;
  const [note, setNote] = useState('');
  const [reset, setReset] = useState(false);
  const [play, setPlay] = useState(build.playthrough);
  const [layout, setLayout] = useState<CheckResult[]>();
  const [report, setReport] = useState<CheckReport | null>(null);
  const { busy, error, run } = useAction();
  const back = <ButtonLink to={editorPath(draft.id)}>Back to the editor</ButtonLink>;

  if (m.realtime)
    return (
      <Section title="Review">
        <p className="muted">
          Real-time action games aren't listed for now. You can still share this one privately.
        </p>
      </Section>
    );
  const lacks = version ? [] : missing(draft, build);
  if (lacks.length)
    return (
      <Section title="Before you submit">
        <div className="rv-group">
          <p className="muted">Every game in the public catalog needs these:</p>
          <ul className="rv-lacks">
            {lacks.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="actions">{back}</div>
        </div>
      </Section>
    );
  if (needsContent(m) && !build.content)
    return (
      <Section title="Before you submit">
        <div className="rv-group">
          <p className="muted">
            {draft.slug
              ? 'Add daily content for today or a later day, so the reviewer can play.'
              : 'Publish this game privately, then add daily content so the reviewer can play.'}
          </p>
          <div className="actions">
            {draft.slug ? (
              <ButtonLink to={contentPage(draft.slug)}>Add daily content</ButtonLink>
            ) : (
              back
            )}
          </div>
        </div>
      </Section>
    );

  const records = needsPlaythrough(m);
  const canReset = state.listed && m.boards.length > 0;
  const restarts =
    canReset && !reset && draft.boards ? restartedBoards(draft.boards, m.boards) : [];
  const submit = () =>
    run(async () => {
      setReport(null);
      const body: SubmitRequest = {
        seq: draft.seq,
        note,
        reset: canReset && reset,
        number: version,
        playthrough: records && play ? play : undefined,
        layout,
      };
      const r = await api<SubmitResult>(`${makerPath(draft.id)}/submit`, body);
      if (!r.ok) return setReport(r.report);
      forget();
      done();
    });

  return (
    <>
      {records && <Recorder build={build} play={play} set={setPlay} />}
      <Section title="Layout">
        <div className="rv-group">
          <LayoutCheck
            build={async () => ({ ...build, playthrough: play })}
            onResult={setLayout}
            hint="Warnings are advice. You can submit anyway."
          />
        </div>
      </Section>
      <Slot name="review.submit" props={{ draft }} />
      <Section title="Submit for review">
        <form
          className="rv-group"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="muted">
            {state.listed
              ? `Players keep version ${draft.live} until a reviewer approves ${version ? `version ${version}` : 'this update'}.`
              : 'A reviewer plays this version and reads its code. Once approved, anyone can play and remix it, and leaderboards from testing start fresh.'}
            {takesContent(m) &&
              build.content &&
              ' Your upcoming daily content is reviewed with it.'}
          </p>
          <label className="field">
            <span>Note for the reviewer (optional)</span>
            <textarea
              rows={3}
              value={note}
              maxLength={REVIEW_LIMITS.note}
              placeholder={state.listed ? 'What changed?' : 'Anything the reviewer should know'}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Restarts list={restarts} />
          {canReset && (
            <SwitchRow
              label="Start leaderboards fresh"
              hint="Choose this if scoring changed."
              on={reset}
              onChange={setReset}
            />
          )}
          <Problem>{error}</Problem>
          {report && (
            <>
              <Problem>Fix these problems, then submit again.</Problem>
              <Report report={report} />
            </>
          )}
          <div className="actions">
            <Button kind="primary" type="submit" disabled={busy || (records && !play)}>
              {busy ? 'Checking your game…' : 'Submit for review'}
            </Button>
            {report && (
              <ButtonLink kind="quiet" to={editorPath(draft.id)}>
                Back to the editor
              </ButtonLink>
            )}
          </div>
          {busy && (
            <p className="hint" role="status">
              This can take up to half a minute.
            </p>
          )}
        </form>
      </Section>
    </>
  );
}

function Built(props: { draft: Draft; state: ReviewState; version?: number; done: () => void }) {
  const { draft, version } = props;
  const built = useLoad(`${draft.id}:${draft.seq}:${version}`, () =>
    api<ScanBuild>(`${makerPath(draft.id)}/scan`, { number: version }),
  );
  if (built.status === 'error' && built.error instanceof ApiFailure && built.error.status === 422)
    return (
      <Section title="Before you submit">
        <div className="rv-group">
          <Problem>This game doesn't build: {built.error.message}</Problem>
          <div className="actions">
            <ButtonLink to={editorPath(draft.id)}>Back to the editor</ButtonLink>
          </div>
        </div>
      </Section>
    );
  return <Load of={built}>{(build) => <Form {...props} build={build} />}</Load>;
}

function Manage({ id, version }: { id: string; version?: number }) {
  const { actor } = useSession();
  const loaded = useLoad(
    `${id}:${version}`,
    () => Promise.all([api<Draft>(makerPath(id)), reviewState(id, version)]),
    { keep: true },
  );
  const [sent, setSent] = useState(false);
  return (
    <Load of={loaded}>
      {([draft, state]) => {
        const waiting = state.latest?.status === 'open' && state.latest.kind === 'game';
        const may = offered(actor, 'game.submit', draft);
        return (
          <>
            <header className="rv-head">
              <GameIcon src={draft.icon} name={draft.name} size={52} />
              <div>
                <h1 className="heading">{draft.name}</h1>
                <p className="muted">
                  {state.listed
                    ? `${state.unlisted ? 'Unlisted' : 'Listed'} · Version ${draft.live}`
                    : draft.live
                      ? `Private · Version ${draft.live}`
                      : 'Draft'}
                </p>
              </div>
            </header>
            {sent && waiting && (
              <div className="card rv-sent" role="status">
                <h3>Submitted for review</h3>
                <p className="muted">You'll find the reviewer's answer here and in the editor.</p>
                <div className="actions">
                  <ButtonLink to={editorPath(id)}>Back to the editor</ButtonLink>
                  {draft.slug && (
                    <ButtonLink kind="secondary" to={playPath(draft.slug)}>
                      Play
                    </ButtonLink>
                  )}
                </div>
              </div>
            )}
            {state.latest && (
              <Section title="Review">
                <Standing
                  id={id}
                  state={state}
                  changed={() => {
                    setSent(false);
                    loaded.retry();
                  }}
                />
              </Section>
            )}
            {!may ? (
              <Section title="Submit for review">
                <p className="muted">A moderator hid this game, so it can't be submitted now.</p>
              </Section>
            ) : waiting ? null : state.current ? (
              <Section title="Submit an update">
                <div className="rv-group">
                  <p className="muted">
                    Nothing has changed since version {draft.live}. Edit the game to submit an
                    update.
                  </p>
                  <div className="actions">
                    <ButtonLink to={editorPath(id)}>Open the editor</ButtonLink>
                  </div>
                </div>
              </Section>
            ) : (
              <Built
                draft={draft}
                state={state}
                version={version}
                done={() => {
                  setSent(true);
                  loaded.retry();
                  scrollTo(0, 0);
                }}
              />
            )}
            {may && (waiting || state.current) && <Slot name="review.submit" props={{ draft }} />}
            {draft.slug && !state.listed && may && (
              <Section title="Sharing">
                <Invites slug={draft.slug} name={draft.name} />
              </Section>
            )}
            {state.listed && !state.unlisted && offered(actor, 'game.delete', draft) && (
              <Section title="Leave the catalog">
                <div className="rv-group">
                  <p className="muted">Make this game private again.</p>
                  <div className="actions rv-quiet">
                    <Unlist id={id} name={draft.name} done={loaded.retry} />
                  </div>
                </div>
              </Section>
            )}
          </>
        );
      }}
    </Load>
  );
}

export function SubmitPage({ params }: { params: Params }) {
  const version = Number(new URLSearchParams(useSearch()).get('version')) || undefined;
  return (
    <Page narrow back={{ to: editorPath(params.id), label: 'Editor' }}>
      <main className="column mk rv-page">
        <MakersOnly invited>
          <Manage key={`${params.id}:${version}`} id={params.id} version={version} />
        </MakersOnly>
      </main>
    </Page>
  );
}

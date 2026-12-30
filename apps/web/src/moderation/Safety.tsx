import { useState } from 'react';
import {
  can,
  type DirectAction,
  type NewReport,
  REASONS,
  REPORT_ACTION,
  REPORT_NOTE_MAX,
  type Reason,
  type TargetKind,
} from 'zolvery/platform';
import { Problem, useAction } from '../account/parts';
import { api, useSession } from '../app/api';
import { Button, Dialog, Icon, type IconName } from '../app/ui';
import '../play/play.css';
import { useBlocks } from './blocks';
import type { About } from './index';

export const HIDES: Record<TargetKind, string> = {
  game: "Players won't see or play this game. Its maker still can.",
  entry: 'This result leaves the leaderboard for everyone.',
  player:
    "Their profile, results, and games disappear for other players, they leave their online tables, and they can't play ranked or online or make games.",
};
export const BLOCKS_TEXT =
  "You won't see their results, entries, or games, or share an online table. We don't notify them.";

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function Choice({
  icon,
  label,
  hint,
  onClick,
}: {
  icon: IconName;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="mod-choice" onClick={onClick}>
      <Icon name={icon} size={18} />
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
    </button>
  );
}

function Confirm({
  text,
  action,
  run,
  back,
}: {
  text: string;
  action: string;
  run: () => Promise<unknown>;
  back: () => void;
}) {
  const act = useAction();
  return (
    <>
      <p className="mod-text">{text}</p>
      <Problem>{act.error}</Problem>
      <div className="acct-actions">
        <Button kind="primary" disabled={act.busy} onClick={() => act.run(run)}>
          {action}
        </Button>
        <Button kind="quiet" onClick={back}>
          Back
        </Button>
      </div>
    </>
  );
}

export function Safety({ about, onClose }: { about: About; onClose: () => void }) {
  const { actor } = useSession();
  const blocks = useBlocks();
  const [step, setStep] = useState<'menu' | 'report' | 'block' | 'hide' | 'sent'>('menu');
  const [reason, setReason] = useState<Reason | ''>('');
  const [note, setNote] = useState('');
  const [also, setAlso] = useState(false);
  const act = useAction();
  const { target, person, title } = about;
  const r = { ownerId: person?.id ?? null };
  const blocked = blocks.has(person?.id);
  const mayBlock = !!person && can(actor, 'player.block', r);
  const mayHide =
    can(actor, 'moderate') && !about.hideElsewhere && (target.kind !== 'game' || !!person);
  const noun =
    target.kind === 'entry' ? (about.anonymous || about.example ? 'entry' : 'result') : target.kind;
  const back = () => {
    act.setError(null);
    setStep('menu');
  };
  // Reloading a board removes this row, so the dialog closes first.
  const finish = (after = about.changed) => {
    onClose();
    after?.();
  };
  const moderate = async (hidden: boolean) => {
    const body: DirectAction = { target, hidden };
    await api('/moderation/act', body);
    finish(about.moderated ?? about.changed);
  };

  if (step === 'sent')
    return (
      <Dialog title="Thanks for telling us" onClose={() => finish(also ? about.changed : () => {})}>
        <p className="mod-text">
          A moderator will look at your report.
          {also && person && ` You also blocked ${person.name}.`}
        </p>
        <Button kind="primary" onClick={() => finish(also ? about.changed : () => {})}>
          Done
        </Button>
      </Dialog>
    );

  if (step === 'report')
    return (
      <Dialog title={`Report ${title}`} onClose={onClose}>
        <form
          className="mod-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason) return;
            act.run(async () => {
              const body: NewReport = { target, reason, note, ...(also ? { block: true } : {}) };
              await api('/reports', body);
              if (also) await blocks.reload();
              setStep('sent');
            });
          }}
        >
          <fieldset className="mod-reasons">
            <legend>What's wrong?</legend>
            {(Object.keys(REASONS) as Reason[]).map((k) => (
              <label key={k}>
                <input
                  type="radio"
                  name="reason"
                  checked={reason === k}
                  onChange={() => setReason(k)}
                />
                {REASONS[k]}
              </label>
            ))}
          </fieldset>
          <label className="field">
            Details (optional)
            <textarea
              rows={2}
              maxLength={REPORT_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {mayBlock && !blocked && (
            <label className="kv setup-row">
              <span>Also block {person.name}</span>
              <input
                className="switch"
                type="checkbox"
                role="switch"
                aria-checked={also}
                checked={also}
                onChange={(e) => setAlso(e.target.checked)}
              />
            </label>
          )}
          {also && about.consequence && <p className="acct-hint">{about.consequence}</p>}
          <p className="acct-hint">Only moderators see who sent a report.</p>
          <Problem>{act.error}</Problem>
          <div className="acct-actions">
            <Button type="submit" kind="primary" disabled={!reason || act.busy}>
              Send report
            </Button>
            <Button kind="quiet" onClick={back}>
              Back
            </Button>
          </div>
        </form>
      </Dialog>
    );

  if (step === 'block' && person)
    return (
      <Dialog title={`Block ${person.name}?`} onClose={onClose}>
        <Confirm
          text={`${about.consequence ? `${about.consequence} ` : ''}${BLOCKS_TEXT} You can unblock them from your account.`}
          action="Block"
          back={back}
          run={async () => {
            await blocks.set(person.id, true);
            finish();
          }}
        />
      </Dialog>
    );

  if (step === 'hide')
    return (
      <Dialog title={`Hide ${title}?`} onClose={onClose}>
        <Confirm
          text={`${HIDES[target.kind]} You can restore it from Moderation.`}
          action={`Hide ${noun}`}
          back={back}
          run={() => moderate(true)}
        />
      </Dialog>
    );

  return (
    <Dialog title={capital(title)} onClose={onClose}>
      <div className="mod-choices">
        {can(actor, REPORT_ACTION[target.kind], r) && !about.hidden && (
          <Choice
            icon="flag"
            label={`Report ${noun}`}
            hint="Ask a moderator to take a look."
            onClick={() => setStep('report')}
          />
        )}
        {mayBlock &&
          (blocked ? (
            <Choice
              icon="block"
              label={`Unblock ${person.name}`}
              hint="See their results and games and play with them again."
              onClick={() =>
                act.run(async () => {
                  await blocks.set(person.id, false);
                  finish();
                })
              }
            />
          ) : (
            <Choice
              icon="block"
              label={`Block ${person.name}`}
              hint={BLOCKS_TEXT}
              onClick={() => setStep('block')}
            />
          ))}
        {mayHide &&
          (about.hidden ? (
            <Choice
              icon="shield"
              label={`Restore ${noun}`}
              hint="Show it to everyone again."
              onClick={() => act.run(() => moderate(false))}
            />
          ) : (
            <Choice
              icon="shield"
              label={`Hide ${noun}`}
              hint={HIDES[target.kind]}
              onClick={() => setStep('hide')}
            />
          ))}
      </div>
      {about.example && <p className="acct-hint">This example comes from the game itself.</p>}
      {about.anonymous && (
        <p className="acct-hint">
          Entries are anonymous while voting is open. You can block an author from the standings.
        </p>
      )}
      <Problem>{act.error}</Problem>
    </Dialog>
  );
}

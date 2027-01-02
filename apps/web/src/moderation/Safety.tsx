import { type ReactNode, useState } from 'react';
import {
  can,
  type DirectAction,
  type NewReport,
  picturePath,
  REASONS,
  REPORT_ACTION,
  REPORT_NOTE_MAX,
  type Reason,
  type Target,
  type TargetKind,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import type { PlayerChoice } from '../app/features';
import { setPicture, usePicture } from '../app/pictures';
import { Slot } from '../app/registry';
import { Button, Dialog, Icon, type IconName, Problem, SwitchRow } from '../app/ui';
import { resourceOf, useBlocks } from './blocks';
import type { About } from './index';

export const HIDES: Record<TargetKind, string> = {
  game: "Players won't see or play this game. Its maker still can.",
  entry: 'This result leaves the leaderboard for everyone.',
  player:
    "Their profile, results, and games disappear for other players, they leave their online tables, and they can't play ranked or online or make games. Their votes in open rounds are removed for good.",
  picture:
    "Everyone sees their initial in its place, and they can't add another picture until you restore this one.",
  ai: 'Only the maker who asked saw this suggestion.',
};
/** What taking a target down is called. */
export const verb = (kind: TargetKind) => (kind === 'picture' ? 'Remove' : 'Hide');
export const BLOCKS_TEXT =
  "You won't see their picture, results, entries, or games, or share an online table or invitations. We don't notify them.";
const VEILED_TEXT =
  "You won't see their entries. Once results are out, you'll see who it was and the block covers their picture, games, and online tables too. We don't notify them.";
const FORFEIT_TEXT = "If you're in an online game with them, you forfeit it.";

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
  more,
  action,
  run,
  back,
}: {
  text: string;
  /** Follows `text`. */
  more?: ReactNode;
  action: string;
  run: () => Promise<unknown>;
  back: () => void;
}) {
  const act = useAction();
  return (
    <>
      <p className="muted mod-text">
        {text}
        {more}
      </p>
      <Problem>{act.error}</Problem>
      <div className="actions">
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
  const [step, setStep] = useState<
    'menu' | 'report' | 'block' | 'hide' | 'remove' | 'withdraw' | 'sent' | 'choice'
  >(about.reported ? 'report' : 'menu');
  const [choice, setChoice] = useState<PlayerChoice | null>(null);
  const [reason, setReason] = useState<Reason | ''>('');
  const [note, setNote] = useState('');
  const [also, setAlso] = useState(false);
  const act = useAction();
  const { person } = about;
  // The picture chosen from a player's options, held so a later one isn't hit by mistake.
  const [chosen, setChosen] = useState<string | null>(null);
  const picture = usePicture(about.target.kind === 'player' ? person?.id : null);
  const target: Target = chosen ? { kind: 'picture', picture: chosen } : about.target;
  const title = chosen ? `${about.title}'s picture` : about.title;
  const r = resourceOf(about, actor.id);
  const ai = target.kind === 'ai';
  const reasons = (Object.keys(REASONS) as Reason[]).filter(
    (k) => !(ai || chosen) || k !== 'cheating',
  );
  const pick = (next: 'report' | 'hide') => {
    setChosen(picture);
    setStep(next);
  };
  const blocked = blocks.has(person?.id);
  const veiled = !!about.judged && !!about.anonymous && !person;
  const mayBlock = (!!person || veiled) && can(actor, 'player.block', r);
  const them = person?.name ?? 'this author';
  const blocksText = veiled ? VEILED_TEXT : BLOCKS_TEXT;
  const alsoBlocks = person && <Slot name="player.blocking" props={{ player: person }} />;
  const mayHide = can(actor, 'moderate') && (target.kind !== 'game' || !!person);
  const noun =
    target.kind === 'entry' ? (about.anonymous || about.example ? 'entry' : 'result') : target.kind;
  const back = () => {
    if (about.reported) return onClose();
    act.setError(null);
    setChosen(null);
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
    if (chosen && person) {
      setPicture(person.id, null);
      return finish(() => {});
    }
    finish(about.moderated ?? about.changed);
  };

  if (step === 'sent') {
    const close = () => finish(about.reported ?? (also || about.judged ? about.changed : () => {}));
    return (
      <Dialog title="Thanks for telling us" onClose={close}>
        <p className="muted mod-text">
          A moderator will look at your report.
          {about.judged && !also && " You won't see this entry again."}
          {also && mayBlock && ` You also blocked ${them}.`}
        </p>
        <Button kind="primary" onClick={close}>
          Done
        </Button>
      </Dialog>
    );
  }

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
              if (also) {
                if (person) setPicture(person.id, null);
                await blocks.changed();
              }
              setStep('sent');
            });
          }}
        >
          {chosen && <img className="mod-picture" src={picturePath(chosen)} alt={capital(title)} />}
          <fieldset className="mod-reasons">
            <legend>What's wrong?</legend>
            {reasons.map((k) => (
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
            <SwitchRow label={`Also block ${them}`} on={also} onChange={setAlso} />
          )}
          {also && mayBlock && (
            <p className="hint">
              {about.consequence ?? (veiled ? VEILED_TEXT : FORFEIT_TEXT)}
              {alsoBlocks}
            </p>
          )}
          <p className="hint">
            {ai
              ? "Moderators will see your name, your request, and the AI's answer, which may quote some of this game's code."
              : 'Only moderators see who sent a report.'}
          </p>
          <Problem>{act.error}</Problem>
          <div className="actions">
            <Button type="submit" kind="primary" disabled={!reason || act.busy}>
              Send report
            </Button>
            <Button kind="quiet" onClick={back}>
              {about.reported ? 'Cancel' : 'Back'}
            </Button>
          </div>
        </form>
      </Dialog>
    );

  if (step === 'block' && mayBlock)
    return (
      <Dialog title={`Block ${them}?`} onClose={onClose}>
        <Confirm
          text={`${person ? `${about.consequence ?? FORFEIT_TEXT} ` : ''}${blocksText} You can unblock them from your account.`}
          more={alsoBlocks}
          action="Block"
          back={back}
          run={async () => {
            if (person) await blocks.set(person.id, true);
            else if (target.kind === 'entry') await blocks.author(target);
            finish();
          }}
        />
      </Dialog>
    );

  if (step === 'choice' && choice?.confirm)
    return (
      <Dialog title={choice.confirm.title} onClose={onClose}>
        <Confirm
          text={choice.confirm.text}
          action={choice.confirm.action}
          back={back}
          run={async () => {
            await choice.run();
            finish();
          }}
        />
      </Dialog>
    );

  if (step === 'withdraw' && about.own) {
    const link = about.own;
    return (
      <Dialog title="Withdraw your entry?" onClose={onClose}>
        <Confirm
          text="Your entry is deleted for everyone, and links to it stop working. You can't undo this or enter this round again."
          action="Withdraw"
          back={back}
          run={async () => {
            await api(`/entries/${encodeURIComponent(link)}/withdraw`, {});
            finish();
          }}
        />
      </Dialog>
    );
  }

  if (step === 'remove' && about.remove) {
    const remove = about.remove;
    return (
      <Dialog title={`Remove ${title}?`} onClose={onClose}>
        <Confirm
          text={`${title} leaves this table and any game in progress ends. After this, new players need an account to join, so they can't come back under another name.`}
          action="Remove"
          back={back}
          run={async () => {
            await remove();
            finish();
          }}
        />
      </Dialog>
    );
  }

  if (step === 'hide')
    return (
      <Dialog title={`${verb(target.kind)} ${title}?`} onClose={onClose}>
        {chosen && <img className="mod-picture" src={picturePath(chosen)} alt={capital(title)} />}
        <Confirm
          text={`${HIDES[target.kind]} You can restore it from Moderation.`}
          action={`${verb(target.kind)} ${noun}`}
          back={back}
          run={() => moderate(true)}
        />
      </Dialog>
    );

  return (
    <Dialog title={target.kind === 'game' ? 'Game options' : capital(title)} onClose={onClose}>
      <div className="mod-choices">
        {target.kind === 'player' && person && !blocked && !about.hidden && (
          <Slot
            name="player.options"
            props={{
              player: person,
              choice: (c) => (
                <Choice
                  key={c.label}
                  icon={c.icon}
                  label={c.label}
                  hint={c.hint}
                  onClick={() => {
                    if (!c.confirm)
                      return void act.run(async () => {
                        await c.run();
                        finish();
                      });
                    setChoice(c);
                    setStep('choice');
                  }}
                />
              ),
            }}
          />
        )}
        {about.own && (
          <Choice
            icon="trash"
            label="Withdraw entry"
            hint="Take it down for good."
            onClick={() => setStep('withdraw')}
          />
        )}
        {about.remove && (
          <Choice
            icon="close"
            label="Remove from table"
            hint="Take this guest off your table."
            onClick={() => setStep('remove')}
          />
        )}
        {can(actor, REPORT_ACTION[target.kind], r) && !about.hidden && (
          <Choice
            icon="flag"
            label={`Report ${noun}`}
            hint="Ask a moderator to take a look."
            onClick={() => setStep('report')}
          />
        )}
        {picture && can(actor, REPORT_ACTION.picture, r) && !about.hidden && (
          <Choice
            icon="flag"
            label="Report picture"
            hint="Ask a moderator to look at their profile picture."
            onClick={() => pick('report')}
          />
        )}
        {mayBlock &&
          (blocked && person ? (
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
              label={`Block ${them}`}
              hint={blocksText}
              onClick={() => setStep('block')}
            />
          ))}
        {picture && mayHide && (
          <Choice
            icon="shield"
            label="Remove picture"
            hint={HIDES.picture}
            onClick={() => pick('hide')}
          />
        )}
        {mayHide &&
          !about.own &&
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
              onClick={() => (about.hide ? finish(about.hide) : setStep('hide'))}
            />
          ))}
      </div>
      {about.example && <p className="hint">This example comes from the game itself.</p>}
      {about.anonymous && !veiled && (
        <p className="hint">
          Entries are anonymous while voting is open. You can block an author from the standings.
        </p>
      )}
      <Problem>{act.error}</Problem>
    </Dialog>
  );
}

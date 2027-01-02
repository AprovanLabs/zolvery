import { useEffect, useRef, useState } from 'react';
import { base64Of, FEEDBACK, type NewFeedback } from 'zolvery/platform';
import { COMMIT } from '../../pwa/client';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import { Button, Dialog, Problem, Spinner, TextButton } from '../app/ui';
import { usePrivacy } from '../privacy/policy';
import type { Moment } from './index';
import './feedback.css';

const WORDS = {
  feedback: {
    title: 'Feedback',
    label: 'Your feedback',
    hint: 'What went wrong, or what would you change?',
    send: 'Send feedback',
    thanks: 'Thanks for the feedback',
  },
  mistake: {
    title: 'Report a mistake',
    label: "What's wrong?",
    hint: 'Which question was it, and what should the answer be?',
    send: 'Send report',
    thanks: 'Thanks for the report',
  },
};

export function FeedbackForm({
  moment,
  draft,
  onDraft,
  onClose,
}: {
  moment: Moment;
  draft: string;
  onDraft: (text: string) => void;
  onClose: () => void;
}) {
  const { actor } = useSession();
  const { feedbackSent } = usePrivacy();
  const words = WORDS[moment.mistake ? 'mistake' : 'feedback'];
  const [text, setText] = useState(draft);
  // Undefined while the picture is being taken.
  const [shot, setShot] = useState<string | null>();
  const [kept, setKept] = useState(true);
  const [large, setLarge] = useState(false);
  const [sent, setSent] = useState(false);
  const act = useAction();
  const field = useRef<HTMLTextAreaElement>(null);
  const write = (t: string) => {
    setText(t);
    onDraft(t);
  };

  useEffect(() => {
    let live = true;
    moment.shot.then((s) => live && setShot(s));
    return () => {
      live = false;
    };
  }, [moment]);
  useEffect(() => {
    // On touch screens the keyboard would cover the preview.
    if (!matchMedia('(pointer: fine)').matches) return;
    const t = setTimeout(() => field.current?.focus({ preventScroll: true }));
    return () => clearTimeout(t);
  }, []);

  const send = () => {
    if (!text.trim()) return;
    act.run(async () => {
      const picture = kept ? await moment.shot : null;
      const body: NewFeedback = {
        text,
        version: moment.version,
        viewport: moment.viewport,
        ...(COMMIT ? { commit: COMMIT } : {}),
        ...(moment.mistake ? { mistake: moment.mistake } : {}),
        ...(picture ? { shot: base64Of(picture) } : {}),
      };
      await api(`/games/${encodeURIComponent(moment.slug)}/feedback`, body);
      onDraft('');
      setSent(true);
    });
  };

  if (sent)
    return (
      <Dialog title={words.thanks} onClose={onClose}>
        <p className="muted">
          {moment.mistake
            ? "We'll check it and fix anything we got wrong."
            : `We'll read it and use it to make ${moment.name} better.`}
        </p>
        <div className="actions">
          <Button kind="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    );

  const { width, height } = moment.viewport;
  return (
    <Dialog title={words.title} onClose={onClose}>
      <form
        className="form feedback-form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {shot === null ? (
          <p className="hint">
            We couldn't take a screenshot this time. You can still write to us.
          </p>
        ) : kept ? (
          <div className="feedback-preview" data-large={large || undefined}>
            {shot ? (
              <button
                type="button"
                className="feedback-shot"
                aria-label={large ? 'Make screenshot smaller' : 'Make screenshot larger'}
                aria-expanded={large}
                onClick={() => setLarge(!large)}
              >
                <img src={shot} alt="Screenshot of your screen" />
              </button>
            ) : (
              <div className="feedback-wait" style={{ aspectRatio: `${width} / ${height}` }}>
                <Spinner />
              </div>
            )}
            <div className="feedback-about">
              <b>{shot ? 'Screenshot included' : 'Taking a screenshot…'}</b>
              <span>Check it for anything you'd rather keep private.</span>
              <TextButton
                onClick={() => {
                  setKept(false);
                  setLarge(false);
                }}
              >
                Remove screenshot
              </TextButton>
            </div>
          </div>
        ) : (
          <p className="hint">
            No screenshot. <TextButton onClick={() => setKept(true)}>Add it back</TextButton>
          </p>
        )}
        <label className="field">
          {words.label}
          <textarea
            ref={field}
            rows={4}
            maxLength={FEEDBACK.textMax}
            placeholder={words.hint}
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send();
            }}
          />
        </label>
        <p className="hint">
          {feedbackSent === true &&
            'Moderators and an automated, secure internal service that helps us sort feedback see this. '}
          {feedbackSent === false && 'Only moderators see this. '}We include{' '}
          {moment.mistake?.match ? 'the day of this puzzle, ' : ''}
          your screen size, your device's system and browser, and the versions of the game and
          Zolvery{actor.id ? ', along with your name.' : '.'}{' '}
          <a className="text-link" href="/privacy" target="_blank" rel="noreferrer">
            Privacy
          </a>
        </p>
        <Problem>{act.error}</Problem>
        <div className="actions">
          <Button type="submit" kind="primary" disabled={!text.trim() || act.busy}>
            {act.busy ? 'Sending…' : words.send}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

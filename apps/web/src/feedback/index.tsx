import { useRef, useState } from 'react';
import { can, FEEDBACK, type Viewport } from 'zolvery/platform';
import { useSession } from '../app/api';
import { screenshot } from '../app/capture';
import { defineFeature, type Slots } from '../app/features';
import { BarButton, later } from '../app/ui';

/** What the player was looking at when they asked to send feedback. */
export interface Moment {
  slug: string;
  name: string;
  version: string;
  viewport: Viewport;
  /** A JPEG data URL, or null when none could be taken. */
  shot: Promise<string | null>;
}

const Form = later(() => import('./Form').then((m) => m.FeedbackForm), null);
const Inbox = later(() => import('./Inbox').then((m) => m.Inbox), null);

const side = (n: number) => Math.min(20_000, Math.max(1, Math.round(n)));

function Ask({ game, version }: Slots['game.bar']) {
  const { actor } = useSession();
  const [moment, setMoment] = useState<Moment | null>(null);
  // Unsent words survive closing the form by accident.
  const draft = useRef('');
  if (!can(actor, 'game.feedback', game)) return null;
  const open = () =>
    setMoment({
      slug: game.slug,
      name: game.manifest.name,
      version,
      viewport: {
        width: side(innerWidth),
        height: side(innerHeight),
        scale: Math.min(10, Math.max(0.1, devicePixelRatio || 1)),
      },
      shot: screenshot({ bytes: FEEDBACK.shotBytes, side: FEEDBACK.shotSide }).catch(() => null),
    });
  return (
    <>
      <BarButton aria-haspopup="dialog" icon="chat" label="Feedback" onClick={open} />
      {moment && (
        <Form
          moment={moment}
          draft={draft.current}
          onDraft={(t) => {
            draft.current = t;
          }}
          onClose={() => setMoment(null)}
        />
      )}
    </>
  );
}

export default defineFeature({
  slots: {
    'game.bar': [{ component: Ask }],
    'moderation.section': [{ order: -30, component: Inbox }],
  },
});

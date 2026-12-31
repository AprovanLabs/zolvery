import { useRef, useState } from 'react';
import {
  can,
  FEEDBACK,
  type GameDetail,
  type NewFeedback,
  takesMistakes,
  type Viewport,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { screenshot } from '../app/capture';
import { defineFeature, type Slots } from '../app/features';
import { BarButton, later, TextButton } from '../app/ui';
import { liveOf } from '../boards/live';

/** What the player was looking at when they asked to send feedback. */
export interface Moment {
  slug: string;
  name: string;
  version: string;
  viewport: Viewport;
  /** A JPEG data URL, or null when none could be taken. */
  shot: Promise<string | null>;
  mistake?: NewFeedback['mistake'];
}

const Form = later(() => import('./Form').then((m) => m.FeedbackForm), null);
const Inbox = later(() => import('./Inbox').then((m) => m.Inbox));
const Mistakes = later(() => import('./Inbox').then((m) => m.Mistakes), null);

const side = (n: number) => Math.min(20_000, Math.max(1, Math.round(n)));

/** Opens the form, with the form itself while it is open. */
function useForm(game: GameDetail, version: string, mistake?: Moment['mistake']) {
  const [moment, setMoment] = useState<Moment | null>(null);
  // Unsent words survive closing the form by accident.
  const draft = useRef('');
  const open = () =>
    setMoment({
      slug: game.slug,
      name: game.manifest.name,
      version,
      mistake,
      viewport: {
        width: side(innerWidth),
        height: side(innerHeight),
        scale: Math.min(10, Math.max(0.1, devicePixelRatio || 1)),
      },
      shot: screenshot({ bytes: FEEDBACK.shotBytes, side: FEEDBACK.shotSide }).catch(() => null),
    });
  const form = moment && (
    <Form
      moment={moment}
      draft={draft.current}
      onDraft={(t) => {
        draft.current = t;
      }}
      onClose={() => setMoment(null)}
    />
  );
  return { open, form };
}

function Ask({ game, version }: Slots['game.bar']) {
  const { actor } = useSession();
  const { open, form } = useForm(game, version);
  if (!can(actor, 'game.feedback', game)) return null;
  return (
    <>
      <BarButton aria-haspopup="dialog" icon="chat" label="Feedback" onClick={open} />
      {form}
    </>
  );
}

function Mistake({ game, host }: Slots['game.result']) {
  const { actor } = useSession();
  const live = liveOf(host);
  const { open, form } = useForm(
    game,
    live?.version ?? game.version,
    live ? { match: live.id } : {},
  );
  if (!takesMistakes(game) || !can(actor, 'game.feedback', game)) return null;
  return (
    <div className="play-report">
      <TextButton aria-haspopup="dialog" onClick={open}>
        Report a mistake
      </TextButton>
      {form}
    </div>
  );
}

export default defineFeature({
  moderation: [
    { area: 'feedback', component: Inbox },
    { area: 'puzzles', order: 5, component: Mistakes },
  ],
  slots: {
    'game.bar': [{ component: Ask }],
    'game.result': [{ order: 200, component: Mistake }],
  },
});

// A game's rules, shown by themselves to newcomers and on request after that.
import { useEffect, useState } from 'react';
import type { GameDetail } from 'zolvery/platform';
import { Button, Dialog, Icon } from '../app/ui';
import { isNewcomer, learn } from './known';
import { Markdown } from './markdown';
import { groupNote, rankedNote } from './model';
import './play.css';

/** Rules opened for a newcomer. Closing them calls `done`. */
export interface Intro {
  /** Labels the button that closes them. */
  action: string;
  done: () => void;
}

/**
 * Rules for a newcomer while `ready` holds, for pages where a match may start
 * without them. Once `ready` ends the rules close, and the game counts as known
 * if `begun`.
 */
export function useIntro(
  game: GameDetail,
  { ready, begun, action }: { ready: boolean; begun: boolean; action: string },
): Intro | null {
  const [open, setOpen] = useState(() => ready && isNewcomer(game));
  useEffect(() => {
    if (ready) return;
    if (open || begun) learn(game);
    setOpen(false);
  }, [ready]);
  return open && ready ? { action, done: () => setOpen(false) } : null;
}

export function RulesDialog({
  game,
  intro,
  onClose,
}: {
  game: GameDetail;
  intro?: Intro | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      title="How to play"
      replay="show"
      onClose={onClose}
      footer={
        <>
          {intro && (
            <p className="hint rules-hint">
              Find these again with the book icon <Icon name="rules" size={14} /> at the top.
            </p>
          )}
          <Button kind="primary" onClick={onClose}>
            {intro?.action ?? 'Done'}
          </Button>
        </>
      }
    >
      <Markdown
        source={`${game.guide}\n\n${rankedNote(game.manifest)}${groupNote(game.manifest)}`}
      />
    </Dialog>
  );
}

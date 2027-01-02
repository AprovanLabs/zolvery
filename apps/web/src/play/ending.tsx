// The menu that ends an unfinished game wherever it is listed.
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAction } from '../app/actions';
import { explain } from '../app/api';
import { navigate } from '../app/router';
import { Ask, type IconName, Menu, type MenuItem, type Question, Toast } from '../app/ui';

/** A way to end an unfinished game without opening it. */
export interface Ending {
  label: string;
  icon: IconName;
  /** Asked first. Without it, choosing the ending does it at once. */
  ask?: Question;
  run: () => Promise<unknown>;
}

/** Discards a game one person plays alone. */
export const discarding = (what: string, says: string, run: () => Promise<unknown>): Ending => ({
  label: `Discard ${what}`,
  icon: 'trash',
  ask: { title: `Discard this ${what}?`, says, keep: 'Keep it', go: 'Discard' },
  run,
});

/**
 * The menu beside an unfinished game: back to it, or end it. A function as
 * `end` finds out how the game can end each time the menu opens, and answers
 * null when it no longer can.
 */
export function EndMenu({
  of,
  title,
  to,
  open = 'Continue',
  onOpen,
  end,
}: {
  /** What the menu is for, such as "this game". */
  of: string;
  /** Heads the sheet on phones. */
  title: string;
  to: string;
  open?: string;
  onOpen?: () => void;
  end: Ending | (() => Promise<Ending | null>);
}) {
  const { busy, error, setError, run } = useAction();
  const [found, setFound] = useState<{ end: Ending | null; note?: string } | null>(null);
  const [asking, setAsking] = useState<Ending | null>(null);
  const turn = useRef(0);
  const later = typeof end === 'function';
  const ending = later ? found?.end : end;
  const note = !later ? undefined : found ? found.note : 'Loading…';

  const look = () => {
    setError(null);
    if (!later) return;
    const mine = ++turn.current;
    setFound(null);
    return end().then(
      (e) =>
        mine === turn.current && setFound({ end: e, note: e ? undefined : 'This game is over' }),
      (e) => mine === turn.current && setFound({ end: null, note: explain(e) }),
    );
  };
  const items: MenuItem[] = [
    {
      label: open,
      icon: 'play',
      run: () => {
        onOpen?.();
        navigate(to);
      },
    },
  ];
  if (ending)
    items.push({
      label: ending.label,
      icon: ending.icon,
      run: () => (ending.ask ? setAsking(ending) : void run(ending.run)),
    });
  // Layers go outside the row, whose styles are for its own controls.
  return (
    <>
      <Menu
        label={`Options for ${of}`}
        title={title}
        items={items}
        note={note}
        disabled={busy}
        onOpen={look}
      />
      {asking?.ask &&
        createPortal(
          <Ask {...asking.ask} onGo={() => void run(asking.run)} onClose={() => setAsking(null)} />,
          document.body,
        )}
      {error &&
        createPortal(
          <Toast alert onClose={() => setError(null)}>
            {error}
          </Toast>,
          document.body,
        )}
    </>
  );
}

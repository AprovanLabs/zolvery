import { type CSSProperties, useEffect, useId, useLayoutEffect, useState } from 'react';
import { useLeave } from '../app/motion';
import { Link } from '../app/router';
import { Button, Icon } from '../app/ui';
import { roomFor, watchRoom } from './room';
import { decide } from './state';

/** Lets the page arrive before the prompt does. */
const WAIT_MS = 900;
let arrived = false;

/** Pages where a question fits: browsing and choosing how to play. */
export const ASKS = /^\/(browse(\/[^/]+)?|games|play\/[^/]+)?\/?$/;
/** Pages where a notice would get in the way, or where the switch is already shown. */
export const QUIET = /^\/(privacy|signin|welcome|widget|chat|embed|table|invite|join)(\/|$)/;

export function Prompt({ ask, records }: { ask: boolean; records: boolean }) {
  const [due, setDue] = useState(arrived);
  useEffect(() => {
    if (due) return;
    const t = setTimeout(() => {
      arrived = true;
      setDue(true);
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, [due]);
  return due ? <Card ask={ask} records={records} /> : null;
}

function Card({ ask, records }: { ask: boolean; records: boolean }) {
  const id = useId();
  const ref = useLeave<HTMLElement>();
  const [lift, setLift] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const root = document.documentElement;
    let held: { lift: number; at: string; scrolled: number } | undefined;
    const stop = watchRoom(el, () => {
      // Once placed it holds still while the page scrolls beneath it.
      const at = `${location.pathname} ${innerWidth}x${innerHeight}`;
      const same = held?.at === at ? held : undefined;
      let now = roomFor(el, ask, same?.lift);
      if (now === null && same?.scrolled === scrollY) now = roomFor(el, ask);
      held =
        now === null
          ? undefined
          : { lift: now, at, scrolled: same?.lift === now ? same.scrolled : scrollY };
      setLift(now);
      if (now !== null) setShown(true);
      root.style.setProperty('--analytics-room', `${el.offsetHeight}px`);
    });
    return () => {
      stop();
      root.style.removeProperty('--analytics-room');
    };
  }, [ref, ask]);
  return (
    <aside
      ref={ref}
      className="analytics-ask unselectable"
      aria-label="Website analytics"
      aria-describedby={id}
      data-replay="show"
      data-shown={shown || undefined}
      data-aside={lift === null || undefined}
      style={{ '--lift': `${lift ?? 0}px` } as CSSProperties}
    >
      <div className="analytics-words">
        <h2>
          <span className="analytics-mark" aria-hidden="true">
            <Icon name="chart" size={14} />
          </span>
          {ask ? 'Help improve Zolvery?' : 'We look at how people use Zolvery to improve it'}
        </h2>
        <p id={id}>
          {records
            ? 'Let us see how you use the site. We may record visits, with private details hidden.'
            : 'Let us see which pages and games you use.'}{' '}
          <Link to="/privacy#analytics" className="text-link">
            Learn more
          </Link>
        </p>
      </div>
      <div className="analytics-answers">
        <Button small onClick={() => decide('off')}>
          {ask ? 'No thanks' : 'Turn off'}
        </Button>
        <Button small onClick={() => decide('on')}>
          {ask ? 'Allow' : 'OK'}
        </Button>
      </div>
    </aside>
  );
}

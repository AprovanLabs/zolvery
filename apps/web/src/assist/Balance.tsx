import type { AssistStatus, Credits } from 'zolvery/platform';
import { fullDate, number, plural } from '../app/format';
import { Slot } from '../app/registry';
import { Meter } from '../app/ui';

/** What limits the credits a subscriber can spend now. */
function standing(c: Credits, spent: boolean): 'ok' | 'low' | 'today' | 'out' {
  if (spent || c.left <= 0) return 'out';
  if (c.today < c.left && c.today < c.day / 3) return 'today';
  return c.left <= c.month / 10 ? 'low' : 'ok';
}

/** The credits a subscriber has left. Renders nothing for those who don't pay with them. */
export function Balance({ status }: { status: AssistStatus }) {
  const c = status.credits;
  if (!c) return null;
  const state = standing(c, status.spent);
  // Once spent, the notice in place of the request says when more arrive.
  const note = {
    ok: null,
    low: 'Running low',
    today: `${number.format(c.today)} more today`,
    out: null,
  }[state];
  return (
    <section className="ai-balance" data-state={state} aria-label="AI credits">
      <span
        className="ai-balance-count"
        title={`${number.format(c.left)} of ${plural(c.month, 'credit')} left. You can use ${c.day} a day. More arrive ${fullDate(c.renewsAt)}.`}
      >
        <Meter value={c.left} max={c.month} />
        <span>{plural(c.left, 'credit')} left</span>
        {note && <span className="ai-balance-note">{note}</span>}
      </span>
      <Slot name="plan.link" props={{ action: 'ai.credits' }} />
    </section>
  );
}

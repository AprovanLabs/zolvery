import type { AssistStatus, Credits } from 'zolvery/platform';
import { fullDate, number, plural, shortDate } from '../app/format';
import { Icon, Meter } from '../app/ui';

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
  const renews = `Renews ${shortDate(c.renewsAt)}`;
  const note = {
    ok: renews,
    low: 'Running low',
    today: `${number.format(c.today)} more today`,
    // The notice in place of the request says when more arrive.
    out: `of ${number.format(c.month)}`,
  }[state];
  return (
    <section
      className="ai-balance"
      data-state={state}
      aria-label="AI credits"
      title={`${number.format(c.left)} of ${plural(c.month, 'credit')} left. You can use ${c.day} a day. More arrive ${fullDate(c.renewsAt)}.`}
    >
      <span className="ai-balance-count">
        <Icon name="spark" size={14} />
        <span>
          <b>{number.format(c.left)}</b> {c.left === 1 ? 'credit' : 'credits'} left
        </span>
      </span>
      <Meter value={c.left} max={c.month} />
      <span className="ai-balance-note">{note}</span>
    </section>
  );
}

import { useState } from 'react';
import type { PlayCount, StatsDetail } from 'zolvery/platform';
import { useApi } from '../app/api';
import { ago, plural } from '../app/format';
import { Slot } from '../app/registry';
import { Button, Detail, Load, Section } from '../app/ui';
import { shortDay } from '../boards/format';
import { count, rate } from './format';
import './stats.css';

const split = (c: PlayCount) =>
  c.plays ? `${plural(c.plays, 'play')}, ${rate(c)} finished` : 'None';

/** One bar for each day, oldest first. */
export function Days({
  days,
  total,
}: {
  days: { day: string; n: number; label: string; bad?: boolean }[];
  total: string;
}) {
  const top = Math.max(1, ...days.map((d) => d.n));
  return (
    <div>
      <h3>Last {days.length} days</h3>
      <ol className="stats-days" aria-label={`${total} in the last ${days.length} days`}>
        {days.map((d) => {
          const label = `${shortDay(d.day)}: ${d.label}`;
          return (
            <li key={d.day} title={label} data-bad={d.bad || undefined}>
              <span className="sr-only">{label}</span>
              <i style={{ height: `${(d.n / top) * 100}%` }} />
            </li>
          );
        })}
      </ol>
      <div className="stats-axis" aria-hidden="true">
        <span>{shortDay(days[0].day)}</span>
        <span>{total}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function More({ s, id }: { s: StatsDetail; id: string }) {
  const recent = s.days.reduce((n, d) => n + d.plays, 0);
  return (
    <div className="stats-more">
      <div>
        <Detail label="Ranked and online">{split(s.ranked)}</Detail>
        <Detail label="Signed-in players">{count(s.ranked.players)}</Detail>
        <Detail label="Practice and guests">{split(s.practice)}</Detail>
      </div>
      <Days
        total={plural(recent, 'play')}
        days={s.days.map((d) => ({
          day: d.day,
          n: d.plays,
          bad: d.errors > 0,
          label: `${plural(d.plays, 'play')}, ${d.finished} finished${
            d.errors ? `, ${plural(d.errors, 'error')}` : ''
          }`,
        }))}
      />
      <Slot name="stats.more" props={{ id }} />
      <div>
        <h3>Recent errors</h3>
        {s.recent.length ? (
          <ul className="stats-errors">
            {s.recent.map((e) => (
              <li key={`${e.source}:${e.message}`}>
                <code>{e.message}</code>
                <small>
                  {[
                    e.source === 'rules' ? 'Rules' : 'View',
                    e.count === 1 ? 'Once' : `${count(e.count)} times`,
                    e.version && `version ${e.version}`,
                    ago(e.lastAt),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="stats-note">No errors reported.</p>
        )}
      </div>
      <p className="stats-note">
        Practice counts come from players' browsers and start at the first move.
      </p>
    </div>
  );
}

function Shown({ s, id, open: first }: { s: StatsDetail; id: string; open: boolean }) {
  const [open, setOpen] = useState(first);
  const cells = [
    ['Plays', count(s.plays)],
    ['Finished', rate(s)],
    ['Errors', count(s.errors)],
  ];
  return (
    <div className="stats">
      <dl className="stats-cells">
        {cells.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {!s.plays && !s.errors ? (
        <p className="stats-note">Numbers appear here once people start playing.</p>
      ) : open ? (
        <More s={s} id={id} />
      ) : (
        <Button kind="quiet" className="stats-open" onClick={() => setOpen(true)}>
          Show details
        </Button>
      )}
    </div>
  );
}

/** Totals for one game. In a panel, detail waits behind a control. */
export function Stats({ id, panel }: { id: string; panel?: boolean }) {
  const loaded = useApi<StatsDetail>(`/stats/${encodeURIComponent(id)}`);
  const body = (
    <div className="stats-wrap">
      <Load of={loaded}>{(s) => <Shown s={s} id={id} open={!panel} />}</Load>
    </div>
  );
  return panel ? <Section title="Stats">{body}</Section> : body;
}

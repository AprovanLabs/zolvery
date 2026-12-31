import { useEffect, useRef, useState } from 'react';
import {
  batchProblem,
  type SupplyBatch,
  type SupplyDay,
  type SupplyDays,
  type SupplyGame,
  type SupplyImported,
  type SupplyState,
  type SupplyStatus,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { names, number, plural } from '../app/format';
import { Confirm, Empty, Facts, Figures, Glyph, Tag, Toolbar } from '../app/manage';
import { recount } from '../app/moderation';
import { Link, type Params, useSearch } from '../app/router';
import {
  Button,
  ButtonLink,
  GameIcon,
  Icon,
  Load,
  Problem,
  Row,
  Rows,
  Section,
  Strip,
  Tabs,
} from '../app/ui';
import { shortDay } from '../boards/format';
import { Desk, DeskHead } from '../moderation/Desk';
import { contentPage } from '../play/model';
import { decide, supplyPage } from './held';
import { left, parts } from './model';
import { supplyPath } from './path';
import { Entry, Queue } from './Queue';
import './supply.css';

const n = (v: number) => number.format(v);
const imported = new Set<() => void>();

function Warning({ st }: { st: SupplyStatus }) {
  const low = st.games.filter((g) => g.low);
  if (!low.length) return null;
  const out = low.filter((g) => !g.ahead);
  return (
    <Strip end={plural(low.length, 'game')}>
      {out.length === low.length
        ? 'Out of scheduled puzzles'
        : `Under ${st.low} days of puzzles left`}
      : {names(low.map((g) => g.name))}. Players get built-in puzzles on empty days.
    </Strip>
  );
}

/** Each game's supply, with the way into its review. */
export function Overview() {
  const loaded = useLoad('supply', () => api<SupplyStatus>('/supply'), { keep: true });
  const { retry } = loaded;
  useEffect(() => {
    imported.add(retry);
    return () => void imported.delete(retry);
  }, [retry]);
  return (
    <Section title="Puzzle supply">
      <Load of={loaded}>
        {(st) => {
          if (!st.games.length)
            return (
              <Empty icon="grid" title="No batches yet.">
                Every game serves its built-in puzzles. Import a batch below to add more.
              </Empty>
            );
          const sum = (of: (g: SupplyGame) => number) => st.games.reduce((t, g) => t + of(g), 0);
          const games = [...st.games].sort((a, b) => Number(!a.waiting) - Number(!b.waiting));
          return (
            <div className="supply-overview">
              <Figures
                of={[
                  { label: 'To review', value: n(sum((g) => g.waiting)) },
                  { label: 'Days scheduled', value: n(sum((g) => g.ahead)) },
                  { label: 'Running low', value: n(sum((g) => (g.low ? 1 : 0))) },
                ]}
              />
              <Warning st={st} />
              <Rows>
                {games.map((g) => (
                  <Row
                    key={g.game}
                    to={supplyPath(g.game)}
                    icon={<GameIcon src={g.icon} name={g.name} size={40} />}
                    title={g.name}
                    detail={
                      g.error
                        ? 'Scheduling stopped'
                        : `${left(g)}${g.until ? `, through ${shortDay(g.until)}` : ''}`
                    }
                    status={
                      <span className="supply-status">
                        {(g.low || g.error) && <Tag strong>{g.error ? 'Stopped' : 'Low'}</Tag>}
                        {g.waiting ? <b>{n(g.waiting)} to review</b> : 'Reviewed'}
                      </span>
                    }
                  />
                ))}
              </Rows>
            </div>
          );
        }}
      </Load>
    </Section>
  );
}

/** Adds batches from files, chosen or dropped. */
export function Import() {
  const input = useRef<HTMLInputElement>(null);
  const act = useAction();
  const [said, setSaid] = useState('');
  const [over, setOver] = useState(false);
  const send = (files: File[]) =>
    act.run(async () => {
      setSaid('');
      let added = 0;
      let skipped = 0;
      try {
        for (const f of files) {
          let b: SupplyBatch;
          try {
            b = JSON.parse(await f.text());
          } catch {
            throw new Error(`${f.name} isn't a batch file`);
          }
          const bad = batchProblem(b);
          if (bad) throw new Error(`${f.name}: ${bad}`);
          let sent = 0;
          for (const part of parts(b)) {
            setSaid(`Checking ${f.name}: ${sent} of ${b.items.length}`);
            const r = await api<SupplyImported>('/supply/import', part);
            added += r.added;
            skipped += r.skipped;
            sent += part.items.length;
          }
        }
        setSaid(
          `Added ${plural(added, 'item')} for review.${skipped ? ` Skipped ${skipped} already here.` : ''}`,
        );
      } catch (e) {
        setSaid(added ? `Added ${plural(added, 'item')} before stopping.` : '');
        throw e;
      } finally {
        if (added) {
          for (const l of imported) l();
          recount();
        }
      }
    });
  return (
    <Section title="Import">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping files is an extra; the button does the same. */}
      <div
        className="supply-drop"
        data-over={over || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const files = [...e.dataTransfer.files];
          if (files.length) void send(files);
        }}
      >
        <Glyph name="upload" />
        <div>
          <b>Add a batch of puzzles</b>
          <p className="hint">
            Choose or drop batch files made by the puzzle scripts. Everything waits for review.
          </p>
          {said && (
            <p className="said" role="status">
              {said}
            </p>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          aria-label="Batch files"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void send(files);
          }}
        />
        <Button small disabled={act.busy} onClick={() => input.current?.click()}>
          {act.busy ? 'Importing…' : 'Choose batch files'}
        </Button>
      </div>
      <Problem>{act.error}</Problem>
    </Section>
  );
}

const daysOf = (slug: string) => `/supply/${encodeURIComponent(slug)}/days`;

function Day({
  d,
  slug,
  open,
  changed,
}: {
  d: SupplyDay;
  slug: string;
  open: boolean;
  changed: (days: SupplyDays) => void;
}) {
  const { day: today } = useSession();
  const act = useAction();
  const future = d.day > today;
  const label = d.failed
    ? "Can't be played"
    : future
      ? null
      : d.day === today
        ? 'Live'
        : 'In the archive';
  return (
    <details className="supply-day" open={open}>
      <summary>
        <b>{shortDay(d.day)}</b>
        <span className="supply-peek">
          {d.items.length === 1 ? `${d.items[0].ask}: ${d.items[0].answer}` : d.items[0]?.ask}
        </span>
        {label && <Tag strong={d.failed || d.day === today}>{label}</Tag>}
        <Icon name="down" size={14} />
      </summary>
      <ul className="supply-list">
        {d.items.map((i) => (
          <Entry
            key={i.id}
            item={i}
            action={
              future &&
              d.items.length > 1 && (
                <Button
                  kind="quiet"
                  disabled={act.busy}
                  onClick={() =>
                    act.run(async () => {
                      await decide(slug, [i.id], 'rejected');
                      changed(await api<SupplyDays>(daysOf(slug)));
                    })
                  }
                >
                  Remove
                </Button>
              )
            }
          />
        ))}
      </ul>
      {d.live ? (
        <p className="hint">This day is being played. You can withdraw it once it's over.</p>
      ) : (
        <Confirm
          kind="quiet"
          icon="trash"
          label="Withdraw day"
          confirm="Confirm withdraw"
          note={
            future
              ? 'This day leaves the calendar and its items move to Rejected.'
              : 'Replays of this day are cleared.'
          }
          disabled={act.busy}
          error={act.error}
          run={async () => changed(await api<SupplyDays>(`${daysOf(slug)}/${d.day}/drop`, {}))}
        />
      )}
    </details>
  );
}

function Days({
  slug,
  only,
  changed,
}: {
  slug: string;
  only: string | null;
  changed: (g: SupplyGame) => void;
}) {
  const loaded = useApi<SupplyDays>(
    `${daysOf(slug)}${only ? `?day=${encodeURIComponent(only)}` : ''}`,
  );
  const [now, setNow] = useState<SupplyDays>();
  const act = useAction();
  return (
    <Load of={loaded}>
      {(first) => {
        const { after } = now ?? first;
        const days = (now ?? first).days.filter((d) => !only || d.day === only);
        const more = () =>
          act.run(async () => {
            const next = await api<SupplyDays>(`${daysOf(slug)}?after=${after}`);
            setNow({ ...next, days: [...days, ...next.days] });
          });
        if (!days.length)
          return only ? (
            <Empty icon="grid" title={`No supplied puzzle for ${shortDay(only)}.`}>
              {shortDay(only)} used a built-in or uploaded puzzle. Fix built-in puzzles in the
              game's source, or see{' '}
              <Link className="text-link" to={contentPage(slug)}>
                Daily content
              </Link>
              .
            </Empty>
          ) : (
            <Empty icon="clock" title="Nothing scheduled yet.">
              Approve items and they fill the next open days.
            </Empty>
          );
        return (
          <div className="supply-days">
            {days.map((d) => (
              <Day
                key={d.day}
                d={d}
                slug={slug}
                open={!!only}
                changed={(next) => {
                  setNow(next);
                  changed(next.game);
                }}
              />
            ))}
            <Problem>{act.error}</Problem>
            {after && (
              <div className="actions">
                <Button kind="quiet" disabled={act.busy} onClick={more}>
                  Show later days
                </Button>
              </div>
            )}
          </div>
        );
      }}
    </Load>
  );
}

type Tab = SupplyState | 'days';
const BACK = { to: supplyPath(), label: 'Puzzles' };

function Body({ slug, only }: { slug: string; only: string | null }) {
  const [tab, setTab] = useState<Tab>(only ? 'days' : 'waiting');
  const [game, setGame] = useState<SupplyGame>();
  const state = tab === 'days' ? 'waiting' : tab;
  const loaded = useLoad(`${slug} ${tab}`, () =>
    supplyPage(slug, state, 0, tab === 'days' ? 1 : undefined),
  );
  const g = game ?? (loaded.status === 'ready' ? loaded.data.game : undefined);
  if (!game && g) setGame(g);

  // Scheduling runs in the background, so follow it while it makes progress.
  const busy = !!g && !g.error && g.spare >= g.per;
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!busy || polls > 20) return;
    const t = setTimeout(async () => {
      const st = await api<SupplyStatus>('/supply').catch(() => null);
      const now = st?.games.find((x) => x.game === slug);
      if (now) setGame(now);
      setPolls((p) => (now && now.spare < (g?.spare ?? 0) ? 0 : p + 1));
    }, 1500);
    return () => clearTimeout(t);
  }, [busy, polls, slug, g?.spare]);
  const changed = (next: SupplyGame) => {
    if (next.waiting !== g?.waiting) recount();
    setGame(next);
    setPolls(0);
  };

  return (
    <>
      {g ? (
        <>
          <DeskHead
            back={BACK}
            title={g.name}
            icon={<GameIcon src={g.icon} name={g.name} size={44} />}
            actions={
              only &&
              g.per > 0 && (
                <ButtonLink small kind="secondary" to={supplyPath(slug)}>
                  See all of {g.name}
                </ButtonLink>
              )
            }
          >
            {g.per > 0 && (
              <Facts
                of={[
                  left(g) + (g.until ? `, through ${shortDay(g.until)}` : ''),
                  g.low && 'Running low',
                  busy && 'Scheduling…',
                ]}
              />
            )}
          </DeskHead>
          {g.error && <Problem>Scheduling stopped. {g.error}</Problem>}
          {!only && (
            <Toolbar>
              <Tabs<Tab>
                label="Puzzles"
                segmented
                scroll
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'waiting', label: `To review ${n(g.waiting)}` },
                  { id: 'days', label: `Scheduled ${n(g.ahead)}` },
                  ...(g.spare || tab === 'approved'
                    ? [{ id: 'approved' as const, label: `Spare ${n(g.spare)}` }]
                    : []),
                  { id: 'rejected', label: `Rejected ${n(g.rejected)}` },
                ]}
              />
            </Toolbar>
          )}
        </>
      ) : (
        <DeskHead back={BACK} title="Puzzles" />
      )}
      {tab === 'days' ? (
        <Days slug={slug} only={only} changed={changed} />
      ) : (
        <Load of={loaded}>
          {(p) => <Queue key={tab} first={p} state={state} changed={changed} />}
        </Load>
      )}
    </>
  );
}

export function Review({ params }: { params: Params }) {
  const only = new URLSearchParams(useSearch()).get('day');
  return (
    <Desk area="puzzles" wide>
      <Body key={`${params.slug} ${only}`} slug={params.slug} only={only} />
    </Desk>
  );
}

import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  batchProblem,
  can,
  type SupplyBatch,
  type SupplyDay,
  type SupplyDays,
  type SupplyGame,
  type SupplyImported,
  type SupplyItem,
  type SupplyPage,
  type SupplyState,
  type SupplyStatus,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { names, plural } from '../app/format';
import { Link, type Params, useSearch } from '../app/router';
import {
  Button,
  ButtonLink,
  GameIcon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  Rows,
  Section,
  Strip,
  Tabs,
} from '../app/ui';
import { shortDay } from '../boards/format';
import { Inbox } from '../feedback/Inbox';
import { contentPage } from '../play/model';
import { about, left, parts } from './model';
import { supplyPath } from './path';
import './supply.css';

const LEVEL = ['', 'Easy', 'Medium', 'Hard'];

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

function Games({ st }: { st: SupplyStatus }) {
  return (
    <Rows>
      {st.games.map((g) => (
        <Row
          key={g.game}
          to={supplyPath(g.game)}
          icon={<GameIcon src={g.icon} name={g.name} size={36} />}
          title={g.name}
          detail={about(g)}
          status={g.low ? 'Low' : undefined}
          strong={g.low}
        />
      ))}
    </Rows>
  );
}

/** The section on the moderation page. */
export function Summary() {
  const loaded = useApi<SupplyStatus>('/supply');
  if (loaded.status !== 'ready') return null;
  const st = loaded.data;
  const waiting = st.games.reduce((n, g) => n + g.waiting, 0);
  return (
    <Section
      title="Puzzle supply"
      aside={waiting ? `${waiting.toLocaleString()} to review` : undefined}
    >
      <div className="supply-stack">
        <Warning st={st} />
        {st.games.length > 0 && <Games st={st} />}
        <Link className="text-link supply-link" to={supplyPath()}>
          {st.games.length ? 'Import puzzles and see reported mistakes' : 'Import puzzles'}
        </Link>
      </div>
    </Section>
  );
}

function Shell({ back, children }: { back: { to: string; label: string }; children: ReactNode }) {
  const { actor } = useSession();
  return (
    <Page back={back}>
      <main className="column supply">
        {can(actor, 'moderate') ? (
          children
        ) : (
          <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
            Only moderators can review puzzles.
          </Notice>
        )}
      </main>
    </Page>
  );
}

function Import({ done }: { done: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const act = useAction();
  const [said, setSaid] = useState('');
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
        if (added) done();
      }
    });
  return (
    <Section title="Import">
      <div className="supply-stack">
        <p className="muted">
          Choose batch files made by the puzzle scripts. Everything waits for review.
        </p>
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
        <div className="actions">
          <Button disabled={act.busy} onClick={() => input.current?.click()}>
            {act.busy ? 'Importing…' : 'Choose batch files'}
          </Button>
        </div>
        {said && (
          <p className="hint" role="status">
            {said}
          </p>
        )}
        <Problem>{act.error}</Problem>
      </div>
    </Section>
  );
}

export function Overview() {
  const loaded = useLoad('supply', () => api<SupplyStatus>('/supply'), { keep: true });
  return (
    <Shell back={{ to: '/moderation', label: 'Moderation' }}>
      <h1 className="heading">Puzzle supply</h1>
      <Load of={loaded}>
        {(st) => (
          <>
            <Warning st={st} />
            <Section title="Games">
              {st.games.length ? (
                <Games st={st} />
              ) : (
                <p className="muted">No batches yet. Every game serves its built-in puzzles.</p>
              )}
            </Section>
          </>
        )}
      </Load>
      <Import done={loaded.retry} />
      <Inbox mistakes />
    </Shell>
  );
}

function Item({ item, out, action }: { item: SupplyItem; out?: boolean; action?: ReactNode }) {
  const meta = [item.group, item.level && LEVEL[item.level]].filter(Boolean).join(' · ');
  return (
    <li className="supply-item" data-out={out || undefined}>
      <div className="supply-text">
        <p className="supply-ask">{item.ask}</p>
        <p className="supply-answer">{item.answer}</p>
        {item.detail && <p className="supply-detail">{item.detail}</p>}
        {item.error && <p className="hint">{item.error}</p>}
        <p className="supply-meta">
          {item.sources.map((s) => (
            <a key={s.url} className="text-link" href={s.url} target="_blank" rel="noreferrer">
              {s.label}
            </a>
          ))}
          {meta && <span className="hint">{meta}</span>}
        </p>
      </div>
      {action && <div className="supply-act">{action}</div>}
    </li>
  );
}

const decide = (slug: string, ids: number[], state: SupplyState) =>
  ids.length
    ? api<SupplyGame>(`/supply/${encodeURIComponent(slug)}/decide`, { ids, state })
    : Promise.resolve(null);

function Queue({
  first,
  state,
  changed,
}: {
  first: SupplyPage;
  state: SupplyState;
  changed: (g: SupplyGame) => void;
}) {
  const [page, setPage] = useState(first);
  const [out, setOut] = useState<ReadonlySet<number>>(new Set());
  const act = useAction();
  const slug = first.game.game;
  const next = async () => {
    const p = await api<SupplyPage>(`/supply/${encodeURIComponent(slug)}?state=${state}`);
    setPage(p);
    setOut(new Set());
    changed(p.game);
  };
  const ids = page.items.map((i) => i.id);
  const kept = ids.filter((i) => !out.has(i));
  const finish = () =>
    act.run(async () => {
      await decide(slug, [...out], 'rejected');
      await decide(slug, kept, 'approved');
      await next();
      scrollTo({ top: 0 });
    });
  const more = () =>
    act.run(async () => {
      const p = await api<SupplyPage>(
        `/supply/${encodeURIComponent(slug)}?state=${state}&after=${page.after}`,
      );
      setPage({ ...p, items: [...page.items, ...p.items] });
    });
  const one = (id: number, to: SupplyState) =>
    act.run(async () => {
      await decide(slug, [id], to);
      await next();
    });
  const toggle = (id: number) => {
    const s = new Set(out);
    if (!s.delete(id)) s.add(id);
    setOut(s);
  };

  if (!ids.length)
    return (
      <p className="muted supply-empty">
        {state === 'waiting'
          ? 'All caught up. Approved puzzles fill the next open days.'
          : state === 'approved'
            ? 'No approved items are waiting for a day.'
            : 'Nothing rejected.'}
      </p>
    );
  const batches = [...new Set(page.items.map((i) => i.batch))].join(', ');
  return (
    <>
      <p className="hint supply-note">
        {state === 'waiting'
          ? `${batches}. Reject anything wrong, then approve the rest.`
          : state === 'approved'
            ? `These join a day once ${page.game.per} are approved.`
            : batches}
      </p>
      <ul className="supply-list">
        {page.items.map((i) => (
          <Item
            key={i.id}
            item={i}
            out={out.has(i.id)}
            action={
              state === 'waiting' ? (
                <Button
                  kind={out.has(i.id) ? 'secondary' : 'quiet'}
                  aria-pressed={out.has(i.id)}
                  disabled={act.busy}
                  onClick={() => toggle(i.id)}
                >
                  {out.has(i.id) ? 'Undo' : 'Reject'}
                </Button>
              ) : state === 'approved' ? (
                <Button kind="quiet" disabled={act.busy} onClick={() => one(i.id, 'rejected')}>
                  Reject
                </Button>
              ) : (
                <Button kind="quiet" disabled={act.busy} onClick={() => one(i.id, 'waiting')}>
                  Review again
                </Button>
              )
            }
          />
        ))}
      </ul>
      {state !== 'waiting' && <Problem>{act.error}</Problem>}
      {state !== 'waiting' && page.after && (
        <div className="actions">
          <Button kind="quiet" disabled={act.busy} onClick={more}>
            Show more
          </Button>
        </div>
      )}
      {state === 'waiting' && (
        <div className="supply-bar">
          <Problem>{act.error}</Problem>
          <div className="actions">
            <Button kind="primary" disabled={act.busy} onClick={finish}>
              {kept.length ? `Approve ${kept.length}` : `Reject ${out.size}`}
              {kept.length > 0 && out.size > 0 && `, reject ${out.size}`}
            </Button>
            <span className="hint">
              {ids.length} of {page.game.waiting.toLocaleString()} shown
            </span>
          </div>
        </div>
      )}
    </>
  );
}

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
  const [asking, setAsking] = useState(false);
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
        <span className="supply-peek">{d.items[0]?.ask}</span>
        {label && <span className="tag">{label}</span>}
      </summary>
      <ul className="supply-list">
        {d.items.map((i) => (
          <Item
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
                      changed(await api<SupplyDays>(`/supply/${encodeURIComponent(slug)}/days`));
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
      <Problem>{act.error}</Problem>
      {d.live ? (
        <p className="hint">This day is being played. You can withdraw it once it's over.</p>
      ) : (
        <div className="actions">
          {asking ? (
            <>
              <Button
                disabled={act.busy}
                onClick={() =>
                  act.run(async () =>
                    changed(
                      await api<SupplyDays>(
                        `/supply/${encodeURIComponent(slug)}/days/${d.day}/drop`,
                        {},
                      ),
                    ),
                  )
                }
              >
                Confirm withdraw
              </Button>
              <Button kind="quiet" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              {!future && <span className="hint">Replays of this day are cleared.</span>}
            </>
          ) : (
            <Button kind="quiet" disabled={act.busy} onClick={() => setAsking(true)}>
              Withdraw day
            </Button>
          )}
        </div>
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
    `/supply/${encodeURIComponent(slug)}/days${only ? `?day=${encodeURIComponent(only)}` : ''}`,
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
            const next = await api<SupplyDays>(
              `/supply/${encodeURIComponent(slug)}/days?after=${after}`,
            );
            setNow({ ...next, days: [...days, ...next.days] });
          });
        if (!days.length)
          return (
            <p className="muted supply-empty">
              {only ? (
                <>
                  {shortDay(only)} used a built-in or uploaded puzzle. Fix built-in puzzles in the
                  game's source, or see{' '}
                  <Link className="text-link" to={contentPage(slug)}>
                    Daily content
                  </Link>
                  .
                </>
              ) : (
                'Nothing scheduled yet.'
              )}
            </p>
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

function Body({ slug, only }: { slug: string; only: string | null }) {
  const [tab, setTab] = useState<Tab>(only ? 'days' : 'waiting');
  const [game, setGame] = useState<SupplyGame>();
  const state = tab === 'days' ? 'waiting' : tab;
  const loaded = useLoad(`${slug} ${tab}`, () =>
    api<SupplyPage>(`/supply/${encodeURIComponent(slug)}?state=${state}`),
  );
  const g = game ?? (loaded.status === 'ready' ? loaded.data.game : undefined);

  // Scheduling runs in the background, so follow it briefly.
  const busy = !!g && !g.error && g.spare >= g.per;
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!busy || polls > 20) return;
    const t = setTimeout(async () => {
      const st = await api<SupplyStatus>('/supply').catch(() => null);
      const now = st?.games.find((x) => x.game === slug);
      if (now) setGame(now);
      setPolls((n) => n + 1);
    }, 1500);
    return () => clearTimeout(t);
  }, [busy, polls, slug]);
  const changed = (next: SupplyGame) => {
    setGame(next);
    setPolls(0);
  };

  return (
    <>
      {g && (
        <>
          <h1 className="heading">{g.name}</h1>
          {g.per > 0 && (
            <p className="muted">
              {left(g)}
              {g.until && `, through ${shortDay(g.until)}`}
              {g.low && '. Running low.'}
            </p>
          )}
          {g.error && <Problem>Scheduling stopped. {g.error}</Problem>}
          {only ? (
            <p className="supply-note">
              {g.per > 0 && (
                <Link className="text-link" to={supplyPath(slug)}>
                  See all of {g.name}
                </Link>
              )}
            </p>
          ) : (
            <Tabs<Tab>
              label="Puzzles"
              scroll
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'waiting', label: `To review ${g.waiting}` },
                { id: 'days', label: `Scheduled ${g.ahead}` },
                ...(g.spare || tab === 'approved'
                  ? [{ id: 'approved' as const, label: `Spare ${g.spare}` }]
                  : []),
                { id: 'rejected', label: `Rejected ${g.rejected}` },
              ]}
            />
          )}
        </>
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
    <Shell back={{ to: supplyPath(), label: 'Puzzle supply' }}>
      <Body key={`${params.slug} ${only}`} slug={params.slug} only={only} />
    </Shell>
  );
}

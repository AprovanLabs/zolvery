import { useEffect, useState } from 'react';
import type {
  GeneratedBatch,
  GeneratedDay,
  GeneratedGame,
  GeneratedStatus,
  GenerateStatus,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { plural } from '../app/format';
import { Excerpt, Fold, Item, Items, Stack, Tag } from '../app/manage';
import { recount } from '../app/moderation';
import { Link } from '../app/router';
import { Button, Load, Problem, Section } from '../app/ui';
import { Spend, usd } from '../assist/Budget';
import { shortDay } from '../boards/format';
import { contentPage } from '../play/model';
import './generate.css';

const LABEL: Record<GeneratedStatus, string> = {
  waiting: 'Waiting',
  making: 'Generating',
  failed: 'Failed, built-in puzzle',
  held: 'Needs approval',
  stored: 'Scheduled',
  replaced: 'Replaced by your content',
  dropped: 'Withdrawn',
};

/** Told when requested puzzles join the schedule. */
export const scheduled = new Set<() => void>();

type Act = (game: string, day: string, what: 'approve' | 'drop' | 'retry') => Promise<void>;

function Day({
  g,
  d,
  today,
  act,
  added = false,
}: {
  g: Pick<GeneratedGame, 'game' | 'name' | 'active'>;
  d: GeneratedDay;
  today: string;
  act: Act;
  /** Made after its day had passed, so it may still be approved. */
  added?: boolean;
}) {
  const run = useAction();
  const go = (what: 'approve' | 'drop' | 'retry') => run.run(() => act(g.game, d.day, what));
  const future = d.day > today;
  const again = g.active && future && d.status !== 'replaced';
  const approve = (future || added) && d.status === 'held';
  // A day under way keeps its puzzle, so everyone plays the same one.
  const drop = d.status === 'held' || (d.status === 'stored' && d.day !== today);
  const label =
    d.status === 'stored' && !future
      ? d.day === today
        ? 'Live'
        : 'In the archive'
      : LABEL[d.status];
  const acts =
    approve || drop || (again && d.status !== 'making' && (d.status !== 'waiting' || d.error));
  return (
    <Item
      label={`${g.name} ${shortDay(d.day)}`}
      title={shortDay(d.day)}
      end={<Tag strong={d.status === 'held' || d.status === 'failed'}>{label}</Tag>}
      actions={
        acts && (
          <div className="actions">
            {approve && (
              <Button small kind="primary" disabled={run.busy} onClick={() => go('approve')}>
                Approve
              </Button>
            )}
            {again && (
              <Button small disabled={run.busy} onClick={() => go('retry')}>
                Generate again
              </Button>
            )}
            {drop && (
              <Button kind="quiet" disabled={run.busy} onClick={() => go('drop')}>
                Withdraw
              </Button>
            )}
          </div>
        )
      }
    >
      {d.error && <p className="hint">{d.error}</p>}
      {d.preview &&
        (d.status === 'held' ? (
          <Excerpt>{d.preview}</Excerpt>
        ) : (
          <Fold label="Show puzzle">
            <Excerpt>{d.preview}</Excerpt>
          </Fold>
        ))}
      <Problem>{run.error}</Problem>
    </Item>
  );
}

function Panel({ initial }: { initial: GenerateStatus }) {
  const [st, setSt] = useState(initial);
  const { day: today } = useSession();
  const busy = st.games.some((g) =>
    g.days.some(
      (d) =>
        d.status === 'making' ||
        (g.active && st.cap > 0 && d.status === 'waiting' && !d.error && d.day > today),
    ),
  );
  // Follows work in progress for a while. A day held back by its budget can wait until tomorrow.
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!busy || polls > 60) return;
    const t = setTimeout(() => {
      api<GenerateStatus>('/generate')
        .then(setSt, () => {})
        .finally(() => setPolls((n) => n + 1));
    }, 3000);
    return () => clearTimeout(t);
  }, [busy, polls]);
  useEffect(() => {
    const again = () => void api<GenerateStatus>('/generate').then(setSt, () => {});
    scheduled.add(again);
    return () => void scheduled.delete(again);
  }, []);
  const update = (next: GenerateStatus) => {
    setSt(next);
    setPolls(0);
    recount();
  };
  const act: Act = async (game, day, what) =>
    update(
      await api<GenerateStatus>(`/generate/games/${encodeURIComponent(game)}/${day}/${what}`, {}),
    );

  return (
    <Stack>
      {st.enabled ? (
        <Fold label={`Budget: ${usd(st.spent)} of ${usd(st.cap)} spent today`}>
          <Spend
            budget={st}
            max={st.max}
            path="/generate/budget"
            saved={update}
            label="Generation cap in dollars"
            action="Set generation cap"
            hint={`Separate from AI help, up to $${st.max}. Days without a generated puzzle use the game's built-in one. Set 0 to pause.`}
          />
        </Fold>
      ) : (
        <p className="muted">Generation is off. Puzzles made earlier still run.</p>
      )}
      {st.games.map((g) => (
        <div className="card gen-game" key={g.game}>
          <div className="gen-head">
            <h3>{g.name}</h3>
            {g.active && (
              <span className="hint">
                {usd(g.spent)} of {usd(g.budget)}
              </span>
            )}
          </div>
          {g.days.some((d) => d.day >= today) ? (
            <Items>
              {g.days
                .filter((d) => d.day >= today)
                .map((d) => (
                  <Day key={d.day} g={g} d={d} today={today} act={act} />
                ))}
            </Items>
          ) : (
            g.active && <p className="hint">Every upcoming day already has content.</p>
          )}
          {g.days.some((d) => d.day < today) && (
            <Fold label="Past days">
              <p className="hint">
                Withdrawing a past day clears its replays. New ones use the built-in puzzle.
              </p>
              <Items>
                {g.days
                  .filter((d) => d.day < today)
                  .reverse()
                  .map((d) => (
                    <Day key={d.day} g={g} d={d} today={today} act={act} />
                  ))}
              </Items>
            </Fold>
          )}
          <Link className="text-link gen-link" to={contentPage(g.game)}>
            Upload your own content
          </Link>
        </div>
      ))}
    </Stack>
  );
}

export function Generated() {
  const loaded = useApi<GenerateStatus>('/generate');
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'error')
    return (
      <Section title="Generated dailies">
        <Load of={loaded}>{() => null}</Load>
      </Section>
    );
  if (!loaded.data.enabled && !loaded.data.games.length) return null;
  return (
    <Section title="Generated dailies">
      <Panel initial={loaded.data} />
    </Section>
  );
}

/** The days of one batch of past days, or of upcoming days when `ahead`, whose request stops it itself. */
export function GeneratedDays({
  batch,
  changed,
  ahead = false,
}: Slots['content.batch'] & { ahead?: boolean }) {
  const { day: today } = useSession();
  const path = `/generate/batches/${batch.id}`;
  const [pages, setPages] = useState(1);
  const loaded = useLoad(
    `${path} ${pages} ${batch.made} ${batch.held}`,
    async () => {
      let page = await api<GeneratedBatch>(path);
      const days = [...page.days];
      for (let i = 1; i < pages && page.before; i++) {
        page = await api<GeneratedBatch>(`${path}?before=${page.before}`);
        days.push(...page.days);
      }
      return { ...page, days };
    },
    { keep: true },
  );
  const run = useAction();
  const refresh = () => {
    loaded.retry();
    changed();
  };
  const whole = (what: 'approve' | 'stop') =>
    run.run(async () => {
      try {
        await api(`${path}/${what}`, {});
      } finally {
        refresh();
      }
    });
  const act: Act = async (game, day, what) => {
    await api(`/generate/games/${encodeURIComponent(game)}/${day}/${what}`, {});
    refresh();
  };
  return (
    <Stack>
      <Problem>{run.error}</Problem>
      {(batch.held > 0 || !ahead) && (
        <div className="actions">
          {batch.held > 0 && (
            <Button small kind="primary" disabled={run.busy} onClick={() => whole('approve')}>
              Approve {batch.held === 1 ? '1 day' : `all ${plural(batch.held, 'day')}`}
            </Button>
          )}
          {batch.status === 'running' && !ahead && (
            <Button small disabled={run.busy} onClick={() => whole('stop')}>
              Stop generating
            </Button>
          )}
        </div>
      )}
      {batch.made > 0 && (
        <Load of={loaded}>
          {(b) => (
            <>
              <Items>
                {b.days.map((d) => (
                  <Day
                    key={d.day}
                    g={{ game: b.game, name: b.name, active: false }}
                    d={d}
                    today={today}
                    act={act}
                    added={!ahead}
                  />
                ))}
              </Items>
              {b.before && (
                <Button small onClick={() => setPages(pages + 1)}>
                  Show earlier days
                </Button>
              )}
            </>
          )}
        </Load>
      )}
    </Stack>
  );
}

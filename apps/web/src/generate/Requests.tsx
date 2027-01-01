import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GenerateRequest,
  GenerateRequests,
  NewGenerateRequest,
  RequestableGame,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago, number, plural } from '../app/format';
import { Empty, Fold, Item, Items, Stack, Tag, Task } from '../app/manage';
import { recount } from '../app/moderation';
import {
  Button,
  Chips,
  Dialog,
  GameIcon,
  Load,
  Meter,
  Problem,
  Row,
  Rows,
  SearchField,
  Section,
} from '../app/ui';
import { usd } from '../assist/Budget';
import { shortDay } from '../boards/format';
import { GeneratedDays, scheduled } from './Generated';
import './generate.css';

const TITLE = 'Make more puzzles';
const PATH = '/generate/requests';
/** Games shown before the list is searched. */
const FEW = 6;

const unit = (span: RequestableGame['span']) => (span === 'week' ? 'week' : 'puzzle');
const left = (g: RequestableGame) =>
  g.ahead && g.until
    ? `${plural(g.ahead, 'day')} left, through ${shortDay(g.until)}`
    : 'Nothing scheduled';
const shipped = (g: RequestableGame) => (g.builtIn ? `About ${number.format(g.builtIn)} built in` : '');

function Ask({
  g,
  done,
  close,
}: {
  g: RequestableGame;
  done: (next: GenerateRequests) => void;
  close: () => void;
}) {
  const week = g.span === 'week';
  const usual = week ? 4 : g.kind === 'model' ? 3 : 14;
  const [typed, setTyped] = useState(String(Math.min(usual, g.most)));
  const { busy, error, setError, run } = useAction();
  const n = Number(typed);
  const ok = Number.isInteger(n) && n >= 1 && n <= g.most;
  const set = (v: string) => {
    setTyped(v);
    setError(null);
  };
  const picks = (
    week ? [1, 2, 4, 8, 12] : g.kind === 'model' ? [1, 3, 7, 14] : [7, 14, 30, 60, 100]
  )
    .filter((v) => v <= g.most)
    .map((v) => ({ value: String(v), label: String(v) }));
  const send = () =>
    run(async () => {
      const ask: NewGenerateRequest = { game: g.game, count: n };
      done(await api<GenerateRequests>(PATH, ask));
    });
  return (
    <Dialog title={g.name} onClose={close}>
      <form
        className="form gen-ask"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) void send();
        }}
      >
        <Rows>
          <Row
            icon={<GameIcon src={g.icon} name={g.name} size={40} />}
            title={left(g)}
            detail={shipped(g) || undefined}
          />
        </Rows>
        <label className="field">
          <span>
            {week ? 'Weeks' : 'Puzzles'} to make (up to {g.most})
          </span>
          <input
            type="number"
            required
            min={1}
            max={g.most}
            step={1}
            inputMode="numeric"
            value={typed}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {picks.length > 1 && (
          <Chips label="Common amounts" options={picks} on={(v) => v === typed} onToggle={set} />
        )}
        <p className="hint">
          {week
            ? 'Each fills the next free week, Monday to Sunday.'
            : 'Each fills the next free day, starting tomorrow.'}{' '}
          {g.kind === 'model' && "Made with AI from today's generation budget. "}
          {g.approval
            ? 'Each one waits for your approval.'
            : 'Each one is scheduled as soon as it passes its checks.'}
        </p>
        <Problem>{error}</Problem>
        <div className="actions">
          <Button kind="primary" type="submit" disabled={busy || !ok}>
            {busy ? 'Starting…' : ok ? `Make ${plural(n, unit(g.span))}` : 'Make puzzles'}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function stateOf(r: GenerateRequest) {
  if (r.status === 'done') return 'Finished';
  if (r.status === 'stopped') return 'Stopped';
  if (r.resting) return 'Waiting to retry';
  return r.active ? 'Making' : 'Queued';
}

function Request({
  r,
  icon,
  changed,
}: {
  r: GenerateRequest;
  icon: string | null;
  changed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const going = r.status === 'running';
  const shown = open || r.held > 0;
  const latest = r.failures[0];
  // The reason a request stopped often repeats its latest failure.
  const why = r.error && r.error !== latest?.error ? r.error : null;
  const failures = r.failures.map((f, i) => (
    <li key={i}>
      {shortDay(f.day)}: {f.error}
    </li>
  ));
  const stop = () =>
    run(async () => {
      try {
        await api(`/generate/batches/${r.id}/stop`, {});
      } finally {
        changed();
      }
    });
  return (
    <Item
      label={`${r.name}, ${plural(r.count, unit(r.span))}`}
      icon={<GameIcon src={icon} name={r.name} size={36} />}
      title={r.name}
      facts={[
        `${r.made} of ${plural(r.count, unit(r.span))} made`,
        r.from &&
          r.to &&
          (r.from === r.to ? shortDay(r.from) : `${shortDay(r.from)} – ${shortDay(r.to)}`),
        r.failed > 0 && `${r.failed} failed`,
        r.spent > 0 && `${usd(r.spent)} spent`,
        !going && ago(r.at),
      ]}
      end={<Tag strong={r.held > 0}>{r.held > 0 && !going ? 'Needs approval' : stateOf(r)}</Tag>}
      actions={
        (going || (r.made > 0 && !r.held)) && (
          <div className="actions">
            {r.made > 0 && !r.held && (
              <Button small aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? 'Hide days' : 'Show days'}
              </Button>
            )}
            {going && (
              <Button small disabled={busy} onClick={stop}>
                Stop
              </Button>
            )}
          </div>
        )
      }
    >
      {going && <Meter value={r.made} max={r.count} />}
      {why && <p className="hint gen-text">{why}</p>}
      {r.failures.length > 0 &&
        (r.failures.length === 1 && !why ? (
          <ul className="hint gen-text gen-failures">{failures}</ul>
        ) : (
          <Fold
            label={
              r.failed > r.failures.length ? `Latest ${r.failures.length} failures` : 'Failures'
            }
          >
            <ul className="hint gen-text gen-failures">{failures}</ul>
          </Fold>
        ))}
      <Problem>{error}</Problem>
      {shown && r.made > 0 && <GeneratedDays batch={r} changed={changed} ahead />}
    </Item>
  );
}

function Panel({ initial }: { initial: GenerateRequests }) {
  const [st, setSt] = useState(initial);
  const [asking, setAsking] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const [polls, setPolls] = useState(0);
  const seen = useRef(initial);
  /** Counts changes made here, so an older poll can't undo one. */
  const turn = useRef(0);

  const take = useCallback((next: GenerateRequests) => {
    const before = seen.current.requests;
    seen.current = next;
    setSt(next);
    const moved = next.requests.some((r) => {
      const was = before.find((b) => b.id === r.id);
      return r.kind === 'model' && (was?.made !== r.made || was?.held !== r.held);
    });
    if (moved) {
      for (const f of scheduled) f();
      recount();
    }
  }, []);
  const reload = useCallback(() => {
    const mine = ++turn.current;
    api<GenerateRequests>(PATH)
      .then(
        (next) => mine === turn.current && take(next),
        () => {},
      )
      .finally(() => setPolls((n) => n + 1));
  }, [take]);

  const going = st.requests.filter((r) => r.status === 'running');
  const wait = !going.length ? 0 : going.every((r) => r.resting) ? 10_000 : 1500;
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(reload, wait);
    return () => clearTimeout(t);
  }, [wait, polls, reload]);

  const many = st.games.length > FEW;
  const q = find.trim().toLowerCase();
  const found = q ? st.games.filter((g) => g.name.toLowerCase().includes(q)) : st.games;
  const games = q || all ? found : found.slice(0, FEW);
  const asked = st.games.find((g) => g.game === asking);
  const iconOf = (slug: string) => st.games.find((g) => g.game === slug)?.icon ?? null;
  const item = (r: GenerateRequest) => (
    <Request key={r.id} r={r} icon={iconOf(r.game)} changed={reload} />
  );
  const recent = st.requests.slice(0, 3);
  const older = st.requests.slice(3);

  return (
    <Stack>
      {st.games.length > 0 && (
        <>
          <p className="muted">
            Choose a game to fill its coming days. Days without a new puzzle use a built-in one.
          </p>
          {many && <SearchField label="Find a game" value={find} onChange={setFind} />}
          {games.length ? (
            <Rows>
              {games.map((g) => {
                const busy = going.some((r) => r.game === g.game);
                return (
                  <Row
                    key={g.game}
                    icon={<GameIcon src={g.icon} name={g.name} size={40} lazy />}
                    title={g.name}
                    detail={[left(g), shipped(g)].filter(Boolean).join(' · ')}
                    status={busy ? 'Making' : !g.most ? 'Full' : undefined}
                    actions={
                      !busy &&
                      g.most > 0 && (
                        <Button
                          small
                          aria-label={`Make more for ${g.name}`}
                          onClick={() => setAsking(g.game)}
                        >
                          Make more
                        </Button>
                      )
                    }
                  />
                );
              })}
            </Rows>
          ) : (
            <p className="muted">No game matches “{find.trim()}”.</p>
          )}
          {many && !q && !all && (
            <div className="actions">
              <Button kind="quiet" onClick={() => setAll(true)}>
                Show all {st.games.length} games
              </Button>
            </div>
          )}
        </>
      )}
      {recent.length > 0 && (
        <Task title="Recent requests">
          <Items framed>{recent.map(item)}</Items>
          {older.length > 0 && (
            <Fold label={`${older.length} earlier`}>
              <Items>{older.map(item)}</Items>
            </Fold>
          )}
        </Task>
      )}
      {asked && (
        <Ask
          g={asked}
          close={() => setAsking(null)}
          done={(next) => {
            turn.current++;
            take(next);
            setAsking(null);
            setPolls((n) => n + 1);
          }}
        />
      )}
    </Stack>
  );
}

export function Requests() {
  const loaded = useApi<GenerateRequests>(PATH);
  if (loaded.status === 'loading') return null;
  return (
    <Section title={TITLE}>
      <Load of={loaded}>
        {(st) =>
          st.games.length || st.requests.length ? (
            <Panel initial={st} />
          ) : (
            <Empty icon="grid" title="No generators yet.">
              Games whose puzzles the server can make will show up here.
            </Empty>
          )
        }
      </Load>
    </Section>
  );
}

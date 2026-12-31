import { useEffect, useState } from 'react';
import {
  type BackfillBatch,
  type BackfillRequest,
  type BackfillResult,
  type BackfillSource,
  type BackfillStatus,
  can,
  type GameSummary,
  hasArchive,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { plural } from '../app/format';
import { Fold, Stack, Tag } from '../app/manage';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import {
  Button,
  ChoiceRow,
  Load,
  Meter,
  optionsOf,
  Problem,
  Section,
  SelectRow,
  SwitchRow,
} from '../app/ui';
import { usd } from '../assist/Budget';
import { showContent } from '../boards/text';
import { readBatch, type Upload } from './batch';
import { archivePage, backfillApi, shortDay, span } from './model';
import './backfill.css';

const TITLE = 'Add past days';
const NAMES: Record<BackfillSource, string> = {
  builtin: 'Built-in',
  upload: 'Upload',
  generate: 'Generate',
};
const STATE: Record<BackfillBatch['status'], string> = {
  running: 'Generating',
  done: 'Finished',
  stopped: 'Stopped',
};

const start = (batch: number) => String(Math.min(7, batch));
const cents = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

function Batch({ batch, changed }: { batch: BackfillBatch; changed: () => void }) {
  const [open, setOpen] = useState(batch.held > 0 || batch.status === 'running');
  useEffect(() => {
    if (batch.held > 0) setOpen(true);
  }, [batch.held]);
  return (
    <div className="card fill-batch">
      <div className="fill-head">
        <b>
          {batch.made} of {plural(batch.count, 'day')} generated
        </b>
        <Tag>{batch.resting ? 'Waiting to retry' : STATE[batch.status]}</Tag>
      </div>
      {batch.status === 'running' && <Meter value={batch.made} max={batch.count} />}
      <p className="hint">
        {usd(batch.spent)} of {usd(batch.ceiling)} spent
        {batch.held > 0 && ` · ${batch.held} waiting for approval`}
      </p>
      {batch.error && <p className="hint fill-text">{batch.error}</p>}
      {open ? (
        <Slot name="content.batch" props={{ batch, changed }} />
      ) : (
        batch.made > 0 && (
          <div className="actions">
            <Button small onClick={() => setOpen(true)}>
              Show days
            </Button>
          </div>
        )
      )}
    </div>
  );
}

function Form({
  slug,
  st,
  saved,
}: {
  slug: string;
  st: BackfillStatus;
  saved: (note: string) => void;
}) {
  const sources = (['builtin', 'upload', 'generate'] as const).filter((s) => st[s]);
  const [source, setSource] = useState<BackfillSource>(
    sources.find((s) => st[s]!.batch > 0) ?? sources[0],
  );
  const room = st[source] ?? st[sources[0]]!;
  const [counted, setCount] = useState<string | null>(null);
  const count = counted ?? start(room.batch);
  const [text, setText] = useState('');
  const [titles, setTitles] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const most = cents(st.generate?.ceiling ?? 0);
  const [typed, setCeiling] = useState<string | null>(null);
  const ceiling = typed ?? most.toFixed(2);
  const [preview, setPreview] = useState<{ ask: BackfillRequest; got: BackfillResult } | null>(
    null,
  );
  const { busy, error, setError, run } = useAction();
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPreview(null);
      setError(null);
    };

  let list: Upload[] = [];
  let unread = '';
  if (source === 'upload')
    try {
      list = readBatch(text);
    } catch (e) {
      unread = (e as Error).message;
    }
  const n = source === 'upload' ? list.length : Number(count);
  const broke = source === 'generate' && most <= 0;
  const running = source === 'generate' && st.batches.some((b) => b.status === 'running');
  const pending =
    source === 'builtin' &&
    (st.entries.some((e) => e.held) ||
      st.batches.some((b) => b.status === 'running' || b.held > 0));
  const blocked = !room.batch
    ? `This game has reached its limit of ${room.most} days.`
    : running
      ? 'Another batch can start once this one ends.'
      : broke
        ? 'The budget for generated past days is used up.'
        : pending
          ? 'Built-in days can be added once the waiting days are finished.'
          : '';

  const ask = (): BackfillRequest => ({
    source,
    ...(source === 'upload'
      ? {
          entries: list.map((e, i) => {
            const title = (titles[i] ?? e.title ?? '').trim();
            return { content: e.content, ...(title ? { title } : {}) };
          }),
        }
      : { count: n }),
    ...(replace && source !== 'builtin' ? { replace } : {}),
    ...(source === 'generate' ? { ceiling: Number(ceiling) } : {}),
  });
  const path = backfillApi(slug);
  const look = () =>
    run(async () => {
      const a = ask();
      setPreview({ ask: a, got: await api<BackfillResult>(path, a) });
    });
  const confirm = () =>
    run(async () => {
      const { ask: a, got } = preview!;
      setPreview(null);
      const out = await api<BackfillResult>(path, {
        ...a,
        confirm: true,
        ...(source === 'generate' ? {} : { expect: got.keys }),
      });
      const days = plural(out.keys.length, 'day');
      setText('');
      setTitles([]);
      setCount(null);
      setCeiling(null);
      saved(
        out.batch
          ? ''
          : out.held
            ? `Sent ${days} for review. Players get them once they're approved.`
            : `Added ${days}: ${span(out.keys)}.`,
      );
    });

  const g = st.generate;
  return (
    <form
      className="form fill-form"
      onSubmit={(e) => {
        e.preventDefault();
        void (preview ? confirm() : look());
      }}
    >
      {sources.length > 1 && (
        <ChoiceRow
          label="Source"
          value={source}
          options={optionsOf(NAMES, sources)}
          onChange={(v) => {
            edit(setSource)(v);
            setCount(null);
          }}
        />
      )}
      <p className="hint">
        {source === 'builtin' && "The game makes these puzzles itself, before the archive's start."}
        {source === 'upload' &&
          `One puzzle per line, or a JSON list. Separate longer puzzles with a line of ---. Up to ${room.batch} at a time, ${st.upload!.chars / 1024} KB each.`}
        {source === 'generate' &&
          g &&
          `Made in the background after upcoming days. ${usd(g.spent)} of ${usd(g.budget)} spent on this game, ${usd(g.left)} left for all games.`}{' '}
        {room.used} of {room.most} days added.
      </p>
      {blocked ? (
        <p className="muted">{blocked}</p>
      ) : (
        <>
          {source === 'upload' ? (
            <>
              <label className="field">
                <span>Puzzles, newest day first</span>
                <textarea
                  required
                  rows={6}
                  value={text}
                  placeholder="Text or JSON"
                  onChange={(e) => edit(setText)(e.target.value)}
                />
              </label>
              {list.length > 0 && list.length <= room.batch && (
                <Fold label="Add titles (optional)">
                  {list.map((e, i) => (
                    <label className="field" key={i}>
                      <span className="fill-clip">
                        {i + 1}. {showContent(e.content)}
                      </span>
                      <input
                        aria-label={`Title for puzzle ${i + 1}`}
                        maxLength={st.upload!.title}
                        value={titles[i] ?? e.title ?? ''}
                        onChange={(ev) => {
                          const next = list.map((_, j) => titles[j] ?? list[j].title ?? '');
                          next[i] = ev.target.value;
                          edit(setTitles)(next);
                        }}
                      />
                    </label>
                  ))}
                </Fold>
              )}
            </>
          ) : (
            <div className="fill-pair">
              <label className="field">
                <span>Days to add (up to {room.batch})</span>
                <input
                  type="number"
                  required
                  min={1}
                  max={room.batch}
                  inputMode="numeric"
                  value={count}
                  onChange={(e) => edit(setCount)(e.target.value)}
                />
              </label>
              {source === 'generate' && (
                <label className="field">
                  <span>Spending limit in dollars</span>
                  <input
                    type="number"
                    required
                    min={0.01}
                    max={most}
                    step={0.01}
                    inputMode="decimal"
                    value={ceiling}
                    onChange={(e) => edit(setCeiling)(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
          {st.replace && source !== 'builtin' && (
            <SwitchRow
              label="Replace unplayed days first"
              hint="Fills recent built-in days nobody has played. Available only until paid plans open."
              on={replace}
              onChange={edit(setReplace)}
            />
          )}
          <Problem>
            {unread ||
              (source === 'upload' && n > room.batch && `Add at most ${room.batch} at a time.`) ||
              error}
          </Problem>
          {preview && (
            <div className="card" role="status">
              <b>
                {plural(preview.got.keys.length, 'day')}: {span(preview.got.keys)}
              </b>
              <p className="hint">
                {source === 'generate'
                  ? `Spending stops at ${usd(preview.ask.ceiling!)}. ${preview.got.held ? 'Each puzzle waits for your approval.' : 'Each puzzle opens as soon as it passes its checks.'}`
                  : 'Once players get these days, their puzzles stay fixed.'}
              </p>
            </div>
          )}
          <div className="actions">
            <Button kind="primary" type="submit" disabled={busy || !(n > 0) || n > room.batch}>
              {busy
                ? 'One moment…'
                : !preview
                  ? 'Preview'
                  : source === 'generate'
                    ? `Generate ${plural(n, 'day')}`
                    : `Add ${plural(n, 'day')}`}
            </Button>
            {preview && (
              <Button kind="quiet" disabled={busy} onClick={() => setPreview(null)}>
                Cancel
              </Button>
            )}
          </div>
        </>
      )}
    </form>
  );
}

function Panel({ slug }: { slug: string }) {
  const path = backfillApi(slug);
  const { actor } = useSession();
  const [note, setNote] = useState('');
  const loaded = useLoad(path, () => api<BackfillStatus>(path), { keep: true });
  const reload = loaded.retry;
  const drop = useAction();
  const live =
    loaded.status === 'ready' ? loaded.data.batches.find((b) => b.status === 'running') : null;
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(reload, live.resting ? 15_000 : 3000);
    return () => clearTimeout(t);
  }, [live, reload]);

  return (
    <Load of={loaded}>
      {(st) => (
        <Stack>
          <p className="muted">
            {st.first ? (
              <>
                The archive starts on {shortDay(st.first)}.{' '}
                <Link className="text-link" to={archivePage(slug)}>
                  See past days
                </Link>
              </>
            ) : (
              'The archive is empty. Days you add fill in backward from the most recent one.'
            )}
          </p>
          {(st.builtin || st.upload || st.generate) && (
            <Form
              slug={slug}
              st={st}
              saved={(said) => {
                setNote(said);
                reload();
              }}
            />
          )}
          {note && (
            <p className="muted" role="status">
              {note}
            </p>
          )}
          {st.batches.map((b) => (
            <Batch key={b.id} batch={b} changed={reload} />
          ))}
          {st.entries.length > 0 && (
            <Fold label={`Uploaded past days (${st.upload?.used ?? st.entries.length})`}>
              <div className="fill-added">
                {can(actor, 'moderate') && st.entries.some((e) => !e.held) && (
                  <p className="hint">Withdrawing a day also clears its replays.</p>
                )}
                <Problem>{drop.error}</Problem>
                {st.entries.map((e) => (
                  <div className="fill-day" key={e.key}>
                    <b>{shortDay(e.key)}</b>
                    {e.held && <small className="tag">In review</small>}
                    <span>
                      {e.title && `${e.title} · `}
                      {showContent(e.content)}
                    </span>
                    {(e.held || can(actor, 'moderate')) && (
                      <Button
                        kind="quiet"
                        disabled={drop.busy}
                        aria-label={`Withdraw ${shortDay(e.key)}`}
                        onClick={() =>
                          drop.run(async () => {
                            await api(`${path}/${e.key}`, {}, 'DELETE');
                            setNote(`Withdrew ${shortDay(e.key)}.`);
                            reload();
                          })
                        }
                      >
                        Withdraw
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </Fold>
          )}
        </Stack>
      )}
    </Load>
  );
}

export function Backfill({ game }: Slots['content.more']) {
  return (
    <Section title={TITLE}>
      <Panel slug={game.slug} />
    </Section>
  );
}

export function ModerateBackfill() {
  const { actor } = useSession();
  const games = useApi<GameSummary[]>('/games');
  const [slug, setSlug] = useState('');
  return (
    <Section title={TITLE}>
      <Load of={games}>
        {(all) => (
          <Stack>
            {!slug && <p className="muted">Fill in earlier dates in a game's archive.</p>}
            <SelectRow
              label="Game"
              value={slug}
              onChange={setSlug}
              options={[
                { value: '', label: 'Choose a game' },
                ...all
                  .filter(
                    (g) =>
                      g.ownerId === null && hasArchive(g.manifest) && can(actor, 'game.author', g),
                  )
                  .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name))
                  .map((g) => ({ value: g.slug, label: g.manifest.name })),
              ]}
            />
            {slug && <Panel key={slug} slug={slug} />}
          </Stack>
        )}
      </Load>
    </Section>
  );
}

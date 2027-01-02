import { expect, it, vi } from 'vitest';
import {
  counter,
  createTelemetry,
  duration,
  gauge,
  type Limits,
  NAMED,
  type Options,
  posthogOtlp,
  SILENT,
  signal,
} from '.';
import { collector } from './testing';

const limits: Limits = { series: 3, total: 10, spans: 4, failures: 2, perTrace: 3, logs: 2 };
function make(o: Partial<Options> = {}) {
  const to = collector();
  const t = createTelemetry({ service: 's', release: 'r1', to, sample: 1, limits, ...o });
  return { t, to };
}
const hits = counter('hits', { kind: ['a', 'b'] });
const open = counter('open', { name: NAMED });
const took = duration('took', { kind: ['a', 'b'] }, [10, 100]);

it('sums measurements into one delta point per series', async () => {
  const { t, to } = make();
  const level = gauge('level');
  t.before(() => t.set(level, 7));
  t.count(hits, { kind: 'a' });
  t.add(hits, 2, { kind: 'a' });
  t.record(took, 5, { kind: 'a' });
  t.record(took, 500, { kind: 'a' });
  await t.flush();
  const got = to.read();
  expect(got.points).toHaveLength(3);
  expect(got.sum('hits', { kind: 'a' })).toBe(3);
  expect(got.sum('took')).toBe(2);
  expect(got.sum('level')).toBe(7);
  expect(got.points[0].resource).toEqual({
    'service.name': 's',
    'service.version': 'r1',
    'deployment.environment': 'production',
  });
  const metrics = to.batches[0].resourceMetrics![0].scopeMetrics[0].metrics;
  expect(metrics[0].sum?.aggregationTemporality).toBe(1);
  expect(metrics[1].histogram?.dataPoints[0]).toMatchObject({
    sum: 505,
    bucketCounts: ['1', '0', '1'],
  });
  await t.flush();
  expect(to.read().points).toHaveLength(4);
});

it('keeps unknown values and excess series under other', async () => {
  const { t, to } = make();
  t.count(hits, { kind: 'someone@example.com' as 'a' });
  t.count(open, { name: 'someone@example.com' });
  for (const name of ['w', 'x', 'y', 'z']) t.count(open, { name });
  await t.flush();
  const got = to.read();
  expect(got.text).not.toContain('someone');
  expect(got.sum('hits', { kind: 'other' })).toBe(1);
  expect(got.sum('open', { name: 'other' })).toBe(3);
  expect(got.points.filter((p) => p.name === 'open')).toHaveLength(3);
});

it('samples traces, keeps failures, and caps spans', async () => {
  const none = make({ sample: 0 });
  await none.t.time(took, { labels: { kind: 'a' } }, async () => 1);
  await expect(
    none.t.time(took, { name: 'broke', labels: { kind: 'a' } }, async () => {
      throw new Error('private words');
    }),
  ).rejects.toThrow('private words');
  none.t.start(took, { labels: { kind: 'a' }, trace: false }).end({ failed: true });
  await none.t.flush();
  expect(none.to.read().sum('took')).toBe(3);
  expect(none.to.read().spans.map((s) => [s.name, s.status?.code])).toEqual([['broke', 2]]);
  expect(none.to.read().text).not.toContain('private');

  const { t, to } = make();
  const root = t.start(took, { name: 'root', labels: { kind: 'b' } });
  for (let i = 0; i < 5; i++) root.child('part').end();
  root.end();
  t.start(took, { labels: { kind: 'b' } }).end();
  await t.flush();
  const { spans } = to.read();
  expect(spans).toHaveLength(3);
  const top = spans.find((s) => s.name === 'root')!;
  expect(top.labels).toEqual({ kind: 'b' });
  expect(spans.filter((s) => s.parentSpanId === top.spanId)).toHaveLength(2);
});

it('folds repeated signals into one line', async () => {
  const { t, to } = make();
  const s = signal('broke', 'error', { kind: ['a'] });
  t.log(s, { kind: 'a' });
  t.log(s, { kind: 'a' });
  await t.flush();
  expect(to.read().logs).toMatchObject([
    {
      severityText: 'ERROR',
      body: { stringValue: 'broke' },
      labels: { signal: 'broke', value: 2 },
    },
  ]);
});

it('forgets on stop and survives a failed export', async () => {
  const onError = vi.fn();
  const down = make({ to: { export: () => Promise.reject(new Error('down')) }, onError });
  for (let i = 0; i < 2; i++) {
    down.t.count(hits, { kind: 'a' });
    await down.t.flush();
  }
  expect(onError).toHaveBeenCalledTimes(1);

  const { t, to } = make();
  t.count(hits, { kind: 'a' });
  const late = t.start(took, { labels: { kind: 'a' } });
  t.stop();
  t.count(hits, { kind: 'a' });
  await t.flush();
  t.resume();
  late.end();
  await t.flush();
  expect(to.batches).toEqual([]);
  expect(await SILENT.time(took, {}, async () => 3)).toBe(3);
});

it('posts each signal to its OTLP path', async () => {
  const calls: [string, RequestInit][] = [];
  const fetcher = (async (u: string, i: RequestInit) => {
    calls.push([u, i]);
    return new Response('{}', { status: u.endsWith('logs') ? 429 : 200 });
  }) as typeof fetch;
  const onError = vi.fn();
  const { t } = make({ to: posthogOtlp('https://ph.test', 'phc_x', { fetcher }), onError });
  t.start(took, { labels: { kind: 'a' } }).end();
  t.log(signal('up', 'info'));
  await t.flush();
  expect(calls.map(([u, i]) => [u, Object.keys(JSON.parse(i.body as string))])).toEqual([
    ['https://ph.test/i/v1/metrics', ['resourceMetrics']],
    ['https://ph.test/i/v1/traces', ['resourceSpans']],
    ['https://ph.test/i/v1/logs', ['resourceLogs']],
  ]);
  expect(calls[0][1].headers).toMatchObject({ authorization: 'Bearer phc_x' });
  expect(onError.mock.calls[0][0].message).toBe('logs: answered 429');
});

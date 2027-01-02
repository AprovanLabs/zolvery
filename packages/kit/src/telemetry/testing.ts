// Keeps what telemetry sends, for tests.
import { type OtlpKeyValue, validateExportArgs } from '@utdk/telemetry';
import type { TelemetryClient, TelemetryExportArgs } from '.';

export const labelsOf = (a: OtlpKeyValue[] = []): Record<string, any> =>
  Object.fromEntries(
    a.map(({ key, value: v }) => [
      key,
      v.stringValue ?? v.boolValue ?? v.doubleValue ?? Number(v.intValue),
    ]),
  );

/** Reads batches as flat lists. A histogram's value is its count. */
export function read(batches: TelemetryExportArgs[]) {
  const points = batches.flatMap((b) =>
    (b.resourceMetrics ?? []).flatMap((r) =>
      r.scopeMetrics.flatMap((s) =>
        s.metrics.flatMap((m) =>
          ((m.sum ?? m.gauge ?? m.histogram)!.dataPoints as any[]).map((p) => ({
            name: m.name,
            labels: labelsOf(p.attributes),
            value: Number(p.count ?? p.asInt ?? p.asDouble),
            resource: labelsOf(r.resource?.attributes),
          })),
        ),
      ),
    ),
  );
  const spans = batches.flatMap((b) =>
    (b.resourceSpans ?? []).flatMap((r) =>
      r.scopeSpans.flatMap((s) => s.spans.map((x) => ({ ...x, labels: labelsOf(x.attributes) }))),
    ),
  );
  const logs = batches.flatMap((b) =>
    (b.resourceLogs ?? []).flatMap((r) =>
      r.scopeLogs.flatMap((s) =>
        s.logRecords.map((x) => ({ ...x, labels: labelsOf(x.attributes) })),
      ),
    ),
  );
  return {
    points,
    spans,
    logs,
    /** The sum of a metric's points that carry these labels. */
    sum: (name: string, where: Record<string, string> = {}) =>
      points
        .filter(
          (p) => p.name === name && Object.entries(where).every(([k, v]) => p.labels[k] === v),
        )
        .reduce((n, p) => n + p.value, 0),
    text: JSON.stringify(batches),
  };
}

export function collector(): TelemetryClient & {
  batches: TelemetryExportArgs[];
  read(): ReturnType<typeof read>;
} {
  const batches: TelemetryExportArgs[] = [];
  return {
    batches,
    read: () => read(batches),
    async export(a) {
      validateExportArgs(a);
      batches.push(JSON.parse(JSON.stringify(a)));
      return { accepted: { spans: 0, logs: 0, metrics: 0 } };
    },
  };
}

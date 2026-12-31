// Console output for the editor preview. Published games stay silent.
import type { BridgeCall } from './bridge';
import { type Executor, type Rules, sandboxRules } from './rules';
import { splitSummary } from './summary';

export type LogLevel = 'log' | 'info' | 'warn' | 'error';

export interface LogLine {
  level: LogLevel;
  text: string;
  from: 'rules' | 'view';
}

/** Namespace granted only to preview frames. */
export const DEBUG_NAMESPACE = 'debug';
const MAX_LINES = 20;
const MAX_TEXT = 1000;

const METHODS = `{ log: 'log', debug: 'log', info: 'info', warn: 'warn', error: 'error', trace: 'log', table: 'log', dir: 'log', group: 'log', groupCollapsed: 'log', groupEnd: '', time: '', timeEnd: '', count: '', assert: '' }`;

const show = `function (v) {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return v.name + ': ' + v.message;
  try { var s = JSON.stringify(v); return s === undefined ? String(v) : s; } catch (e) { return String(v); }
}`;

const consoleWith = (sink: string) => `(function () {
  var show = ${show}, methods = ${METHODS}, c = {};
  Object.keys(methods).forEach(function (k) {
    var level = methods[k];
    c[k] = !level ? function () {} : function () {
      try {
        var text = Array.prototype.map.call(arguments, show).join(' ').slice(0, ${MAX_TEXT});
        ${sink}
      } catch (e) {}
    };
  });
  return c;
})()`;

/** Installed before every rules program. Silent unless a preview collects lines. */
export const CONSOLE = `globalThis.console = ${consoleWith(
  `var l = globalThis.__logs; if (l && l.length < ${MAX_LINES}) l.push([level, text]);`,
)};\n`;

/** Installed before a preview's view. Sends lines to the host in small batches. */
export const VIEW_CONSOLE = `(function () {
  var batch = [], timer = 0, total = 0;
  var flush = function () {
    timer = 0;
    var lines = batch.splice(0, 10);
    if (lines.length) tools.${DEBUG_NAMESPACE}.log({ lines: lines }).catch(function () {});
    if (batch.length) timer = setTimeout(flush, 250);
  };
  globalThis.console = ${consoleWith(
    `if (total++ > 500) return; batch.push([level, text.slice(0, 500)]); if (!timer) timer = setTimeout(flush, 100);`,
  )};
})();\n`;

const LEVELS: LogLevel[] = ['log', 'info', 'warn', 'error'];

function read(lines: unknown, from: LogLine['from']): LogLine[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .slice(0, MAX_LINES)
    .filter((l) => Array.isArray(l) && LEVELS.includes(l[0]) && typeof l[1] === 'string')
    .map(([level, text]) => ({ level, text: text.slice(0, MAX_TEXT), from }));
}

/** Runs a rules program and reports what it logged. */
export function previewRules(
  executor: Executor,
  program: string,
  onLog: (lines: LogLine[]) => void,
): Rules {
  const wrapped = `globalThis.__logs = [];\n${splitSummary(program).rules}\n;(function (run) {
  return function (op, input) { return { reply: run(op, input), logs: globalThis.__logs }; };
})(globalThis.__run);`;
  return sandboxRules(
    {
      async run(p, args) {
        const out = (await executor.run(p, args)) as { reply?: unknown; logs?: unknown } | null;
        const lines = read(out?.logs, 'rules');
        if (lines.length) onLog(lines);
        return out?.reply;
      },
    },
    wrapped,
  );
}

/** Adds the preview's log call to a bridge. */
export const debugBridge =
  (next: BridgeCall, onLog: (lines: LogLine[]) => void): BridgeCall =>
  (namespace, operation, args) => {
    if (namespace !== DEBUG_NAMESPACE) return next(namespace, operation, args);
    const lines = read(args.lines, 'view');
    if (lines.length) onLog(lines);
    return {};
  };

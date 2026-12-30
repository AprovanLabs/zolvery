// Host side: mounts a frame and checks everything it sends.
import {
  DEFAULT_LIMITS,
  type FrameLimits,
  MAX_ERROR,
  type Manifest,
  NAME,
  namespaces,
  origin,
  SANDBOX,
  type ServiceCall,
} from './shared';

export { manifestFor } from './shared';
export type { FrameLimits, Manifest, ServiceCall };

type Inputs = Record<string, unknown>;

export interface FrameOptions {
  target: HTMLElement;
  /** URL of a document made by `frameDocument`. */
  src: string;
  manifest: Manifest;
  title?: string;
  inputs?: Inputs;
  call?: ServiceCall;
  onResize?: (height: number) => void;
  maxHeight?: number;
  /** A failure after the first render. */
  onError?: (message: string) => void;
  /** The frame misbehaved after the first render and was removed. */
  onStop?: (reason: string) => void;
  /** The origin frames are served from. Defaults to this page's origin. */
  origin?: string;
  limits?: Partial<FrameLimits>;
}

export interface Frame {
  iframe: HTMLIFrameElement;
  /** Resolves after the first render. */
  ready: Promise<void>;
  /** Renders again with new inputs, keeping component state. */
  update: (inputs: Inputs) => void;
  reveal: (id: string) => void;
  unmount: () => void;
}

export type Message =
  | { type: 'ready' }
  | { type: 'mounted' }
  | { type: 'error'; error: string }
  | { type: 'resize'; height: number }
  | { type: 'call'; id: string; namespace: string; operation: string; args: Inputs };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isName = (v: unknown): v is string => typeof v === 'string' && NAME.test(v);
const text = (v: unknown) =>
  typeof v === 'string' && v ? v.slice(0, MAX_ERROR) : 'The frame failed';

/** Accepts only well-formed, bounded messages. */
export function parseMessage(data: unknown, limits: FrameLimits = DEFAULT_LIMITS): Message | null {
  if (!isRecord(data)) return null;
  switch (data.type) {
    case 'widget-ready':
      return { type: 'ready' };
    case 'widget-mounted':
      return { type: 'mounted' };
    case 'widget-error':
      return { type: 'error', error: text(data.error) };
    case 'widget-log':
      return data.uncaught === true ? { type: 'error', error: text(data.message) } : null;
    case 'widget-resize': {
      const h = data.height;
      if (typeof h !== 'number' || !Number.isFinite(h) || h < 0) return null;
      return { type: 'resize', height: Math.min(limits.maxHeight, Math.ceil(h)) };
    }
    case 'service-call': {
      const { id, payload: p } = data;
      if (typeof id !== 'string' || !id || id.length > 64 || !isRecord(p)) return null;
      if (!isName(p.namespace) || !isName(p.procedure)) return null;
      if (!Array.isArray(p.args) || p.args.length > 1) return null;
      const arg = p.args[0] ?? {};
      if (!isRecord(arg)) return null;
      try {
        const encoded = JSON.stringify(arg);
        if (encoded.length > limits.messageChars) return null;
        return {
          type: 'call',
          id,
          namespace: p.namespace,
          operation: p.procedure,
          args: JSON.parse(encoded),
        };
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}

export function mountFrame(o: FrameOptions): Frame {
  const url = new URL(o.src, location.href);
  if (url.origin !== (o.origin ? origin(o.origin) : location.origin)) {
    throw new Error('This frame is not served from an allowed origin');
  }
  const limits = { ...DEFAULT_LIMITS, ...o.limits };
  if (o.maxHeight) limits.maxHeight = o.maxHeight;
  const allowed = new Set(namespaces(o.manifest.services));

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', SANDBOX);
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('allow', '');
  iframe.title = o.title ?? o.manifest.name;
  iframe.className = 'patchwork-frame';

  let phase: 'loading' | 'starting' | 'running' | 'gone' = 'loading';
  let inputs = o.inputs ?? {};
  let loads = 0;
  let pending = 0;
  let windowStart = 0;
  let seen = 0;
  let dropped = 0;
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const ready = new Promise<void>((a, b) => {
    resolve = a;
    reject = b;
  });
  ready.catch(() => {});

  const post = (m: unknown) => iframe.contentWindow?.postMessage(m, '*');
  const unmount = () => {
    if (phase === 'gone') return;
    phase = 'gone';
    clearTimeout(timer);
    removeEventListener('message', receive);
    iframe.remove();
    reject(new Error('The frame was closed'));
  };
  const stop = (reason: string) => {
    if (phase === 'gone') return;
    const running = phase === 'running';
    reject(new Error(reason));
    unmount();
    if (running) o.onStop?.(reason);
  };
  const timer = setTimeout(() => stop('The frame took too long to start'), limits.readyMs);

  async function answer(m: Extract<Message, { type: 'call' }>) {
    const reply = (payload: unknown) =>
      phase !== 'gone' && post({ type: 'service-result', id: m.id, payload });
    if (!o.call || !allowed.has(m.namespace))
      return reply({ error: `${m.namespace} is not allowed` });
    if (pending >= limits.pending) return reply({ error: 'Too many calls at once' });
    pending++;
    try {
      reply({ result: await o.call(m.namespace, m.operation, m.args) });
    } catch (e) {
      reply({ error: text(e instanceof Error ? e.message : String(e)) });
    } finally {
      pending--;
    }
  }

  function receive(e: MessageEvent) {
    if (phase === 'gone' || !iframe.contentWindow || e.source !== iframe.contentWindow) return;
    if (e.origin !== 'null') return;
    const now = Date.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      seen = 0;
    }
    if (++seen > limits.perSecond) {
      if (++dropped > limits.perSecond * 50) stop('The frame sent too many messages');
      return;
    }
    const m = parseMessage(e.data, limits);
    if (!m) return;
    switch (m.type) {
      case 'ready':
        if (phase !== 'loading') return stop('The frame tried to leave');
        phase = 'starting';
        return post({ type: 'widget-start', inputs });
      case 'mounted':
        if (phase !== 'starting') return;
        phase = 'running';
        clearTimeout(timer);
        return resolve();
      case 'error':
        return phase === 'running' ? o.onError?.(m.error) : stop(m.error);
      case 'resize':
        if (phase !== 'loading') o.onResize?.(m.height);
        return;
      case 'call':
        if (phase !== 'loading') void answer(m);
    }
  }

  iframe.addEventListener('load', () => {
    if (++loads > 1) stop('The frame tried to leave');
  });
  addEventListener('message', receive);
  iframe.src = url.href;
  o.target.appendChild(iframe);

  return {
    iframe,
    ready,
    update(next) {
      inputs = next;
      if (phase === 'starting' || phase === 'running') post({ type: 'widget-inputs', inputs });
    },
    reveal(id) {
      if (phase === 'running') post({ type: 'widget-reveal', id });
    },
    unmount,
  };
}

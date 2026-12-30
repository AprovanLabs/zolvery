// Server side: builds one self-contained, immutable frame document.
import { createHash } from 'node:crypto';
import { MAX_ERROR, type Manifest, NAME, namespaces, origin, SANDBOX } from './shared';

export { manifestFor } from './shared';
export type { Manifest };

export interface FrameDocumentOptions {
  /** A classic script that sets `window.__patchwork = { modules, createRoot }`. */
  runtime: string;
  /** The content as a CommonJS function body. */
  code: string;
  manifest: Manifest;
  /** Accepted for compatibility. Scripts are pinned by hash, so it is unused. */
  nonce?: string;
  css?: string;
  /** Inputs fixed in the document. They replace the host's first inputs. */
  inputs?: unknown;
  /** Modules the code may require. Defaults to every module in the runtime. */
  imports?: string[];
  /** The origin allowed to embed the frame. Defaults to the same origin. */
  ancestor?: string;
}

export interface FrameDocument {
  html: string;
  headers: Record<string, string>;
  /** Content hash of the document and its policy. */
  hash: string;
}

const sha = (text: string) => createHash('sha256').update(text).digest('base64');

function policy(hashes: string[]): string {
  return [
    "default-src 'none'",
    `script-src ${hashes.map((h) => `'sha256-${h}'`).join(' ')}`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data:',
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** The response policy for a document whose scripts have these base64 SHA-256 hashes. */
export function framePolicy(hashes: string[], ancestor?: string): string {
  if (!hashes.length || !hashes.every((h) => /^[A-Za-z0-9+/]{43}=$/.test(h)))
    throw new Error('Bad hash');
  return `sandbox ${SANDBOX}; ${policy(hashes)}; frame-ancestors ${ancestor ? origin(ancestor) : "'self'"}`;
}

const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

// HTML parsing rewrites these characters, which would break the hash.
function embeddable(js: string): string {
  const text = js.replace(/\r\n?/g, '\n').replace(/\0/g, '');
  if (/<\/script|<!--/i.test(text)) throw new Error('Script cannot be embedded in a frame');
  return text;
}

const BASE_CSS =
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:transparent}body{display:flow-root}button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer}';

// Runs first. Hardens a few gaps and sets up the call bridge.
const setup = (services: string[]) => `(() => {
'use strict';
const host = parent;
const send = (m) => host.postMessage(m, '*');
const text = (e) => String((e && e.message) || e).slice(0, ${MAX_ERROR});
for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport', 'Worker', 'SharedWorker']) {
  try { Object.defineProperty(window, k, { value: undefined }); } catch {}
}
const banned = 'iframe,frame,object,embed,portal,fencedframe,link,meta,base';
new MutationObserver((records) => {
  for (const r of records) for (const n of r.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches(banned)) n.remove();
    else for (const c of n.querySelectorAll(banned)) c.remove();
  }
}).observe(document.documentElement, { childList: true, subtree: true });
const block = (e) => {
  const a = e.composedPath().find((n) => n.matches && n.matches('a[href],area[href]'));
  if (a && !a.getAttribute('href').startsWith('#')) e.preventDefault();
};
addEventListener('click', block, true);
addEventListener('auxclick', block, true);
// Sandboxed frames never fire submit, so fire it here.
const submit = (form, by) => {
  if (form.noValidate || form.reportValidity()) form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: by || null }));
};
addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button,input');
  if (b && b.form && (b.type === 'submit' || b.type === 'image') && !e.defaultPrevented) { e.preventDefault(); submit(b.form, b); }
});
HTMLFormElement.prototype.requestSubmit = function (by) { submit(this, by); };

const waiting = new Map();
let seq = 0;
addEventListener('message', (e) => {
  const m = e.data;
  if (e.source !== host || !m || m.type !== 'service-result') return;
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  if (m.payload.error) w.no(new Error(m.payload.error)); else w.ok(m.payload.result);
});
const node = (namespace, path) => new Proxy(function () {}, {
  get: (_, k) => typeof k === 'symbol' || k === 'then' ? undefined : node(namespace, path ? path + '.' + k : k),
  apply: (_, __, args) => new Promise((ok, no) => {
    const id = String(++seq);
    waiting.set(id, { ok, no });
    setTimeout(() => { if (waiting.delete(id)) no(new Error('Call timed out')); }, 30000);
    send({ type: 'service-call', id, payload: { namespace, procedure: path, args } });
  }),
});
const tools = {};
for (const ns of ${json(services)}) tools[ns] = node(ns, '');
window.tools = tools;
addEventListener('error', (e) => send({ type: 'widget-log', uncaught: true, message: text(e.error || e.message) }));
addEventListener('unhandledrejection', (e) => send({ type: 'widget-log', uncaught: true, message: text(e.reason) }));
})();`;

const boot = (code: string, o: FrameDocumentOptions) => `(() => {
const host = parent;
const send = (m) => host.postMessage(m, '*');
const text = (e) => String((e && e.message) || e).slice(0, ${MAX_ERROR});
const rt = window.__patchwork;
const allowed = ${json(o.imports ?? null)};
const fixed = ${o.inputs === undefined ? 'null' : json(o.inputs)};
const factory = function (require, module, exports, React) {
${code.replace(/<(\/script|!--)/gi, '<\\$1')}
};
let started = false, push = null, current = null;
addEventListener('message', (e) => {
  const m = e.data;
  if (e.source !== host || !m) return;
  if (m.type === 'widget-inputs') { current = m.inputs || {}; if (push) push(current); return; }
  if (m.type !== 'widget-start' || started) return;
  started = true;
  current = fixed || m.inputs || {};
  const fail = (err) => send({ type: 'widget-error', error: text(err) });
  try {
    const require = (name) => {
      if (Object.prototype.hasOwnProperty.call(rt.modules, name) && (!allowed || allowed.includes(name))) return rt.modules[name];
      throw new Error('Cannot import ' + name);
    };
    const R = rt.modules.react;
    const mod = { exports: {} };
    factory(require, mod, mod.exports, R);
    const C = mod.exports && mod.exports.__esModule ? mod.exports.default : mod.exports;
    if (typeof C !== 'function' && !(C && C.$$typeof)) throw new Error('No default component');
    let mounted = false, broken = false;
    const report = (err) => { broken = true; fail(err); };
    const Live = () => {
      const [props, set] = R.useState(current);
      R.useLayoutEffect(() => { push = set; set(current); }, []);
      R.useEffect(() => {
        setTimeout(() => {
          if (mounted || broken) return;
          mounted = true;
          let last = -1;
          const size = () => {
            const height = Math.ceil(document.body.getBoundingClientRect().height);
            if (height !== last) { last = height; send({ type: 'widget-resize', height }); }
          };
          size();
          new ResizeObserver(size).observe(document.body);
          send({ type: 'widget-mounted' });
        }, 0);
      }, []);
      return R.createElement(C, props);
    };
    rt.createRoot(document.getElementById('root'), { onUncaughtError: report, onCaughtError: () => {} }).render(R.createElement(Live));
  } catch (err) { fail(err); }
});
send({ type: 'widget-ready' });
})();`;

export function frameDocument(o: FrameDocumentOptions): FrameDocument {
  const services = namespaces(o.manifest.services);
  for (const s of services) if (!NAME.test(s)) throw new Error(`Bad service name: ${s}`);
  const scripts = [setup(services), o.runtime, boot(o.code, o)].map(embeddable);
  const hashes = scripts.map(sha);
  const [first, runtime, last] = scripts.map((s) => `<script>${s}</script>`);
  const css = (o.css ?? '').replace(/<(\/style)/gi, '\\3c $1');
  const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy(hashes)}">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${BASE_CSS}\n${css}</style>
${first}
${runtime}
</head><body><div id="root"></div>
${last}
</body></html>`;
  const csp = framePolicy(hashes, o.ancestor);
  return {
    html,
    hash: createHash('sha256').update(csp).update('\0').update(html).digest('hex').slice(0, 32),
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': csp,
      'cache-control': 'public, max-age=31536000, immutable',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'x-dns-prefetch-control': 'off',
      'cross-origin-resource-policy': o.ancestor ? 'cross-origin' : 'same-origin',
      'permissions-policy':
        'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), payment=(), usb=(), display-capture=(), fullscreen=()',
    },
  };
}

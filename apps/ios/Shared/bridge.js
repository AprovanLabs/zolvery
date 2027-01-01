// Runs in the main frame of the iOS app's web view, before the site's own code.
// It watches the traffic the site already sends and tells the app where a table
// stands. Game state stays here. The site reads `window.__zolveryHost` too and,
// in a chat, opens turn-based invitations and leaves sending to the app.
(() => {
  const config = window.__zolveryHost;
  const handler = window.webkit?.messageHandlers?.zolvery;
  if (!config || !handler || window.top !== window || location.origin !== config.origin) return;

  const post = (type, body = {}) => {
    try {
      handler.postMessage(JSON.stringify({ v: 1, type, ...body }));
    } catch {}
  };

  const brief = (m) => {
    if (!m?.observation) return null;
    const o = m.observation;
    return {
      id: m.id,
      seq: o.seq,
      me: o.me ?? null,
      turn: o.turn ?? [],
      seats: (o.seats ?? []).map((s) => ({ name: s.name, bot: !!s.bot })),
      winners: o.result ? (o.result.winners ?? []) : null,
      botting: !!m.botting,
      coop: o.result?.coop ? (o.result.forfeit != null ? 'early' : o.result.coop) : null,
    };
  };

  const table = (t, action) => {
    if (!t || typeof t.id !== 'string' || !Array.isArray(t.players)) return;
    post('table', {
      action: action ?? null,
      table: {
        id: t.id,
        game: t.game,
        rev: t.rev,
        status: t.status,
        players: t.players.map((p) => ({ id: p.id, name: p.name, ready: !!p.ready })),
        match: brief(t.match),
        ahead: !!t.invitation?.open?.length,
      },
    });
  };

  // Where a table may be opened, by an account or by a guest.
  const opens = (path) => /^\/api\/tables(\/guest)?$/.test(path);

  const heard = (path, method, status, data) => {
    if (status >= 400) {
      if (method === 'GET' && /^\/api\/tables\/[^/]+$/.test(path))
        post('unavailable', { status, reason: String(data?.error ?? '') });
      return;
    }
    if (path === '/api/session' && data?.actor)
      return post('session', { id: data.actor.id ?? null, name: data.actor.name });
    if (path === '/api/auth/signout' || path === '/api/account/delete') return post('auth');
    if (method === 'POST' && opens(path)) {
      post('auth');
      return table(data, 'open');
    }
    const t = /^\/api\/tables\/[^/]+(?:\/([a-z]+))?$/.exec(path);
    if (t) {
      if (t[1] === 'guest') post('auth');
      if (t[1] === 'leave') return post('left');
      return table(data, method === 'POST' ? t[1] : null);
    }
    if (/^\/api\/matches\/[^/]+\/moves$/.test(path) && data?.ok) {
      const match = brief(data.match);
      if (match) post('moved', { match });
    }
  };

  const fetch = window.fetch.bind(window);
  // Tables opened inside a chat wait for days and always run on the server.
  const forChat = (input, init) => {
    if (!config.chat || typeof input !== 'string' || typeof init?.body !== 'string') return init;
    if (!opens(input)) return init;
    try {
      const o = JSON.parse(init.body);
      if (typeof o?.game !== 'string') return init;
      const body = JSON.stringify({ ...o, casual: true, direct: false, pace: 'unhurried' });
      return { ...init, body };
    } catch {
      return init;
    }
  };

  window.fetch = async (input, init) => {
    const res = await fetch(input, forChat(input, init));
    try {
      const url = new URL(typeof input === 'string' ? input : (input.url ?? input), location.href);
      const path = url.pathname;
      if (
        url.origin === location.origin &&
        /^\/api\/(tables|matches\/|session|auth\/|account\/delete)/.test(path)
      ) {
        const method = (init?.method ?? input.method ?? 'GET').toUpperCase();
        res
          .clone()
          .json()
          .catch(() => null)
          .then((data) => heard(path, method, res.status, data))
          .catch(() => {});
      }
    } catch {}
    return res;
  };

  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(address, protocols) {
      super(address, protocols);
      try {
        const url = new URL(address, location.href);
        if (url.host !== location.host || url.pathname !== '/api/live') return;
        this.addEventListener('message', (e) => {
          if (typeof e.data !== 'string' || e.data === 'pong') return;
          try {
            table(JSON.parse(e.data));
          } catch {}
        });
        this.addEventListener('close', (e) => {
          if (e.code === 4404 || e.code === 4410 || e.code === 4403)
            post('unavailable', { status: e.code - 4000, reason: '' });
        });
      } catch {}
    }
  };

  let route = '';
  const moved = () => {
    const now = location.pathname + location.search;
    if (now === route) return;
    route = now;
    post('route', { path: now });
  };
  for (const k of ['pushState', 'replaceState']) {
    const original = history[k].bind(history);
    history[k] = (...args) => {
      original(...args);
      moved();
    };
  }
  addEventListener('popstate', moved);
  moved();

  // Says once per page when a board can be played, to time how long opening takes.
  let ready = '';
  const look = () => {
    if (ready === location.pathname || !document.querySelector('.game-frame[data-ready]')) return;
    ready = location.pathname;
    post('ready', { path: ready });
  };
  // The app stays upright except on the page of a game that also plays sideways.
  let turns = false;
  const turn = () => {
    const now = !config.chat && !!document.querySelector('.play[data-turns]');
    if (now === turns) return;
    turns = now;
    post('orientation', { turns });
  };
  new MutationObserver(() => {
    look();
    turn();
  }).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-ready', 'data-turns'],
  });

  if (config.chat) {
    // The app has its own way back and its own button for sending.
    const style = document.createElement('style');
    style.textContent =
      '.topbar:has(a.back) { padding-left: 16px !important } .topbar a.back, .table-invite .share-field, .table-invite > .copy-field, :not(.play-result) > .play-status > button, .table-after > button { display: none !important }';
    const dress = () => document.head?.append(style);
    if (document.head) dress();
    else addEventListener('DOMContentLoaded', dress, { once: true });
    // The site's own share buttons hand the link to the conversation.
    const offer = (name, value) => {
      try {
        Object.defineProperty(navigator, name, { value, configurable: true });
      } catch {}
    };
    offer('share', async (data) => {
      if (data?.url) post('share', { url: String(data.url) });
    });
    offer('canShare', () => true);
  }
})();

import type { IncomingMessage, Server } from 'node:http';

/** Lets a test cut a server off, at once or from the first request that matches. */
export function outage(server: Server) {
  let up = true;
  let proxy = false;
  let when: ((req: IncomingMessage) => boolean) | undefined;
  const [handle] = server.listeners('request') as ((...a: any[]) => void)[];
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (when?.(req)) {
      up = false;
      when = undefined;
    }
    if (up) handle(req, res);
    else if (proxy) res.writeHead(503, { 'content-type': 'text/plain' }).end('no available server');
    else req.socket.destroy();
  });
  return {
    /** With `viaProxy`, a proxy answers 503 in the server's place. */
    reach(next: boolean, viaProxy = false) {
      up = next;
      proxy = viaProxy;
      if (!next) server.closeAllConnections();
    },
    cutAt(match: (req: IncomingMessage) => boolean, viaProxy = false) {
      when = match;
      proxy = viaProxy;
    },
  };
}

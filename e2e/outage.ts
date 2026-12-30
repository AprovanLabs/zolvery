import type { IncomingMessage, Server } from 'node:http';

/** Lets a test cut a server off, at once or from the first request that matches. */
export function outage(server: Server) {
  let up = true;
  let when: ((req: IncomingMessage) => boolean) | undefined;
  const [handle] = server.listeners('request') as ((...a: any[]) => void)[];
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (when?.(req)) {
      up = false;
      when = undefined;
    }
    if (up) handle(req, res);
    else req.socket.destroy();
  });
  return {
    reach(next: boolean) {
      up = next;
      if (!next) server.closeAllConnections();
    },
    cutAt(match: (req: IncomingMessage) => boolean) {
      when = match;
    },
  };
}

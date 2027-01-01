// A small WebSocket server (RFC 6455) for pushing updates to browsers.
// Clients may send only unfragmented text messages: short ones, unless the
// handler allows more.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_IN = 125;
/** A client this far behind is dropped, and catches up when it reconnects. */
const MAX_BUFFERED = 1024 * 1024;
const BEAT_MS = 25_000;

export interface LiveSocket {
  send(text: string): void;
  close(code?: number): void;
}

export interface SocketEvents {
  /** Lets clients send more. Without it they send a few messages of at most 125 bytes. */
  room?: { bytes: number; messages: number };
  /** Events of one socket are handled one at a time, in order. */
  message?(text: string): void | Promise<void>;
  closed?(): void | Promise<void>;
}

function frame(op: number, data: Buffer): Buffer {
  const n = data.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 0x80 | op;
  if (n < 126) head[1] = n;
  else if (n < 65536) {
    head[1] = 126;
    head.writeUInt16BE(n, 2);
  } else {
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, data]);
}

// Upgraded sockets may stay half open, so give the peer a moment and then drop it.
const linger = (socket: Duplex) => void setTimeout(() => socket.destroy(), 2000).unref();

/** Completes a WebSocket handshake. Returns null and drops the socket when it is malformed. */
export function acceptSocket(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  on: SocketEvents = {},
): LiveSocket | null {
  const key = req.headers['sec-websocket-key'];
  if (
    req.method !== 'GET' ||
    req.headers.upgrade?.toLowerCase() !== 'websocket' ||
    req.headers['sec-websocket-version'] !== '13' ||
    typeof key !== 'string' ||
    Buffer.from(key, 'base64').length !== 16
  ) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    linger(socket);
    return null;
  }
  const accept = createHash('sha1')
    .update(key + GUID)
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );

  let open = true;
  let heard = true;
  let pending: Buffer = Buffer.alloc(0);
  const most = on.room?.messages ?? 20;
  const longest = Math.min(on.room?.bytes ?? MAX_IN, 65535);
  let budget = most;
  let events: Promise<void> | null = null;
  let queued = 0;
  const emit = (fn: () => void | Promise<void>) => {
    const failed = (e: unknown) => {
      console.error(e);
      close(1011);
    };
    const settle = (p: Promise<void>) => {
      const mine: Promise<void> = p.catch(failed).then(() => {
        if (events === mine) events = null;
      });
      events = mine;
    };
    if (events) {
      if (++queued > most) return close(1008);
      settle(
        events.then(() => {
          queued--;
          return fn();
        }),
      );
      return;
    }
    try {
      const out = fn();
      if (out instanceof Promise) settle(out);
    } catch (e) {
      failed(e);
    }
  };

  const write = (op: number, data: Buffer) => {
    if (!open) return;
    if (socket.writableLength > MAX_BUFFERED) return void socket.destroy();
    socket.write(frame(op, data));
  };
  const close = (code = 1000) => {
    if (!open) return;
    const body = Buffer.alloc(2);
    body.writeUInt16BE(code);
    write(8, body);
    open = false;
    socket.end();
    linger(socket);
  };
  const beat = setInterval(() => {
    if (!heard) return void socket.destroy();
    heard = false;
    budget = most;
    write(9, Buffer.alloc(0));
  }, BEAT_MS).unref();

  const read = (chunk: Buffer) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (open && pending.length >= 2) {
      const op = pending[0] & 0x0f;
      let n = pending[1] & 0x7f;
      let at = 2;
      // Final, masked, and short. Only text may be longer, and only where allowed.
      if ((pending[0] & 0xf0) !== 0x80 || !(pending[1] & 0x80)) return close(1002);
      if (n === 126 && op === 1 && longest > MAX_IN) {
        if (pending.length < 4) return;
        n = pending.readUInt16BE(2);
        at = 4;
        if (n > longest) return close(1009);
      } else if (n > MAX_IN) return close(1009);
      if (pending.length < at + 4 + n) return;
      const mask = pending.subarray(at, at + 4);
      const data = Buffer.from(pending.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      pending = pending.subarray(at + 4 + n);
      heard = true;
      if (--budget < 0) return close(1008);
      if (op === 1) emit(() => on.message?.(data.toString()));
      else if (op === 8) close();
      else if (op === 9) write(10, data);
      else if (op !== 10) close(1003);
    }
  };

  socket.on('data', read);
  socket.on('end', () => socket.destroy());
  socket.on('close', () => {
    open = false;
    clearInterval(beat);
    queued = 0;
    emit(() => on.closed?.());
  });
  if (head.length) queueMicrotask(() => read(head));

  return { send: (text) => write(1, Buffer.from(text)), close };
}

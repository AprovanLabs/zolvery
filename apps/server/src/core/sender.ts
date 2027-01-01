// Sends files from disk through a fixed set of buffers, so that memory stays
// bounded however many files go out and however large they are.
import { open } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { BUDGET } from './config';
import { slots } from './limit';

/** What sending needs of an open file. */
export interface OpenFile {
  read(
    buffer: Buffer,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ bytesRead: number }>;
  close(): Promise<void>;
}

type Limits = Pick<typeof BUDGET.fileSend, 'chunkBytes' | 'buffers' | 'waiting'>;

const gone = (res: ServerResponse) => res.destroyed || res.closed;

/**
 * Resolves true once the socket has taken every byte of `chunk`, and false when
 * the response ended first. Until then, and perhaps after false, the socket may
 * still read from `chunk`.
 */
function written(res: ServerResponse, chunk: Buffer): Promise<boolean> {
  return new Promise((done) => {
    const finish = (ok: boolean) => {
      res.off('close', closed);
      done(ok);
    };
    const closed = () => finish(false);
    res.once('close', closed);
    try {
      res.write(chunk, (e) => finish(!e));
    } catch {
      finish(false);
    }
  });
}

/**
 * Makes a function that sends `size` bytes of a file and ends the response.
 * Any failure drops the response. A response holds one buffer at a time, and
 * only until that piece is written, so responses beyond `buffers` take turns.
 */
export function fileSender(
  { chunkBytes, buffers, waiting }: Limits = BUDGET.fileSend,
  openFile: (path: string) => Promise<OpenFile> = (path) => open(path),
) {
  // Buffers nothing else can read or write. `slot` keeps their number within `buffers`.
  const free: Buffer[] = [];
  const slot = slots(buffers, waiting, () => new Error('Too many files are being sent'));

  return async (res: ServerResponse, path: string, size: number): Promise<void> => {
    if (gone(res)) return;
    let file: OpenFile | undefined;
    try {
      file = await openFile(path);
      const from = file;
      let at = 0;
      while (at < size) {
        if (gone(res)) return;
        const sent = await slot(async () => {
          if (gone(res)) return false;
          const buffer = free.pop() ?? Buffer.alloc(chunkBytes);
          let reusable = true;
          try {
            const want = Math.min(chunkBytes, size - at);
            const { bytesRead } = await from.read(buffer, 0, want, at);
            // The length was promised in the headers, so a shorter file can't be sent.
            if (!(bytesRead > 0 && bytesRead <= want)) throw new Error('The file ended early');
            if (gone(res)) return false;
            // A piece the socket may still hold is never handed to another response.
            reusable = false;
            reusable = await written(res, buffer.subarray(0, bytesRead));
            at += bytesRead;
            return reusable;
          } finally {
            if (reusable) free.push(buffer);
          }
        });
        if (!sent) return void res.destroy();
      }
      res.end();
    } catch {
      res.destroy();
    } finally {
      await file?.close().catch(() => {});
    }
  };
}

// A queue of edits shown at once and sent to the host in batches.
import type { Outcome } from '../api';

type Send<E> = (edits: E[]) => Promise<Outcome>;
type Run = () => Promise<Outcome>;

interface Item<E> {
  edits: E[];
  run?: Run;
  settle?: (out: Outcome) => void;
  /** The `seq` at which the host's state includes this item, once accepted. */
  lands?: number;
  sent?: boolean;
}

const MOST = 500;
const DROPPED: Outcome = { ok: false, reason: 'An earlier move did not go through' };

export class EditQueue<E> {
  private items: Item<E>[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = -Infinity;
  private seq: number;
  send: Send<E>;

  constructor(
    send: Send<E>,
    seq: number,
    private changed: () => void,
    private max = 50,
    private gap = 0,
  ) {
    this.send = send;
    this.seq = seq;
  }

  /** Edits the state at `seq` doesn't include yet. */
  pending(seq: number): E[] {
    const out: E[] = [];
    for (const it of this.items) {
      if (it.lands === undefined || it.lands > seq) out.push(...it.edits);
    }
    return out;
  }

  /** Notes the seq now on screen. */
  seen(seq: number) {
    this.seq = seq;
    this.items = this.items.filter((it) => it.lands === undefined || it.lands > seq);
  }

  add(edits: E[]) {
    let held = 0;
    for (const it of this.items) held += it.edits.length;
    for (const e of edits) {
      if (held++ >= MOST) break;
      const tail = this.items[this.items.length - 1];
      if (tail && !tail.run && !tail.sent && tail.edits.length < this.max) tail.edits.push(e);
      else this.items.push({ edits: [e] });
    }
    this.changed();
    this.pump();
  }

  after(run: Run): Promise<Outcome> {
    return new Promise((settle) => {
      this.items.push({ edits: [], run, settle });
      this.pump();
    });
  }

  private pump() {
    if (this.busy) return;
    const it = this.items.find((x) => !x.sent);
    if (!it) return;
    clearTimeout(this.timer);
    const urgent = this.items.some((x) => x.run && !x.sent);
    const wait = urgent ? 0 : this.last + this.gap - Date.now();
    if (wait > 0) {
      this.timer = setTimeout(() => this.pump(), wait);
      return;
    }
    this.busy = true;
    it.sent = true;
    this.last = Date.now();
    const before = Math.max(this.seq, ...this.items.map((x) => x.lands ?? 0));
    const done = (out: Outcome) => {
      this.busy = false;
      if (out.ok) {
        it.lands = before + 1;
      } else {
        const rest = this.items.filter((x) => !x.sent);
        this.items = this.items.filter((x) => x.lands !== undefined);
        for (const x of rest) x.settle?.(DROPPED);
      }
      it.settle?.(out);
      this.changed();
      this.pump();
    };
    (it.run ? it.run() : this.send(it.edits)).then(done, () =>
      done({ ok: false, reason: 'That move did not go through' }),
    );
  }
}

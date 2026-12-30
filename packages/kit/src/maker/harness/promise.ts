// A stand-in for Promise inside the sandbox, which has none. Callbacks run in
// order from a flat queue, so long chains of awaits don't grow the stack.

type Fn = (v: any) => any;
const queue: (() => void)[] = [];
let head = 0;

/** Runs queued callbacks until none are left. */
export function drain() {
  while (head < queue.length) queue[head++]();
  queue.length = 0;
  head = 0;
}

export class SyncPromise {
  state = 0;
  value: any;
  private waiting: (() => void)[] = [];

  constructor(run: (ok: Fn, no: Fn) => void) {
    let done = false;
    const ok = (v: any) => {
      if (done) return;
      done = true;
      this.adopt(v);
    };
    const no = (e: any) => {
      if (done) return;
      done = true;
      this.settle(2, e);
    };
    try {
      run(ok, no);
    } catch (e) {
      no(e);
    }
  }

  private adopt(v: any) {
    if (v === this) return this.settle(2, new TypeError('A promise resolved to itself'));
    if (v instanceof SyncPromise) {
      v.on(() => this.settle(v.state, v.value));
      return;
    }
    if (v && (typeof v === 'object' || typeof v === 'function')) {
      try {
        const then = v.then;
        if (typeof then === 'function') {
          let done = false;
          then.call(
            v,
            (x: any) => {
              if (!done) {
                done = true;
                this.adopt(x);
              }
            },
            (e: any) => {
              if (!done) {
                done = true;
                this.settle(2, e);
              }
            },
          );
          return;
        }
      } catch (e) {
        return this.settle(2, e);
      }
    }
    this.settle(1, v);
  }

  private settle(state: number, value: any) {
    this.state = state;
    this.value = value;
    for (const w of this.waiting) queue.push(w);
    this.waiting = [];
  }

  private on(fn: () => void) {
    if (this.state) queue.push(fn);
    else this.waiting.push(fn);
  }

  // biome-ignore lint/suspicious/noThenProperty: this stands in for Promise
  then(ok?: Fn | null, no?: Fn | null): SyncPromise {
    return new SyncPromise((resolve, reject) =>
      this.on(() => {
        const f = this.state === 1 ? ok : no;
        if (typeof f !== 'function') return (this.state === 1 ? resolve : reject)(this.value);
        try {
          resolve(f(this.value));
        } catch (e) {
          reject(e);
        }
      }),
    );
  }

  catch(no?: Fn) {
    return this.then(null, no);
  }

  finally(f: () => any) {
    const run = (again: Fn) => (v: any) => SyncPromise.resolve(f()).then(() => again(v));
    return this.then(
      run((v) => v),
      run((e) => {
        throw e;
      }),
    );
  }

  static resolve(v?: any): SyncPromise {
    return v instanceof SyncPromise ? v : new SyncPromise((ok) => ok(v));
  }

  static reject(e?: any): SyncPromise {
    return new SyncPromise((_, no) => no(e));
  }

  static all(list: Iterable<any>): SyncPromise {
    return new SyncPromise((ok, no) => {
      const items = Array.from(list);
      const out: any[] = new Array(items.length);
      let left = items.length;
      if (!left) return ok(out);
      items.forEach((item, i) => {
        SyncPromise.resolve(item).then((v) => {
          out[i] = v;
          if (--left === 0) ok(out);
        }, no);
      });
    });
  }

  static allSettled(list: Iterable<any>): SyncPromise {
    return SyncPromise.all(
      Array.from(list, (p) =>
        SyncPromise.resolve(p).then(
          (value) => ({ status: 'fulfilled', value }),
          (reason) => ({ status: 'rejected', reason }),
        ),
      ),
    );
  }

  static race(list: Iterable<any>): SyncPromise {
    return new SyncPromise((ok, no) => {
      for (const p of list) SyncPromise.resolve(p).then(ok, no);
    });
  }
}

/** Settles a value now and returns it or throws. */
export function settleNow(v: any): any {
  const p = SyncPromise.resolve(v);
  drain();
  if (p.state === 0) throw new Error('A promise never settled. Timers are not available here.');
  if (p.state === 2) throw p.value;
  return p.value;
}

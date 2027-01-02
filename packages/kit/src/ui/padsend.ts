// Paces the controls a view sends to a real-time game.

/** What `padSender` gives. */
export interface PadSender {
  /**
   * Sends the latest controls. Calls close together wait and go as one.
   * `now` sends at once, as for a press or a release.
   */
  send(now?: boolean): void;
  /** Forgets what was sent, so the next call sends even the same controls. */
  reset(): void;
  /** Drops a call that waits. */
  stop(): void;
}

/**
 * Paces controls sent by hand to `run.input`, as `Playfield` does for its
 * own. `make` gives the controls as they stand, or null to send nothing.
 * The same controls twice go once. `every` is the least milliseconds between sends.
 */
export function padSender<I extends readonly unknown[]>(
  make: () => I | null,
  to: (input: I) => unknown,
  every = 40,
): PadSender {
  let sent = '';
  let at = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(timer);
  const send = (now = false) => {
    stop();
    const input = make();
    if (!input) return;
    const wait = at + every - performance.now();
    if (!now && wait > 0) {
      timer = setTimeout(() => send(true), wait);
      return;
    }
    const key = input.join();
    if (key === sent) return;
    sent = key;
    at = performance.now();
    to(input);
  };
  return {
    send,
    reset: () => {
      sent = '';
    },
    stop,
  };
}

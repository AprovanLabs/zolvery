// Carries a real-time match between this device's view and the other devices.
import type {
  DeviceSetup,
  Json,
  RunDown,
  RunHost,
  RunLink,
  RunPoint,
  RunRole,
  Saved,
  Seat,
} from 'zolvery/runtime';

export const LIVE = {
  /** Messages a second one device sends over a direct connection. */
  direct: 20,
  /** Messages a second all devices of one match send through the server. */
  relayed: 28,
  /** Least time between two copies kept on this device, and two told to the server. */
  keepMs: 1000,
  tellMs: 10_000,
  /** Messages a device accepts in ten seconds. */
  flood: 800,
} as const;

/** Messages a second each end of a relayed link may send. */
export const relayPace = (links: number) =>
  Math.max(3, Math.min(15, Math.floor(LIVE.relayed / (2 * Math.max(1, links)))));

/** Numbers a kept copy so that the furthest one wins. */
export const liveSeq = (step: number) => Math.min(4998, Math.floor(step / 4));

/** A copy of a real-time match as a following device keeps it. */
export const liveCopy = (setup: DeviceSetup, seed: string, at: RunPoint): Saved => ({
  match: {
    ...setup,
    ...at,
    seed,
    daily: false,
    content: null,
    turn: [],
    seq: liveSeq(at.step),
  },
  log: [],
});

const IDLE: RunRole = { term: 0, role: 'none', seed: '', bots: [], pace: 0 };

/** The view's end of the connection to other devices. */
export function liveLink(o: {
  send(term: number, m: Record<string, Json>): void;
  end: NonNullable<RunHost['end']>;
}) {
  let role = IDLE;
  const ears = new Set<(d: RunDown) => void>();
  const tell = (d: RunDown) => {
    for (const e of ears) e(d);
  };
  const link: RunLink = {
    send(term, m) {
      if (role.role !== 'none' && term === role.term) o.send(term, m);
    },
    listen(fn) {
      ears.add(fn);
      fn({ role });
      return () => void ears.delete(fn);
    },
  };
  const run: RunHost = {
    begin: async () => {},
    finish: async () => ({ ok: false, reason: 'This game is played another way' }),
    end: o.end,
    link,
  };
  return {
    run,
    get role() {
      return role;
    },
    set(next: RunRole | null) {
      const r = next ?? IDLE;
      if (r === role) return;
      role = r;
      tell({ role });
    },
    pace(pace: number) {
      if (role.role === 'none' || role.pace === pace) return;
      role = { ...role, pace };
      tell({ role });
    },
    hear(from: Seat, term: number, m: Record<string, Json>) {
      if (role.role !== 'none' && term === role.term) tell({ from, term, m });
    },
  };
}

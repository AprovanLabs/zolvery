import type { Recorded } from '../realtime/trace';

/**
 * `POST /api/replay/traces` hands in a sample run recorded on the maker's
 * device before checking or publishing. `rules` is the `fingerprint` of the
 * compiled rules it was recorded with.
 *
 * Players use `POST /api/matches/:id/begin` to mark a real-time run as
 * started, and `POST /api/matches/:id/replay` to hand in its `Tape`, which
 * answers with the finished `LiveMatch`.
 */
export interface TraceUpload {
  rules: string;
  recorded: Recorded;
}

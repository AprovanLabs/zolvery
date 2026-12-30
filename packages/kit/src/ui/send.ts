import type { Outcome } from '../api';

/** Lets one move through at a time. */
export class SendGate {
  private flight: { seq: number | null } | null = null;

  /**
   * `seq` is the position the move was made from when only one seat could
   * act there. Any later position then means the move arrived, even if the
   * host hasn't answered yet.
   */
  send(go: () => Promise<Outcome>, seq: number, alone: boolean, then?: (o: Outcome) => void) {
    if (this.flight && (this.flight.seq === null || this.flight.seq === seq)) return;
    const flight = { seq: alone ? seq : null };
    this.flight = flight;
    const land = (o: Outcome) => {
      if (this.flight !== flight) return;
      this.flight = null;
      then?.(o);
    };
    let sent: Promise<Outcome>;
    try {
      sent = go();
    } catch (e) {
      this.flight = null;
      throw e;
    }
    sent.then(land, () => land({ ok: false, reason: 'That move did not go through' }));
  }
}

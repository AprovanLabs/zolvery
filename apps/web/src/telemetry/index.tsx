// What the privacy page says about telemetry. See apps/server/src/telemetry/README.md.
import { defineFeature, type Slots } from '../app/features';

const Privacy = ({ telemetry }: Slots['privacy.section']) =>
  telemetry ? (
    <>
      <h3 id="telemetry">Keeping Zolvery running well</h3>
      <p>
        To find slow spots and problems and to see which parts of Zolvery get used, our server sends
        PostHog totals of its own work about once a minute. They cover everyone together, on the
        website and in the app. The totals say how many requests each part of Zolvery handled, such
        as matches or tables, how long they took, and how many failed. They also count actions such
        as opening a table or changing a favorite, finished matches by kind, such as daily or
        casual, and how busy the server is. While a new feature is on for only some players, the
        totals compare requests from players who have it with requests from those who don't.
      </p>
      <p>
        For a small share of requests from the website and some of its failed ones, our server also
        sends a record of that one request: when it happened, its kind, such as making a move, how
        long it took, and whether it worked. Requests from the Zolvery app only add to the totals.
      </p>
      <p>
        None of this includes your name, email, account or guest identifier, IP address, device,
        which game it was, what you typed or searched for, or the text of an error. Games against
        the computer in widgets and the counts your browser sends for maker statistics are left out.
        PostHog keeps these records for up to 30 days.
      </p>
    </>
  ) : null;

export default defineFeature({
  slots: { 'privacy.section': [{ order: 9, component: Privacy }] },
});

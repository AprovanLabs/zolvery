// Other ways of playing a match, such as by voice, at casual tables.
import type { Table } from 'zolvery/platform';
import type { GameSlot, MatchSlot } from '../app/features';
import { host } from '../app/host';
import { Slot } from '../app/registry';
import { Section } from '../app/ui';
import { SETUP } from '../play/model';
import { playsBeside } from './seating';

/** The match on screen for those ways of playing, or null. Chats offer none. */
export function matchBeside(
  t: Table,
  me: string | null,
  slot: GameSlot,
  ready: boolean,
): MatchSlot | null {
  if (host.chat || !t.match || t.match.observation.me === null || !playsBeside(t, me)) return null;
  return { ...slot, host: ready ? slot.host : null, version: t.match.version };
}

/** Choices for every game in a table's lobby. */
export function LobbyPreferences({
  table,
  me,
  slot,
}: {
  table: Table;
  me: string | null;
  slot: GameSlot;
}) {
  if (host.chat || !playsBeside(table, me)) return null;
  return (
    <section className="table-part table-options">
      <h3 className="section-title">Preferences</h3>
      <div>
        <div className="table-settings options">
          <Slot name="game.preferences" props={{ ...slot, mode: SETUP }} />
        </div>
      </div>
    </section>
  );
}

/** The same choices in a table's details. Choices about looks need no `match`. */
export const MatchPreferences = ({ match }: { match: MatchSlot | null }) => (
  <Section title="Preferences" aside="For every game" optional>
    <div className="options">
      {match && <Slot name="game.preferences" props={match} />}
      <Slot name="game.display" props={{}} />
    </div>
  </Section>
);

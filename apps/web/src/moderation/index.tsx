import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { can, type Person, REPORT_ACTION, type Target } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { Link, usePath } from '../app/router';
import { BarButton, Button, Icon, later, Strip } from '../app/ui';
import { useBlocks } from './blocks';
import './moderation.css';

/** What a safety dialog is about. */
export interface About {
  target: Target;
  /** Names the target in the dialog. */
  title: string;
  /** The player behind it, when the viewer may know. */
  person: Person | null;
  /** True when the target is anonymous, as on a ballot. */
  anonymous?: boolean;
  /** True for an example entry that came from the game. */
  example?: boolean;
  hidden?: boolean;
  /** Moderators already have a hide control beside this one. */
  hideElsewhere?: boolean;
  /** What else blocking does here, said before confirming. */
  consequence?: string;
  /** Called after blocking changed what the page should show. */
  changed?: () => void;
  /** Called after a moderator hid or restored it. Defaults to `changed`. */
  moderated?: () => void;
}

const Safety = later(() => import('./Safety').then((m) => m.Safety), null);
const BlockedList = later(() => import('./Blocked').then((m) => m.BlockedList), null);

function useOffer(about: About) {
  const { actor } = useSession();
  const r = { ownerId: about.person?.id ?? null };
  return (
    can(actor, REPORT_ACTION[about.target.kind], r) ||
    (!!about.person && can(actor, 'player.block', r)) ||
    (can(actor, 'moderate') && !about.hideElsewhere && about.person?.id !== actor.id)
  );
}

// The one open dialog lives above the page, so it outlasts a row that blocking removes.
let shown: About | null = null;
const listeners = new Set<() => void>();
const show = (about: About | null) => {
  shown = about;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function Overlay() {
  const about = useSyncExternalStore(subscribe, () => shown);
  const path = usePath();
  useEffect(() => () => show(null), [path]);
  return about && <Safety about={about} onClose={() => show(null)} />;
}

function Opener({ about, children }: { about: About; children: (open: () => void) => ReactNode }) {
  return useOffer(about) ? children(() => show(about)) : null;
}

function More({ about }: { about: About }) {
  return (
    <Opener about={about}>
      {(open) => (
        <button
          type="button"
          className="mod-more"
          aria-label={`Options for ${about.title}`}
          title="Options"
          onClick={open}
        >
          <Icon name="more" />
        </button>
      )}
    </Opener>
  );
}

function GameActions({ game }: GameSlot) {
  const { actor } = useSession();
  const blocks = useBlocks();
  const person = game.ownerId ? { id: game.ownerId, name: game.author } : null;
  const mod = can(actor, 'moderate');
  // First-party games are the platform's own.
  if (!person) return null;
  return (
    <Opener
      about={{
        target: { kind: 'game', game: game.slug },
        title: game.manifest.name,
        person,
        hidden: game.hidden,
        moderated: () => location.reload(),
      }}
    >
      {(open) => (
        <div className="mod-about">
          {blocks.has(person.id) && <p>You blocked {person.name}.</p>}
          <Button kind="quiet" onClick={open}>
            <Icon name={mod ? 'shield' : 'flag'} size={14} />
            {mod ? 'Moderate game' : 'Report or block'}
          </Button>
        </div>
      )}
    </Opener>
  );
}

function EntryAction({ game, board, day, entry, label, changed }: Slots['board.entry']) {
  const at = { kind: 'entry' as const, game: game.slug, board: board.id, day };
  // Moderators hide from the control beside this one.
  const shared = { title: label, hideElsewhere: true, changed };
  const about: About =
    'player' in entry
      ? {
          ...shared,
          target: { ...at, player: entry.player },
          person: entry.example ? null : { id: entry.player, name: entry.name },
          example: entry.example,
        }
      : {
          ...shared,
          target: { ...at, entry: entry.id },
          person: null,
          anonymous: !entry.example,
          example: entry.example,
        };
  return <More about={about} />;
}

function SeatAction({ player, together, playing, changed }: Slots['table.player']) {
  return (
    <More
      about={{
        target: { kind: 'player', player: player.id },
        title: player.name,
        person: player,
        consequence: !together
          ? undefined
          : playing
            ? 'You leave this table, and the game ends for everyone without a result.'
            : 'You leave this table.',
        changed,
      }}
    />
  );
}

function ProfileActions({ profile }: Slots['profile.actions']) {
  return (
    <Opener
      about={{
        target: { kind: 'player', player: profile.id },
        title: profile.name,
        person: profile,
        hidden: profile.hidden,
        moderated: () => location.reload(),
      }}
    >
      {(open) => (
        <BarButton icon="more" label={`Options for ${profile.name}`} compact onClick={open} />
      )}
    </Opener>
  );
}

function BlockedCover({ profile, reload }: Slots['profile.section']) {
  const blocks = useBlocks();
  const [error, setError] = useState<string | null>(null);
  if (!blocks.has(profile.id)) return null;
  return (
    <div data-cover>
      <Strip
        end={
          <button
            type="button"
            onClick={() =>
              blocks.set(profile.id, false).then(reload, (e: Error) => setError(e.message))
            }
          >
            Unblock
          </button>
        }
      >
        {error ?? `You blocked ${profile.name}.`}
      </Strip>
    </div>
  );
}

function QueueLink() {
  const { actor } = useSession();
  return (
    can(actor, 'moderate') && (
      <Link to="/moderation" className="acct-link">
        Moderation <span aria-hidden="true">›</span>
      </Link>
    )
  );
}

export default defineFeature({
  routes: [
    {
      path: '/moderation',
      component: later(() => import('./Queue').then((m) => m.QueuePage)),
    },
  ],
  nav: [
    {
      to: '/moderation',
      label: 'Moderation',
      icon: 'shield',
      order: 90,
      show: (actor) => can(actor, 'moderate'),
    },
  ],
  slots: {
    'app.overlay': [{ component: Overlay }],
    'table.player': [{ component: SeatAction }],
    'game.about': [{ component: GameActions }],
    'board.entry': [{ component: EntryAction }],
    'profile.actions': [{ component: ProfileActions }],
    'profile.section': [{ order: -10, component: BlockedCover }],
    'account.links': [{ component: QueueLink }],
    'account.section': [{ component: BlockedList }],
  },
});

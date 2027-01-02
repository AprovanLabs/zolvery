import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import {
  can,
  isJudged,
  type ModerationQueue,
  type Person,
  REPORT_ACTION,
  type Target,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { moderationPath } from '../app/moderation';
import { usePath } from '../app/router';
import { BarButton, Detail, Icon, later, Strip, TextButton } from '../app/ui';
import { resourceOf, useBlocks } from './blocks';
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
  /** True for an entry of a judged board, which reporting hides from the reporter. */
  judged?: boolean;
  /** The link to the viewer's own entry, which they may withdraw. */
  own?: string;
  /** True for an example entry that came from the game. */
  example?: boolean;
  hidden?: boolean;
  /** True for a private game shared with the viewer. */
  shared?: boolean;
  /** Hides it at once, where the page offers to undo that. */
  hide?: () => void;
  /** What else blocking does here, said before confirming. */
  consequence?: string;
  /** Takes a guest off the viewer's table. */
  remove?: () => Promise<unknown>;
  /** Called after blocking changed what the page should show. */
  changed?: () => void;
  /** Called after a moderator hid or restored it. Defaults to `changed`. */
  moderated?: () => void;
  /** Set when reporting is the only choice. Opens the form and runs once a report is sent. */
  reported?: () => void;
}

const Safety = later(() => import('./Safety').then((m) => m.Safety), null);
const BlockedList = later(() => import('./Blocked').then((m) => m.BlockedList), null);

function useOffer(about: About) {
  const { actor } = useSession();
  const r = resourceOf(about, actor.id);
  if (about.own) return can(actor, 'entry.withdraw', r);
  return (
    can(actor, REPORT_ACTION[about.target.kind], r) ||
    (!!about.person && can(actor, 'player.block', r)) ||
    (can(actor, 'moderate') && about.person?.id !== actor.id)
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

function BlockedAuthor({ game }: GameSlot) {
  const blocks = useBlocks();
  return game.ownerId && blocks.has(game.ownerId) ? (
    <Detail label="Blocked">You blocked {game.author}.</Detail>
  ) : null;
}

function GameActions({ game }: GameSlot) {
  const { actor } = useSession();
  const person = game.ownerId ? { id: game.ownerId, name: game.author } : null;
  const mod = can(actor, 'moderate');
  // First-party games are the platform's own.
  if (!person) return null;
  return (
    <Opener
      about={{
        target: { kind: 'game', game: game.slug },
        title: 'this game',
        person,
        hidden: game.hidden,
        ...(game.private
          ? {
              shared: true,
              consequence: `You'll lose access to ${game.manifest.name}.`,
              changed: () => location.assign('/'),
            }
          : {}),
        moderated: () => location.reload(),
      }}
    >
      {(open) => (
        <BarButton
          icon={mod ? 'shield' : 'flag'}
          label={mod ? 'Moderate game' : 'Report or block'}
          onClick={open}
        />
      )}
    </Opener>
  );
}

function EntryAction({ game, board, day, entry, own, label, changed, hide }: Slots['board.entry']) {
  const at = { kind: 'entry' as const, game: game.slug, board: board.id, day };
  const shared = { title: label, hide, changed, judged: isJudged(board), own };
  const about: About =
    'player' in entry
      ? {
          ...shared,
          // Judged results list unranked entries too, which only their id reaches.
          target: { ...at, player: entry.player, ...(entry.id ? { entry: entry.id } : {}) },
          person: entry.example ? null : { id: entry.player, name: entry.name },
          example: entry.example,
        }
      : {
          ...shared,
          target: { ...at, entry: entry.id },
          person: null,
          anonymous: true,
        };
  return <More about={about} />;
}

function SeatAction({ player, together, playing, changed, remove }: Slots['table.player']) {
  return (
    <More
      about={{
        target: { kind: 'player', player: player.id },
        title: player.name,
        person: player,
        consequence: !together
          ? undefined
          : playing
            ? 'You forfeit this game and leave this table.'
            : 'You leave this table.',
        changed,
        remove,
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
  const { error, run } = useAction();
  if (!blocks.has(profile.id)) return null;
  return (
    <div data-cover>
      <Strip
        end={
          <TextButton
            onClick={() =>
              run(async () => {
                await blocks.set(profile.id, false);
                reload();
              })
            }
          >
            Unblock
          </TextButton>
        }
      >
        {error ?? `You blocked ${profile.name}.`}
      </Strip>
    </div>
  );
}

function SuggestionAction({ job, reported }: Slots['assist.suggestion']) {
  return (
    <Opener
      about={{ target: { kind: 'ai', job }, title: 'this suggestion', person: null, reported }}
    >
      {(open) => <BarButton icon="flag" label="Report suggestion" compact onClick={open} />}
    </Opener>
  );
}

const DeskPage = later(() => import('./Desk').then((m) => m.DeskPage));

export default defineFeature({
  routes: [
    { path: '/moderation', component: DeskPage, keep: 'moderation', webOnly: 'staff' },
    { path: '/moderation/:area', component: DeskPage, keep: 'moderation', webOnly: 'staff' },
  ],
  moderation: [
    {
      area: 'reports',
      component: later(() => import('./Queue').then((m) => m.Reports)),
      waiting: async () => (await api<ModerationQueue>('/moderation')).cases.length,
    },
    {
      area: 'settings',
      order: -10,
      component: later(() => import('./Queue').then((m) => m.Makers), null),
    },
  ],
  nav: [
    {
      to: moderationPath(),
      label: 'Moderation',
      icon: 'shield',
      order: 90,
      webOnly: 'staff',
      show: (actor) => can(actor, 'moderate'),
    },
  ],
  slots: {
    'app.overlay': [{ component: Overlay }],
    'table.player': [{ component: SeatAction }],
    'game.about': [{ order: 100, component: BlockedAuthor }],
    'game.actions': [{ order: 200, component: GameActions }],
    'board.entry': [{ component: EntryAction }],
    'assist.suggestion': [{ component: SuggestionAction }],
    'profile.actions': [{ component: ProfileActions }],
    'profile.section': [{ order: -10, component: BlockedCover }],
    'account.section': [{ component: BlockedList }],
  },
});

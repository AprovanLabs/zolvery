import type { ModerationArea } from '../app/features';
import type { IconName } from '../app/icons';

export const AREAS: { id: ModerationArea; label: string; icon: IconName; about: string }[] = [
  {
    id: 'reports',
    label: 'Reports',
    icon: 'flag',
    about: 'What players flagged, and what moderators hid.',
  },
  {
    id: 'reviews',
    label: 'Reviews',
    icon: 'check',
    about: 'Games and listing changes makers want in the catalog.',
  },
  {
    id: 'entries',
    label: 'Entries',
    icon: 'edit',
    about: 'What players made in creative games, and which favorites to show off.',
  },
  {
    id: 'puzzles',
    label: 'Puzzles',
    icon: 'grid',
    about: 'Daily puzzles to review, schedule, and add to the archive.',
  },
  {
    id: 'feedback',
    label: 'Feedback',
    icon: 'chat',
    about: 'What players sent from game pages.',
  },
  {
    id: 'catalog',
    label: 'Catalog',
    icon: 'hidden',
    about: 'Games taken out of the catalog, unusual play, and popularity.',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'filter',
    about: 'Makers, spending, plans, and feature flags.',
  },
];

import { entryPath, isPublic, type ShareKind } from 'zolvery/platform';
import type { Slots } from '../app/features';
import { ShareButton } from '../app/ui';

export function ShareEntry({ game, link, own, over, label, compact }: Slots['board.share']) {
  if (!isPublic(game)) return null;
  const kind: ShareKind = !own ? 'fan' : over ? 'result' : 'entry';
  const name = game.manifest.name;
  return (
    <ShareButton
      small
      preview={{ kind: 'entry', file: `${game.slug}-entry` }}
      label={compact ? `Share ${own ? 'your entry' : (label ?? 'this entry')}` : undefined}
      // The preview says it all, and messengers show it best for a link alone.
      of={{
        url: location.origin + entryPath(link, kind),
        title: name,
        text: own ? `My entry in ${name}` : `${label ?? 'An entry'} in ${name}`,
        bare: true,
      }}
    >
      Share<span className="sr-only"> {own ? 'your entry' : (label ?? 'this entry')}</span>
    </ShareButton>
  );
}

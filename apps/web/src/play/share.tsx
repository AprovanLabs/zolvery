import { useState } from 'react';
import { can, type GameSummary } from 'zolvery/platform';
import { useSession } from '../app/api';
import { PLATFORM } from '../app/shell';
import { Button, CopyField, Dialog, Icon } from '../app/ui';
import { canPractice, embedCode, playPath } from './model';

export function ShareDialog({ game, onClose }: { game: GameSummary; onClose: () => void }) {
  const { actor } = useSession();
  const [embed, setEmbed] = useState(false);
  const { name } = game.manifest;
  return (
    <Dialog title="Share" onClose={onClose}>
      <CopyField
        label="Link"
        value={location.origin + playPath(game.slug)}
        primary
        share={{ label: 'Share link', title: name, text: `Try ${name}` }}
      />
      {embed ? (
        <>
          <CopyField
            label="Embed code"
            value={embedCode(location.origin, game.slug, name)}
            multiline
          />
          <p className="hint share-note">
            Paste this into a web page. Embedded games aren't ranked.
          </p>
        </>
      ) : (
        // Embed code is for makers, and only for games that run on one device.
        !PLATFORM &&
        can(actor, 'game.create') &&
        canPractice(game) && (
          <Button kind="quiet" className="share-more" onClick={() => setEmbed(true)}>
            <Icon name="code" />
            Embed on a website
          </Button>
        )
      )}
    </Dialog>
  );
}

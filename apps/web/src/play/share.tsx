import { useState } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { Button, CopyField, Dialog, Icon } from '../app/ui';
import { embedCode, playPath } from './model';

export function ShareDialog({ game, onClose }: { game: GameSummary; onClose: () => void }) {
  const [embed, setEmbed] = useState(false);
  const { name, description } = game.manifest;
  return (
    <Dialog title={`Share ${name}`} onClose={onClose}>
      <CopyField
        label="Link"
        value={location.origin + playPath(game.slug)}
        primary
        share={{ label: 'Share link', title: name, text: description }}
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
        <Button kind="quiet" className="share-more" onClick={() => setEmbed(true)}>
          <Icon name="code" />
          Embed on a website
        </Button>
      )}
    </Dialog>
  );
}

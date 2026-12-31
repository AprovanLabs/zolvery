// Passing a turn along in a chat.
import { useState } from 'react';
import { turnKey } from 'zolvery/platform';
import { ShareButton } from '../app/ui';
import type { Handoff } from './handoff';

/** Moments sent from this page, so the button calms down afterwards. */
const sent = new Set<string>();

export function PassAlong({ handoff: h }: { handoff: Handoff | null }) {
  const [, redraw] = useState(0);
  if (!h) return null;
  const key = turnKey(h.shared.table!.match!, h.shared.table!.seq!);
  return (
    <ShareButton
      key={key}
      of={h.shared}
      kind={h.urgent && !sent.has(key) ? 'primary' : h.over ? 'quiet' : 'secondary'}
      onSent={() => {
        sent.add(key);
        redraw((n) => n + 1);
      }}
    >
      {h.label}
    </ShareButton>
  );
}

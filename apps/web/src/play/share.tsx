import { useEffect, useRef, useState } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { Button, Dialog, Icon } from '../app/ui';
import { embedCode, playPath } from './model';

export function CopyField({
  label,
  value,
  multiline,
  primary,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  primary?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      ref.current?.focus();
      ref.current?.select();
    }
  };
  const props = {
    ref,
    readOnly: true,
    value,
    'aria-label': label,
    onFocus: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => e.target.select(),
  };
  return (
    <div className="field copy-field" data-multiline={multiline || undefined}>
      <span>{label}</span>
      <div>
        {multiline ? <textarea rows={4} {...props} /> : <input {...props} />}
        <Button kind={primary ? 'primary' : 'secondary'} onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} />
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
    </div>
  );
}

export function ShareDialog({ game, onClose }: { game: GameSummary; onClose: () => void }) {
  const [embed, setEmbed] = useState(false);
  const { name, description } = game.manifest;
  const url = location.origin + playPath(game.slug);
  const native = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog title={`Share ${name}`} onClose={onClose}>
      <CopyField label="Link" value={url} primary={!native} />
      {native && (
        <Button
          kind="primary"
          onClick={() => navigator.share({ title: name, text: description, url }).catch(() => {})}
        >
          <Icon name="share" />
          Share link
        </Button>
      )}
      {embed ? (
        <>
          <CopyField
            label="Embed code"
            value={embedCode(location.origin, game.slug, name)}
            multiline
          />
          <p className="share-note">Paste this into a web page. Embedded games aren't ranked.</p>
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

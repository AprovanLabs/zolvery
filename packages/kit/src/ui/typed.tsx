import { useEffect, useRef, useState } from 'react';
import type { Outcome } from '../api';
import { TYPED_MAX } from '../play/typed';
import { Button, cx } from './base';
import { useKeys } from './keys';
import { useSend } from './table';

/**
 * One line for typing a quiz answer, with a button to send it. The line
 * clears once the move is accepted and keeps the text when it is refused.
 * Typing anywhere in the game lands here. A new `focus` moves the cursor here.
 */
export function TypedAnswer({
  label,
  placeholder,
  action = 'Enter',
  onAnswer,
  focus,
  disabled,
  className,
}: {
  /** What a screen reader calls the field. */
  label: string;
  placeholder?: string;
  /** The button's text. */
  action?: string;
  onAnswer: (text: string) => Promise<Outcome>;
  focus?: string | number | null;
  disabled?: boolean;
  className?: string;
}) {
  const [text, setText] = useState('');
  const sent = useRef('');
  const field = useRef<HTMLInputElement>(null);
  const send = useSend((o) => {
    if (o.ok) setText((t) => (t === sent.current ? '' : t));
  });
  useEffect(() => {
    if (focus === null || disabled) return;
    // On phones the keyboard would cover the game before the player asks.
    if (focus === undefined && !matchMedia('(pointer: fine)').matches) return;
    field.current?.focus({ preventScroll: true });
  }, [focus, disabled]);
  useKeys(
    disabled
      ? undefined
      : (k) => {
          if (k.length === 1 && k !== ' ') field.current?.focus({ preventScroll: true });
        },
  );
  const go = () => {
    if (disabled || !text.trim()) return;
    sent.current = text;
    send(() => onAnswer(text.trim()));
  };
  return (
    <div className={cx('z-typed', className)}>
      <input
        ref={field}
        type="text"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={text}
        maxLength={TYPED_MAX}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!e.repeat) go();
          } else if (e.key === 'Escape') setText('');
        }}
      />
      <Button
        primary
        disabled={disabled || !text.trim()}
        // Keeps a phone's keyboard open between answers.
        onPointerDown={(e) => e.preventDefault()}
        onClick={go}
      >
        {action}
      </Button>
    </div>
  );
}

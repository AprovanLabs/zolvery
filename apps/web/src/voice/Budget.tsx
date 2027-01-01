import { useState } from 'react';
import type { VoiceBudget } from 'zolvery/platform';
import { useApi } from '../app/api';
import { Detail, Load, Section } from '../app/ui';
import { Spend, usd } from '../assist/Budget';

function VoiceSpend({ initial }: { initial: VoiceBudget }) {
  const [b, setB] = useState(initial);
  if (!b.enabled)
    return (
      <p className="muted">
        Voice control is off. Set <code>OPENROUTER_API_KEY</code> on the server to offer it.
      </p>
    );
  return (
    <Spend
      budget={b}
      max={b.max}
      path="/voice/budget"
      saved={setB}
      label="Voice cap in dollars"
      action="Set voice cap"
      hint={`Shared by every signed-in player, up to $${b.max}. Each player gets up to ${b.perPlayer.toLocaleString('en')} commands a day. Set 0 to pause voice control.`}
    >
      <Detail label="Players today">{b.players}</Detail>
      <Detail label="Last 30 days">
        {usd(b.month.spent)} for {b.month.calls.toLocaleString('en')} commands
      </Detail>
      <Detail label="Totals sent to PostHog">{b.reporting ? 'Yes' : 'No'}</Detail>
    </Spend>
  );
}

export function Budget() {
  const loaded = useApi<VoiceBudget>('/voice/budget');
  return (
    <Section title="Voice control budget">
      <Load of={loaded}>{(b) => <VoiceSpend initial={b} />}</Load>
    </Section>
  );
}

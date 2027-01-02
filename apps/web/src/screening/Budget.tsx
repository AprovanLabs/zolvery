import { useState } from 'react';
import type { ScreeningBudget } from 'zolvery/platform';
import { useApi } from '../app/api';
import { number, plural } from '../app/format';
import { Detail, Load, Section } from '../app/ui';
import { Spend, usd } from '../assist/Budget';

function ScreeningSpend({ initial }: { initial: ScreeningBudget }) {
  const [b, setB] = useState(initial);
  if (!b.enabled)
    return (
      <p className="muted">
        Entry screening is off. Set <code>ZOLVERY_SCREENING_KEY</code> or{' '}
        <code>OPENROUTER_API_KEY</code> on the server to offer it.
      </p>
    );
  const m = b.month;
  return (
    <Spend
      budget={b}
      max={b.max}
      path="/screening/budget"
      saved={setB}
      label="Screening cap in dollars"
      action="Set screening cap"
      hint={`Up to $${b.max}. Each player gets up to ${number.format(b.perPlayer)} checks a day. Once the cap is spent, new entries stay hidden until tomorrow.`}
    >
      <Detail label="Screening">{b.on ? 'On' : 'Off'}</Detail>
      <Detail label="Waiting to be checked">{number.format(b.pending)}</Detail>
      <Detail label="Last 30 days">
        {usd(m.spent)} for {plural(m.calls, 'call')}
      </Detail>
      <Detail label="Passed in 30 days">{number.format(m.allowed)}</Detail>
      <Detail label="Held in 30 days">{number.format(m.flagged)}</Detail>
      <Detail label="Refused in 30 days">{number.format(m.refused)}</Detail>
      <Detail label="Decided in 30 days">
        {number.format(m.cleared)} allowed, {number.format(m.removed)} removed
      </Detail>
      {b.fallback && <Detail label="Fallback model">{b.fallback}</Detail>}
    </Spend>
  );
}

export function Budget() {
  const loaded = useApi<ScreeningBudget>('/screening/budget');
  return (
    <Section title="Entry screening budget">
      <Load of={loaded}>{(b) => <ScreeningSpend initial={b} />}</Load>
    </Section>
  );
}

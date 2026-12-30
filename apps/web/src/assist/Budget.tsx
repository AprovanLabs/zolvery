import { useState } from 'react';
import { AI_DAILY_CAP, AI_MAKER_SHARE, type AssistBudget } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { timeLeft } from '../app/format';
import { Button, Detail, Load, Problem, Section } from '../app/ui';
import './budget.css';

const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);

function Spend({ initial }: { initial: AssistBudget }) {
  const [b, setB] = useState(initial);
  const [cap, setCap] = useState(initial.cap.toFixed(2));
  const [done, setDone] = useState(false);
  const act = useAction();
  const value = cap.trim() === '' ? Number.NaN : Number(cap);
  const share = b.cap ? Math.min(100, ((b.spent + b.reserved) / b.cap) * 100) : 0;
  return (
    <>
      {!b.enabled && (
        <p className="muted ai-budget-off">AI help is off because this server has no model key.</p>
      )}
      <div className="ai-meter" aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </div>
      <Detail label="Spent today">
        {usd(b.spent)} of {usd(b.cap)}
      </Detail>
      {b.reserved > 0 && <Detail label="Held for calls in progress">{usd(b.reserved)}</Detail>}
      <Detail label="Calls today">{b.calls}</Detail>
      <Detail label="Most per maker">{usd(b.cap * AI_MAKER_SHARE)}</Detail>
      <Detail label="Renews in">{timeLeft(Math.max(0, b.renewsAt - Date.now()))}</Detail>
      {b.model && <Detail label="Model">{b.model}</Detail>}
      <form
        className="form ai-cap"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setDone(false);
          if (!(value >= 0 && value <= AI_DAILY_CAP))
            return act.setError(`Choose a cap from $0 to $${AI_DAILY_CAP}`);
          act.run(async () => {
            const next = await api<AssistBudget>('/assist/budget', { cap: value });
            setB(next);
            setCap(next.cap.toFixed(2));
            setDone(true);
          });
        }}
      >
        <label className="field">
          Daily cap in dollars
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={AI_DAILY_CAP}
            step={0.01}
            value={cap}
            aria-describedby="ai-cap-hint"
            onChange={(e) => {
              setCap(e.target.value);
              setDone(false);
              act.setError(null);
            }}
          />
        </label>
        <p className="hint" id="ai-cap-hint">
          Shared by all makers, up to ${AI_DAILY_CAP}. Each maker gets up to half, or one call when
          half is too little. Set 0 to pause AI help.
        </p>
        <Problem>{act.error}</Problem>
        <div className="actions">
          <Button type="submit" disabled={act.busy || value === b.cap}>
            Set cap
          </Button>
          {done && (
            <span className="hint" role="status">
              Cap updated
            </span>
          )}
        </div>
      </form>
    </>
  );
}

export function Budget() {
  const loaded = useApi<AssistBudget>('/assist/budget');
  return (
    <Section title="AI budget">
      <Load of={loaded}>{(b) => <Spend initial={b} />}</Load>
    </Section>
  );
}

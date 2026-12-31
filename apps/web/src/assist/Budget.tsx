import { type ReactNode, useState } from 'react';
import { AI_MAKER_SHARE, type AssistBudget } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { timeLeft } from '../app/format';
import { Button, Detail, Load, Problem, Section } from '../app/ui';
import './budget.css';

export const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);

/** A day's AI spending and the form that caps it. */
export function Spend<T extends AssistBudget>({
  budget: b,
  max,
  path,
  saved,
  hint,
  label = 'Daily cap in dollars',
  action = 'Set cap',
  children,
}: {
  budget: T;
  max: number;
  path: string;
  saved: (next: T) => void;
  hint: string;
  label?: string;
  action?: string;
  children?: ReactNode;
}) {
  const [cap, setCap] = useState(b.cap.toFixed(2));
  const [done, setDone] = useState(false);
  const act = useAction();
  const value = cap.trim() === '' ? Number.NaN : Number(cap);
  const share = b.cap ? Math.min(100, ((b.spent + b.reserved) / b.cap) * 100) : 0;
  const id = `${path.replaceAll('/', '-')}-hint`;
  return (
    <>
      <div className="ai-meter" aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </div>
      <Detail label="Spent today">
        {usd(b.spent)} of {usd(b.cap)}
      </Detail>
      {b.reserved > 0 && <Detail label="Held for calls in progress">{usd(b.reserved)}</Detail>}
      <Detail label="Calls today">{b.calls}</Detail>
      {children}
      <Detail label="Renews in">{timeLeft(Math.max(0, b.renewsAt - Date.now()))}</Detail>
      {b.model && <Detail label="Model">{b.model}</Detail>}
      {b.iconModel && <Detail label="Icon model">{b.iconModel}</Detail>}
      <form
        className="form ai-cap"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setDone(false);
          if (!(value >= 0 && value <= max)) return act.setError(`Choose a cap from $0 to $${max}`);
          act.run(async () => {
            const next = await api<T>(path, { cap: value });
            saved(next);
            setCap(next.cap.toFixed(2));
            setDone(true);
          });
        }}
      >
        <label className="field">
          {label}
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={max}
            step={0.01}
            value={cap}
            aria-describedby={id}
            onChange={(e) => {
              setCap(e.target.value);
              setDone(false);
              act.setError(null);
            }}
          />
        </label>
        <p className="hint" id={id}>
          {hint}
        </p>
        <Problem>{act.error}</Problem>
        <div className="actions">
          <Button type="submit" disabled={act.busy || value === b.cap}>
            {action}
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

function AssistSpend({ initial }: { initial: AssistBudget }) {
  const [b, setB] = useState(initial);
  return (
    <>
      {!b.enabled && (
        <p className="muted ai-budget-off">
          AI help is off. Set <code>OPENROUTER_API_KEY</code> on the server to turn it on.
        </p>
      )}
      <Spend
        budget={b}
        max={b.max}
        path="/assist/budget"
        saved={setB}
        hint={`Shared by invited makers and moderators, up to $${b.max}. Each maker gets up to half, or one call when half is too little. Moderators may use all of it. Set 0 to pause AI help.`}
      >
        <Detail label="Most per maker">{usd(b.cap * AI_MAKER_SHARE)}</Detail>
        {b.paid && (
          <>
            <Detail label="Subscribers spent today">
              {usd(b.paid.spent)} of {usd(b.paid.cap)}
            </Detail>
            <Detail label="Subscribers with credits">{b.paid.accounts}</Detail>
          </>
        )}
      </Spend>
    </>
  );
}

export function Budget() {
  const loaded = useApi<AssistBudget>('/assist/budget');
  return (
    <Section title="AI budget">
      <Load of={loaded}>{(b) => <AssistSpend initial={b} />}</Load>
    </Section>
  );
}

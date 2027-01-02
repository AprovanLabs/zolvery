// High contrast for the app and every game, kept on this device.
import { defineFeature } from '../app/features';
import { prefer, useContrast } from '../app/prefer';
import { Section, SwitchRow } from '../app/ui';

function Choice() {
  return (
    <SwitchRow
      label="High contrast"
      hint="Darker text and lines, and colors that are easier to tell apart."
      on={useContrast()}
      onChange={(on) => prefer({ contrast: on })}
    />
  );
}

function AccountSection() {
  return (
    <Section title="Display">
      <div className="options">
        <Choice />
      </div>
    </Section>
  );
}

export default defineFeature({
  slots: {
    'game.display': [{ component: Choice }],
    'account.section': [{ order: -20, component: AccountSection }],
  },
});

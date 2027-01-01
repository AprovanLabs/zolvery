# Custom selectors

- **Status**: accepted. Extends [0094](0094-described-settings.md).
- **Date**: 2026-12-31

## Context

Every menu of choices in the app, including each game's settings, opened the browser's own select popup. That popup looked different in every browser and matched nothing else on the page.

## Decision

`Pick` in `apps/web/src/app/ui.tsx` draws its own list of options. `SelectRow`, `ChoiceRow`, and fitted `Tabs` are built on it, so every game's settings and the rest of the app get it without changes. The editor's remaining native selects moved to `Pick` too, drawn as a bordered field with `field`.

On wide screens the list floats under the control, or over it when there is more room there. At 600px and narrower it opens in the shared `Dialog`, as a sheet titled with the name of the choice. A check marks the current option.

The control is a button with the `combobox` role and the list is a `listbox`. Focus moves into the list while it is open and returns to the control afterward. Arrow keys, Home, End, Page Up, Page Down, and typing the start of an option move through the list. Enter and Space choose, and Escape closes without changing anything.

## Alternatives

- Styling the native select with `appearance: base-select`: only some browsers support it.
- Keeping focus on the control, as the select-only combobox pattern does: a modal sheet takes focus away from the page, and one behavior for both forms is simpler.
- A floating menu on phones as well: a sheet gives larger targets within reach of a thumb.

## Consequences

- The list is rendered into the enclosing dialog or the page body, so scrolling containers don't clip it and surrounding styles don't reach it.
- The control and each option carry their value in `data-value`. Browser tests choose with `pick()` or `choose()` in `e2e/people.ts`.
- Code that leaves keys to form fields should treat `.pick` as one.

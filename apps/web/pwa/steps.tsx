/** How to add Zolvery to an iPhone or iPad Home Screen. */
export const InstallSteps = ({ then = [] }: { then?: string[] }) => (
  <ol className="pwa-steps">
    <li>Tap the Share button in your browser.</li>
    <li>Choose Add to Home Screen.</li>
    <li>Tap Add.</li>
    {then.map((s) => (
      <li key={s}>{s}</li>
    ))}
  </ol>
);

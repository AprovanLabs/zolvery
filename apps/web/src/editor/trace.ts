// Records a real-time game's sample run in this browser, for the server to compare.
import type { PreviewResult, TraceUpload } from 'zolvery/platform';
import { fingerprint, sampleConfig, sampleHost } from 'zolvery/runtime';
import { api } from '../app/api';
import { offscreen } from '../app/GameFrame';
import { localRules } from '../app/local';

const SAMPLE_MS = 15_000;

/** Hands in a sample run of `build`. The server checks what it can without one. */
export async function sendTrace({ manifest, frame, rules }: Extract<PreviewResult, { ok: true }>) {
  const config = sampleConfig(manifest);
  if (!config) return;
  try {
    const { host, recorded } = await sampleHost(localRules(rules), config);
    const upload: TraceUpload = {
      rules: fingerprint(rules),
      recorded: await offscreen(frame, host, recorded, SAMPLE_MS),
    };
    await api('/replay/traces', upload);
  } catch {}
}

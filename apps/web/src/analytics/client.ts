// PostHog in the browser. Loaded only once a visitor takes part.
import 'posthog-js/dist/posthog-recorder';
import 'posthog-js/dist/exception-autocapture';
import 'posthog-js/dist/web-vitals';
import 'posthog-js/dist/dead-clicks-autocapture';
import {
  AnalyticsExtensions,
  ErrorTrackingExtensions,
  SessionReplayExtensions,
} from 'posthog-js/dist/extension-bundles';
import posthog from 'posthog-js/dist/module.slim.no-external';
import { topicOf } from 'zolvery/browse';
import { isSlug, type WebAnalytics } from 'zolvery/platform';
import { onMove } from '../app/router';
import { erase } from './consent';
import { gate } from './gate';
import { BLOCKED, maskAttribute, maskText, stars } from './mask';
import { measure, type Play, type Source } from './measure';
import { cleanUrl, type Known, pageOf } from './scrub';

export interface Client {
  track(event: string, props: Record<string, unknown>): void;
  fail(error: unknown, props?: Record<string, unknown>): void;
  /** Measures a part of one match, in visits chosen for telemetry. */
  play(p: Play): void;
  /** Says whether the visitor is signed in. Signing out starts a new anonymous visitor. */
  visitor(signedIn: boolean, left: boolean): void;
  stop(): void;
  resume(): void;
}

/** How long a page has to learn about its game before it is asked for here. */
const WAIT_MS = 1500;

const UNCLICKED = ['.ph-no-capture', '[data-replay="block"]', '[data-replay="hide"]'];

let made: Client | undefined;

export function start(
  config: WebAnalytics,
  games: Map<string, boolean>,
  learn: (path: string, data: unknown) => void,
  returning = false,
): Client {
  if (made) {
    made.resume();
    return made;
  }
  let live = true;
  let signedIn = false;
  let recording = false;
  let at = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const known: Known = {
    origin: location.origin,
    game: (slug) => games.get(slug) === true,
    topic: (id) => !!topicOf(id),
  };
  const build = document.querySelector('meta[name="zolvery-build"]')?.getAttribute('content');

  const measured = config.telemetry
    ? measure({ ...config, telemetry: config.telemetry }, known, build, { returning })
    : null;

  posthog.init(config.token, {
    api_host: config.host,
    defaults: '2026-08-30',
    extensionClasses: {
      ...AnalyticsExtensions,
      ...ErrorTrackingExtensions,
      ...(config.replay > 0 ? SessionReplayExtensions : {}),
    },
    disable_external_dependency_loading: true,
    advanced_disable_feature_flags: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    capture_webmcp: false,
    person_profiles: 'never',
    internal_or_test_user_hostname: null,
    persistence: 'localStorage',
    cross_subdomain_cookie: false,
    persistence_save_debounce_ms: 0,
    capture_pageview: false,
    capture_pageleave: true,
    disable_capture_url_hashes: true,
    mask_personal_data_properties: true,
    // `cleanProps` keeps only tags, classes, and cleaned links of what was clicked.
    autocapture: {
      dom_event_allowlist: ['click', 'submit'],
      capture_copied_text: false,
      css_selector_ignorelist: UNCLICKED,
    },
    mask_all_text: true,
    rageclick: true,
    capture_dead_clicks: { css_selector_ignorelist: UNCLICKED },
    capture_heatmaps: { flush_interval_milliseconds: 5000 },
    capture_performance: {
      network_timing: false,
      web_vitals: true,
      web_vitals_attribution: false,
    },
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    error_tracking: {
      exceptionRateLimiterBucketSize: 5,
      exception_steps: { enabled: false },
    },
    rate_limiting: { events_per_second: 2, events_burst_limit: 30 },
    enable_recording_console_log: false,
    disable_session_recording: true,
    session_recording: {
      sampleRate: config.replay,
      strictMinimumDuration: true,
      maskAllInputs: true,
      maskInputFn: (text) => stars(text),
      maskTextSelector: '*',
      maskTextFn: maskText,
      maskAttributeFn: maskAttribute(known),
      blockSelector: BLOCKED,
      slimDOMOptions: 'all',
      captureJsonLd: false,
      collectFonts: false,
      recordCrossOriginIframes: false,
      recordHeaders: false,
      recordBody: false,
      captureCanvas: { recordCanvas: false },
      maskCapturedNetworkRequestFn: (r) => ({ ...r, name: cleanUrl(r.name, known) }),
    },
    before_send: (e) => {
      if (!e || !live) return null;
      const out = gate(e, known, {
        app: 'zolvery-web',
        signed_in: signedIn,
        ...(build ? { build } : {}),
      });
      if (out?.event === '$exception' && !out.properties.source) measured?.fail('script');
      return out;
    },
  });
  if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing({ captureEventName: false });

  const record = (on: boolean) => {
    const want = on && live && config.replay > 0;
    if (want === recording) return;
    recording = want;
    if (want) posthog.startSessionRecording();
    else posthog.stopSessionRecording();
  };

  const arrive = (path: string) => {
    if (!live || at !== path) return;
    posthog.capture('$pageview');
    measured?.page(path);
    // After the page has drawn, so the first picture is of this page.
    if (pageOf(path, known).record) timer = setTimeout(() => record(true), 100);
  };

  const moved = () => {
    const path = location.pathname;
    if (!live || path === at) return;
    at = path;
    clearTimeout(timer);
    const page = pageOf(path, known);
    // Before the next page draws.
    if (!page.record) record(false);
    const slug = page.slug;
    if (!slug || games.has(slug) || !isSlug(slug)) return arrive(path);
    const began = Date.now();
    const look = () => {
      if (games.has(slug)) return arrive(path);
      if (Date.now() - began < WAIT_MS) {
        timer = setTimeout(look, 100);
        return;
      }
      const from = `/games/${encodeURIComponent(slug)}`;
      fetch(`/api${from}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((g) => learn(from, g))
        .catch(() => {})
        .finally(() => {
          if (!games.has(slug)) games.set(slug, false);
          arrive(path);
        });
    };
    look();
  };
  onMove(moved);

  made = {
    track: (event, props) => void posthog.capture(event, props),
    fail(error, props) {
      posthog.captureException(error, props);
      measured?.fail((props?.source as Source) ?? 'script');
    },
    play: (p) => measured?.play(p),
    visitor(now, left) {
      signedIn = now;
      if (left && live) posthog.reset(true);
    },
    stop() {
      live = false;
      measured?.stop();
      at = '';
      clearTimeout(timer);
      record(false);
      posthog.reset(true);
      posthog.opt_out_capturing();
      posthog.set_config({ disable_persistence: true });
      erase();
    },
    resume() {
      if (live) return;
      posthog.set_config({ disable_persistence: false });
      posthog.reset(true);
      posthog.opt_in_capturing({ captureEventName: false });
      live = true;
      measured?.resume();
      moved();
    },
  };
  // Lets the caller say who is here first.
  queueMicrotask(moved);
  return made;
}

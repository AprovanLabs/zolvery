// What the privacy page says about totals of play. See apps/server/src/insights/README.md.
import { defineFeature, type Slots } from '../app/features';

const Privacy = ({ insights, insightsPlatforms, insightsPlans }: Slots['privacy.section']) =>
  insights ? (
    <>
      <h3 id="insights">How games are played</h3>
      <p>
        To learn which games people enjoy and come back to, our server sends PostHog totals once a
        day, worked out from the records described under Popular games and ratings and from the
        matches we store. They cover everyone together, on the website and in the app. The totals
        say how many accounts played each public game, how many were new to it, how many came back
        on a later day, how many liked or disliked it and the reasons given, and how many matches
        were started and finished in each way of playing, such as the daily game or against the
        computer. About once an hour our server also sends how often things happened at online
        tables, such as a match starting or a turn passing.
      </p>
      {insightsPlatforms && (
        <p>
          These totals also count actions, such as opening a table, separately for the website, the
          iPhone and iPad app, and the Android app, and count games started from a chat, such as
          iMessage, and the turns taken in them. Nothing from your conversations is included.
        </p>
      )}
      {insightsPlans && (
        <p>These totals also count players separately for each plan, such as Free and Pro.</p>
      )}
      <p>
        PostHog is one of the services that help us run Zolvery. These totals are kept apart from
        the identifier described under New features. None of this includes your name, email, account
        or guest identifier, IP address, moves, or scores. We leave out figures for a single game or
        plan until at least five players are behind them. PostHog keeps these totals for up to a
        year.
      </p>
    </>
  ) : null;

export default defineFeature({
  slots: { 'privacy.section': [{ order: 9.5, component: Privacy }] },
});

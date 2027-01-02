// What the privacy page says about totals of play. See apps/server/src/insights/README.md.
import { defineFeature, type Slots } from '../app/features';

const Privacy = ({ insights, insightsPlatforms, insightsPlans }: Slots['privacy.section']) =>
  insights ? (
    <>
      <h3 id="insights">How games are played</h3>
      <p>
        To learn which games people enjoy and come back to, our server sends PostHog totals once a
        day, worked out from the records described under Popular games and ratings, Favorites,
        Matches, and Shared entries, and from when accounts were created. They cover everyone
        together, on the website and in the app. The totals say how many accounts played each public
        game, how many were new to it, how many came back on a later day, how many days in a row
        people played, and which games the same people tend to play. They also say how many accounts
        were created and how many of those went on to play, how often we asked for a rating and how
        many answered or skipped, how many liked or disliked a game and the reasons given, how many
        keep each game as a favorite, and where a game stands in the list and whether play of it is
        rising.
      </p>
      <p>
        The same totals count matches started, finished, left unfinished, and played again in each
        way of playing, such as the daily game or against the computer, with how long they took, how
        many moves were made, how long moves took, how often players won, and how many players had
        no account. They count entries, votes, likes, and visits through shared links. Players are
        also counted in groups, such as by the kinds of games they play or how long ago they joined.
        About once an hour, or up to a day later while few people are playing, our server sends how
        often things happened at online tables, such as a match starting, a turn passing, or a match
        ending, how long turns and matches took, how often actions such as opening a table were
        taken, and how many guests signed in.
      </p>
      {insightsPlatforms && (
        <p>
          These totals also count more actions, such as signing in, and count actions separately for
          the website, the iPhone and iPad app, and the Android app, and count games started from a
          chat, such as iMessage, and the turns taken in them. Nothing from your conversations is
          included.
        </p>
      )}
      {insightsPlans && (
        <p>These totals also count players separately for each plan, such as Free and Pro.</p>
      )}
      <p>
        PostHog is one of the services that help us run Zolvery. These totals are kept apart from
        the identifier described under New features. None of this includes your name, email, account
        or guest identifier, IP address, the moves themselves, or scores. We leave out figures for a
        single game, group, way of playing, or plan until at least five players are behind them.
        Totals for all of Zolvery together, such as how many matches were started that day, are sent
        however few players there were. PostHog keeps these totals for up to a year.
      </p>
    </>
  ) : null;

export default defineFeature({
  slots: { 'privacy.section': [{ order: 9.5, component: Privacy }] },
});

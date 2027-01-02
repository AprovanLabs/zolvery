// Bundled with the app, so it opens offline too.
import {
  APP_PAGES,
  billingOn,
  FEEDBACK,
  GUEST_ACTIVE_DAYS,
  GUEST_DAYS,
  GUEST_MAX_DAYS,
  OPERATOR,
  SCREENING_KEEP_DAYS,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Page, RowLink } from '../app/ui';
import { BACK } from '../play/layout';
import { Questions, Reach, usePrivacy } from './policy';

function Privacy() {
  const {
    contact,
    plans: paid,
    widgets,
    friends,
    matchmaking,
    friendsOnWeb,
    matchmakingOnWeb,
    watch,
    firebase,
    feedbackSent,
    emailStays,
    voice,
    voiceTotals,
    voiceNavigation,
    voiceNavigationOnWeb,
    analytics,
    telemetry,
    webTelemetry,
    insights,
    insightsPlatforms,
    insightsPlans,
    screening,
  } = usePrivacy();
  const { actor } = useSession();
  const plans = billingOn(actor, 'table.private');
  return (
    <Page narrow title="Privacy" back={BACK}>
      <main className="column privacy prose">
        <h2>Privacy at Zolvery</h2>
        <p className="privacy-date">Updated January 2, 2027</p>
        <p>
          Zolvery is a place to play and make small games, run by {OPERATOR}. "We" on this page
          means {OPERATOR}. This page explains what we keep, who sees it, and how to remove it. It
          covers the Zolvery website and the Zolvery app.
        </p>

        <h3>How we use what we keep</h3>
        <p>
          We use what this page describes to run Zolvery: to sign you in, play games with other
          people, keep results and leaderboards, send the notifications you ask for, answer
          feedback, and handle reports. We also use the games played, ratings, totals of favorites,
          feedback, and reports to understand what works and to improve Zolvery, and we use
          favorites and the games the same people play to suggest games.
        </p>
        <p>
          We don't sell your information, share it with ad platforms, or use it to target ads. We
          may look at overall totals of how often each game is played, liked, and kept as a favorite
          to decide which games to promote. Apart from what other people see, as described below, it
          goes only to the services that help us run Zolvery, such as our hosting provider, the
          sign-in service, and the push services that deliver notifications
          {analytics
            ? ', and the service described under Website analytics'
            : telemetry
              ? ', and the service described under Keeping Zolvery running well'
              : ''}
          .
        </p>

        <h3>The Zolvery app</h3>
        <p>
          The app loads its games from our server and uses the same accounts, guests, and tables as
          the website, so what this page says about your browser applies to the app too. Some things
          described here, such as making games, private games, and AI help, are available only on
          the website.
          {friendsOnWeb && matchmakingOnWeb
            ? ' So are friends lists and finding players, for now.'
            : friendsOnWeb
              ? ' So are friends lists, for now.'
              : matchmakingOnWeb
                ? ' So is finding players, for now.'
                : ''}
          {analytics && ' The app never uses the website analytics described below.'}
        </p>
        <p>
          The app doesn't read your contacts or your messages. When you play inside a chat in a
          messaging app, Zolvery puts a link to the table in that chat, with the game's name, the
          players' names, whose turn it is or who won, and the same picture a link preview shows.
          Everyone in the chat can see it, and the messaging app may keep it after the table is
          gone. Games played inside a chat always run on our server. The list of games there starts
          with your favorites and the games from your recent matches, which we already keep, and the
          app remembers that list on your device for your current sign-in. The app may remember on
          your device which tables belong to which chat, and doesn't send that to us. When you send
          such a link, our server hears that it went out, so we can skip a duplicate notification.
          We hold that in memory for a few seconds.
        </p>
        <p>
          The app keeps your sign-in on your device so that its parts, such as the one inside a
          messaging app, share it. Signing out or deleting your account or guest data ends that
          sign-in. The app may also keep a copy of the list of games on your device.
        </p>
        <p>
          When you search the app's list of games, what you type goes to our server, which finds the
          matching games. We use it only to answer that search and don't store it.
        </p>

        <h3>Playing without an account</h3>
        <p>
          You can play without an account. Apart from daily games and home screen widgets, games you
          play on your own run on your device, and we don't keep your moves or scores, except for
          any feedback you choose to send
          {analytics &&
            ' and, while website analytics is on, which games you play and how they went'}
          . To limit abuse, our server holds your IP address in memory, usually for up to a day, and
          doesn't store it or use it to work out where you are. Our hosting provider may keep
          ordinary server logs, such as IP addresses.
          {analytics && ' Website analytics, described below, handles IP addresses separately.'}
        </p>
        <p>
          Daily games run on our server, so everyone gets the same one. When you start one without
          an account, we store your moves or inputs, the state of the game, its result, and the
          attempts you used, under a random id with no name or email. A cookie ties them to this
          browser for {GUEST_DAYS} days, and then we delete them. Other players don't see them, and
          they stay off leaderboards. Clearing this site's cookies cuts you off from them sooner. If
          you sign in or become a guest before then, the games you played move with you, except days
          your account had already started. They stay private and unranked, apart from entries made
          for a vote. Such an entry joins that vote under your account when you return to the game
          after signing in and accepting the terms.
        </p>

        <h3>Home screen widgets</h3>
        <p>
          {widgets ? 'Games against the computer' : 'Games'} in a home screen widget,
          {watch && ' in the Apple Watch app,'} and in the widget preview on the website, run on our
          server. Each tap sends us which game it is, where you tapped, and an encrypted copy of the
          game. We use them only to play your move and draw the board, and send back the picture and
          an updated copy. We don't store {widgets || watch ? 'these games' : 'widget games'}, link
          them to an account, or count them in statistics or popularity. Our server holds a few
          recent boards and a count of recent taps only in memory, to answer faster and to limit
          abuse, and holds your IP address as described above.
        </p>
        <p>
          Your device keeps the widget's game. Anyone who can see your screen can see the board.
          Starting a new game replaces the old one. Depending on your device, removing the widget
          deletes it or leaves it in the app until you delete the app.
          {watch && ' The Apple Watch app keeps its games on your watch until you delete the app.'}{' '}
          On the website, clearing this site's data deletes it.
        </p>
        {widgets && (
          <>
            <p>
              A widget can also show your turn-based matches with other people. For that, the app
              gets a separate key for your widgets. The key can list those matches, show your board,
              play a move the widget offers, and ask for a rematch. It can't do anything else with
              your account. We store a scrambled form of the key, linked to your sign-in on that
              device, with when it was made and when it expires. It lasts up to 30 days and ends
              sooner when you sign out or delete your account or guest data. The widget preview on
              the website uses your sign-in in that browser.
              {watch &&
                ' Your iPhone can share that key with the Apple Watch app, where it works the same way and ends at the same time.'}
            </p>
            <p>
              Moves you make in such a widget count like any other move in the match, as described
              under Matches. The widget shows the board, the other players' names and profile
              pictures, whose turn it is, and the result, and anyone who can see your screen can see
              them. Your device keeps the latest picture and an encrypted note of which match it
              shows until the widget updates, you sign out, or, depending on your device, you remove
              the widget. We hold recent pictures and a count of requests in memory for a short
              while.
            </p>
            <p>
              Where your device supports it, such as on iOS 26 and later, the widget gives us a push
              token so we can tell it to update when one of those matches changes. This works
              whether or not you turned on notifications. We store the token, and whether it belongs
              to a test version of the app, with the widget key. The message only says to update and
              holds nothing about you or your matches. It travels the same way as notifications sent
              with a push token, described under Notifications. We delete the token with the key, or
              sooner when the push service stops accepting it. We count recent messages in memory to
              limit them.
              {firebase &&
                ' An app that uses Firebase Cloud Messaging gives us its Firebase identifier for this only while you have notifications on. We store and delete that identifier the same way, and Google sees when we send such a message to your device.'}
            </p>
          </>
        )}

        <h3>Playing as a guest</h3>
        <p>
          When you open or join an online table, or join a private game, as a guest, we store a
          random identifier for that guest, the name you chose, when you started, which version of
          our terms of use you accepted, and your tables, matches, private games, notification
          settings, reports, feedback, and blocks, as described below. We don't ask for an email. A
          cookie keeps you signed in as that guest in this browser and can last up to{' '}
          {GUEST_MAX_DAYS} days. Other players see your name marked as a guest.
        </p>
        <p>
          We delete your guest name and data the same way we delete an account after {GUEST_DAYS}{' '}
          days. Each move you make at a table moves that to {GUEST_ACTIVE_DAYS} days later, up to{' '}
          {GUEST_MAX_DAYS} days after you started. The date we keep shows roughly when you last
          played. You can delete them sooner: open the menu under your initial and choose Your games
          and data, or open <Link to={APP_PAGES.delete}>your guest settings</Link> in the browser or
          app you play in, then choose Delete guest data.
        </p>
        <p>
          If you create an account as a guest, it takes over your name, your seats and tables, your
          private games, your results, your notification settings, and any reports, feedback, and
          blocks. If you sign in to an account you already have, we move your casual results, the
          seats and tables that account can take, the private games you joined, your notification
          settings, and the reports and feedback you sent there. We skip games that account also
          played in, move nothing when either one is hidden, and delete the rest, including your
          guest blocks.
        </p>

        <h3>Your account</h3>
        <p>
          Amazon Cognito, a service from Amazon Web Services, handles sign-in and holds your email
          address and, if you set one, your password. If you sign in only with Apple or Google, you
          have no Zolvery password. We store your email address, an identifier from that service, a
          random identifier of our own for your account, your display name, when you joined, and
          which version of our <Link to="/terms">terms of use</Link> you accepted and when. We use
          your email to sign you in and to confirm it's you. Only you see your email in Zolvery. Our
          identifier for your account ties together what we keep for you and appears in the link to
          your public profile. A cookie keeps you signed in for up to 30 days.
        </p>

        <h3>Signing in with Apple or Google</h3>
        <p>
          Where Zolvery offers it, you can sign in with Apple or Google. If you choose to, that
          company shares your email address, whether it has verified that address, and an identifier
          for your account there with Amazon Cognito. We don't ask for your name or picture. Apple
          or Google learns that you signed in to Zolvery. If you already have a Zolvery account with
          the same email, we connect the two so you keep one account. If you choose Hide My Email,
          Apple gives us a forwarding address, which gets a separate account.
        </p>
        <p>
          We use the information we get from Apple or Google only to sign you in, to confirm it's
          you, and to keep one Zolvery account for you. We share it only with the services that host
          Zolvery and handle sign-in.
        </p>
        <p>
          Deleting your Zolvery account removes that identifier from Cognito. If your account is
          connected to Apple, we ask you to confirm with Apple and then tell Apple to end the
          connection. We use the token Apple gives us for that once and never store it. In some
          older versions of the Zolvery app we can't ask Apple, so we delete your account and show
          you how to end the connection in your Apple settings. Deleting your Zolvery account leaves
          your Google account untouched.
        </p>

        <h3>Profile pictures</h3>
        <p>
          A profile picture is optional. When you choose one, your browser crops it and makes a
          small copy before sending it. We never receive the original file or the details stored in
          it, such as where and when a photo was taken. We rebuild the copy on our server to make
          sure only the image is left, and store it with the time you added it. To limit abuse, we
          count recent changes in memory for up to a day.
        </p>
        <p>
          Replacing or removing your picture in your account settings deletes the old one, and
          deleting your account deletes it too. Browsers that showed it may keep a copy for up to 10
          minutes, and other people may have saved their own. A messaging app may keep a link
          preview that includes it for longer.
          {widgets && " Another player's widget may keep it until that widget next updates."} If a
          moderator removes your picture, we keep it out of public view so a moderator can review or
          restore it, and you can't add another until then.
        </p>

        <h3>What other people see</h3>
        <ul>
          <li>
            Your profile is public. It shows your display name, your profile picture if you added
            one, the month you joined, your recent results outside casual tables and private games,
            and any games of yours in the public catalog.
          </li>
          <li>
            Leaderboards are public, except in private games. They show your name with your scores,
            times, and entries. When someone shares a link to a place in the top five of a
            leaderboard, the messaging app can show a preview with that player's name, profile
            picture, place, and score, and may keep it after the place changes, the picture is
            removed, or the account is deleted.
          </li>
          <li>
            Anyone with the link to an online table can watch it, unless the game is private. They
            see the players' names and profile pictures, whether each player has the table open, and
            what spectators may see of the game. When someone shares that link in a chat, the
            messaging app can show a preview with the players' names and profile pictures, whose
            turn it is, who won, and in some games the scores or a picture of the board, cards, or
            dice as spectators see them. The messaging app may keep that preview after the table is
            gone or a picture is removed.
            {plans && ' At tables played between devices they see the players and the result only.'}
          </li>
          <li>
            Your profile picture also appears beside your name in invitations, among the people
            someone has played with, and in the list of players of a private game you joined.
            {widgets &&
              ` When someone you play a turn-based match with follows it in a home screen widget${watch ? ' or the Apple Watch app' : ''}, your name and profile picture appear there.`}{' '}
            Players who blocked you don't see it.
          </li>
          <li>
            Entries you submit for voting appear without your name while people vote. Moderators can
            see every entry and who made it, and your name appears once an entry is ranked or
            results are out. In games where players try each other's entries, the game keeps what it
            needs to let others play yours, such as a hidden answer.
          </li>
          <li>
            In many voting games each entry has a link. While people vote, only the link you share
            opens it. After results are out, anyone can share one. Whoever opens the link sees the
            entry with your name and profile picture, and how it did once results are out. A
            messaging app can show a preview of that and may keep it after the entry is gone. Some
            games also show the best entries of past rounds to later players once a moderator has
            approved them.
          </li>
          <li>
            In those games you can withdraw your entry from its options. We delete what you made and
            what the game kept to let others play it, and links to it stop working. We keep a record
            that you entered that round, without its content. The match you made it in keeps its
            copy for as long as other matches, and a match already showing your entry to another
            player may keep its copy that long too.
          </li>
        </ul>

        <h3>Matches</h3>
        <p>
          For ranked, daily, and online matches we store your moves or inputs, the state of the
          match, its result, your votes and entries, and the daily attempts you used. We use these
          to run the match and show results, and to count how games are played. We delete moves,
          inputs, and match state 90 days after a match ends, or sooner when an account has stored a
          great deal. Results stay until you delete your account. Results from casual tables appear
          only on your own account page. An online table, with its players and settings, is deleted
          about a day after it goes quiet, or about a week when its host chose Turn-based.
        </p>

        <h3>Shared entries</h3>
        <p>
          When you like a shared entry, answer one, or play one on its own, we store that with your
          account, or under a random id tied to this browser as for daily games without an account.
          The author sees how many people liked their entry, but not who. If you open a link an
          author shared, we remember that you came through it, so that in larger rounds you aren't
          asked to judge that author's entries. Your browser keeps up to ten such links and sends
          them when you next play that game. We delete all of this with the entry or with your
          account or guest data. We also count visits through shared links for each game and day,
          without recording who came or whose entry it was, and keep those totals for a year.
        </p>

        {plans ? (
          <>
            <h3>Casual tables played between devices</h3>
            <p>
              Most casual online tables run on the players' devices. Your device connects straight
              to the device of another player there. Our server introduces the devices and passes
              along the network addresses they need, without storing them. The player you connect to
              can see your IP address, which can reveal your approximate location and internet
              provider. We say so before you open or join such a table. Spectators don't connect to
              you and can't watch these matches.
            </p>
            <p>
              To find that address, your browser asks a STUN server run by Cloudflare, which sees
              your IP address and nothing about your account or game. One player's device runs the
              match and holds its full state, including anything hidden from other players, such as
              cards in hand or secret roles. Only the device of a player with an account runs a
              match. In games with nothing hidden, every player's device checks each move.
            </p>
            <p>
              When devices can't connect, or a subscriber chooses to hide their IP address, our
              server passes the game's messages between them without storing them. For these matches
              we store who played, whose turn it is, who moved last, and the result the running
              device reported. While a match is on, we also keep which player runs it and one recent
              copy of it, so another device can carry on. We delete that copy when the match ends.
              Your browser keeps a copy of your latest few such matches. Casual results stay off
              leaderboards and public profiles.
            </p>
            <p>
              Subscribers can have our server run the casual tables they open, for everyone there,
              and can hide their own IP address at other tables. Ranked tables and turn-based tables
              always run on our server. We count how many matches our server starts each day at
              tables you host. We keep only the latest day's count and delete it with your account.
            </p>
          </>
        ) : (
          <>
            <h3>Direct connections at casual tables</h3>
            <p>
              At a casual online table with direct play, your device connects straight to the device
              of another player there. Our server introduces the devices and passes along the
              network addresses they need, without storing them. The player you connect to can see
              your IP address, which can reveal your approximate location and internet provider.
              Spectators don't connect to you.
            </p>
            <p>
              To find that address, your browser asks a STUN server run by Cloudflare, which sees
              your IP address and nothing about your account or game. One player's device runs the
              match and holds its full state, including anything hidden from other players, such as
              cards in hand or secret roles. Only the device of a player with an account runs a
              match. We check and store the moves as we do for other online matches. Casual results
              stay off leaderboards and public profiles.
            </p>
            <p>
              Open Connection settings at the table and turn off Direct connection to send your own
              moves through our server only. Your browser remembers that choice, though another
              player's device may still run the match. Whoever hosts the table can turn off Play
              between devices there, and then no player's device connects to another or holds the
              full state. Ranked tables and turn-based tables always go through our server.
            </p>
          </>
        )}

        <h3>Real-time games online</h3>
        <p>
          Online matches of real-time games always run on the players' devices, which connect
          directly as described above
          {matchmaking && ', except in games found through Find players'}. When devices can't
          connect, or you choose to play through our server, it passes the game's messages along
          without storing them. We store who played, how far the match has gone, and the result the
          running device reported, which we don't check. While a match is on, we also keep which
          player runs it and one recent copy of it, and we delete that copy when the match ends.
          Your browser keeps a copy of your latest few such matches. Spectators can't watch them.
          {plans ? ' These games always run on devices, even at tables a subscriber opens.' : ''}
        </p>

        <h3>Invitations</h3>
        <p>
          {friends
            ? 'Your friends and people who have played an online match with you can invite you to their table, and you can invite them.'
            : 'People who have played an online match with you can invite you to their table, and you can invite them.'}{' '}
          Guests can receive invitations to casual tables but can't send them. An invitation shows
          your display name and the game. It expires after two hours, or seven days at a turn-based
          table, and is deleted with the table. Blocking someone stops invitations both ways.
        </p>

        <h3>Notifications</h3>
        <p>
          Notifications are off until you turn them on. When you do, we store what lets us send
          notifications to that device: in a browser, an address and keys from the browser, and in
          an app, a push token for that device and whether it belongs to a test version of the app.
          We link them to your sign-in there, to when you turned them on, and to whether that device
          uses the website or the app, with the app's version when it gives one. We use them only to
          tell you about invitations{friends && ', friend requests,'} and about what happens at
          turn-based tables, such as when it's your turn
          {matchmaking && ', and when we find players for you'}.
        </p>
        <p>
          A notification can include the game's name, players' names, the result, a link to the
          table{friends && ' or your friends list'}, the number of turns waiting for you, and the
          same picture a link preview shows. Anyone who can see your screen may read it. To show the
          picture, your device fetches it from our server.
        </p>
        <p>
          Notifications sent through a browser travel encrypted through the push service of the
          browser's maker, such as Google, Apple, Mozilla, or Microsoft. That service can't read
          them, though it sees when we send one to your device.{' '}
          {widgets ? (
            <>
              Notifications sent with a push token, and the messages that tell widgets to update,
              travel through the Apple Push Notification service. Apple receives the token and the
              content of each message to deliver it, and sees when we send one to your device, under
              Apple's own privacy policy.
            </>
          ) : (
            <>
              Notifications sent with a push token travel through the Apple Push Notification
              service. Apple receives the token and the content of each notification to deliver it,
              under Apple's own privacy policy.
            </>
          )}
        </p>
        {firebase && (
          <>
            <p>
              In an app that uses Firebase Cloud Messaging, a service from Google, Firebase starts
              only when you turn notifications on. It then creates an identifier for that
              installation of the app and tells Google your device's model and system version, which
              store installed the app, and the versions of the app and of Firebase. We store that
              identifier with keys the app made, and use and delete them like a push token.
              Notifications sent this way travel encrypted, so Google can't read them, though it
              sees when we send one to your device and how large it is.
            </p>
            <p>
              That app keeps a random secret on your device and gives the pages it opens a scrambled
              form of it, so you can turn notifications on there. We hold an approval to turn them
              on in memory for up to a day, and store that scrambled form with the identifier. When
              you turn notifications off, the app deletes its keys and asks Google to delete the
              identifier the next time you open or leave the app. After you sign out, the app keeps
              them, with a scrambled mark that lets it recognize you, for up to 30 days and then
              deletes them the next time it runs. For that time we keep the scrambled form of the
              secret, linked to your account, so the app knows it may keep them. We delete it sooner
              when notifications come back on there or when your account or guest data is deleted.
            </p>
          </>
        )}
        <p>
          Turn notifications off with the Notifications switch on your{' '}
          <Link to="/account">account page</Link>, at a table, or in the app's own settings where it
          has them. We delete the address and keys or the push token when you do, when you sign out,
          within about an hour after your sign-in expires, when the push service stops accepting
          them, or when your account or guest data is deleted. Blocking notifications only in your
          device's settings leaves them stored until one of those happens.
        </p>
        <p>
          Your device remembers that you turned notifications on. When you sign in on it again, it
          turns them back on for you and we store a new address and keys or push token. Turn them
          off to stop that.
        </p>
        <p>
          To find problems, we count in our server logs how often notifications are turned on and
          off, sent, or missed because a player had no device set up, and how often our server
          couldn't accept a request to turn them on and why. These counts don't include who you are,
          your device's address, or which game it was.
        </p>

        <h3>Statistics for makers</h3>
        <p>
          Makers see totals for their own games: plays, how many finished, and errors. For practice
          games your browser sends a count when you start and finish. If a game breaks, it sends the
          error message and the game's version. The totals and errors makers see aren't linked to
          you. Ranked and online totals come from the matches we store.
        </p>

        <h3>Popular games and ratings</h3>
        <p>
          When you're signed in and finish a game, including one played on your own device, we
          record that your account played that game on that day. We don't record your moves or
          scores for games on your device. We use this record to order the list of games, search
          results, and suggestions, to show which games and categories are trending, and to find
          games that the same people play, and delete it after 90 days. Other players see only the
          order, which games are trending, and suggestions drawn from at least ten players.
          Moderators see totals for each game and category without names. If a game suddenly gains
          far more players than usual, moderators may see which accounts played it that day, to
          check for abuse.
        </p>
        <p>
          When you're signed in, we may ask once whether you liked a game after you first finish it.
          We keep your like or dislike, any reason you pick, and which games we asked about, when,
          and whether you skipped. Ratings help order and suggest games. A game's maker and
          moderators see totals and reasons without names, and moderators also see how many players
          answered or skipped. Once enough players have rated a game, everyone can see the share who
          liked it and whether it is among the top rated. Ratings stay until you delete your account
          or the game is deleted.
        </p>

        <h3>Favorites</h3>
        <p>
          Without an account, including when you play as a guest, the games you mark as favorites
          stay in your browser. When you create an account or sign in, your browser sends them to us
          and they join that account. For an account we store which games are favorites and the
          order you added them, so they follow you to your other devices. Only you see your list of
          favorites in Zolvery. We count how many players keep each game as a favorite. Those totals
          help order the list of games, and moderators see them without names. They don't change a
          game's rating, and makers don't see them. Your browser also uses them to suggest games to
          you.
        </p>
        <p>
          Removing a favorite deletes it. Favorites kept only in your browser also go when you clear
          this site's data. Those on an account go when you delete the account or a maker deletes
          the game. While a game is hidden or out of the catalog, or you have blocked its maker, we
          keep that favorite out of sight in case the game comes back.
        </p>

        <h3>Feedback</h3>
        <p>
          Some games let you send us feedback. Opening the feedback form takes a screenshot of the
          part of the Zolvery page you can see, including the game and anything else shown there,
          such as players' names and profile pictures or your cards. It stays on your device until
          you send it, and you can remove it first. When you send feedback, we store what you wrote,
          the screenshot if you kept it, the game and its version, the day of the puzzle when you
          report a mistake in one, the size and pixel density of your browser window, the time, and
          your account or guest name if you have one.{' '}
          {feedbackSent
            ? 'Moderators see it. When you send it on the website or in the Android app, we also pass it to an automated, secure internal service that helps us sort and review feedback, which may use AI. That service gets what you wrote, your screenshot, the game and its version, your window size, and the time, without your account or guest name. It can see anything your message or screenshot shows. We never pass on feedback sent in the iOS app, including inside Messages, or feedback that might have come from that app. Only moderators see that feedback.'
            : 'Only moderators see it.'}{' '}
          We use it to fix and improve games.
        </p>
        <p>
          We delete feedback after {FEEDBACK.keepDays} days, or sooner when a moderator deletes it,
          when we have stored a great deal, or when the game or your account is deleted.
          {contact && (
            <>
              {' '}
              If you sent feedback without an account and want it removed sooner, you can{' '}
              <Reach contact={contact} />.
            </>
          )}
        </p>

        <h3>Reports and blocking</h3>
        <p>
          When you report something, we store it and moderators see your name, the reason, and your
          note. We use reports to keep Zolvery safe and to improve how we moderate it. The person
          you reported doesn't see them. We delete reports 90 days after a moderator closes them.
          Only you can see whom you blocked, and we don't notify them. Reports by or about a guest
          are deleted with that guest, unless an account took them over. A blocked player may work
          it out if they try to join an online table you're at, lose access to a private game one of
          you made, or if you forfeit a game with them by blocking them.
          {friends &&
            ' Blocking also ends a friendship and any friend requests between you, which the other player may notice.'}
        </p>
        <p>
          When you report an entry in a game where entries are judged in rounds, we also remember
          that you reported it, so it stays out of your sight. If enough people report the same
          entry, we hide it from everyone until a moderator looks. Its author then learns only that
          it is on hold. We keep that you reported it until the entry or your account is deleted.
          When you block an author whose name is hidden, we store the block and show you who it was
          once results are out.
        </p>

        {screening && (
          <>
            <h3>Checking entries</h3>
            <p>
              In games where players write entries that others vote on or judge, including games
              made by other players, we check the text automatically before anyone else sees it. We
              do this to keep Zolvery safe. The check can let an entry through, refuse it, or hold
              it for a moderator to decide.
            </p>
            <p>
              For the check we send the text of your entry, any text the game keeps with it, the
              game's name and description, and the prompt you answered to OpenRouter, which passes
              them to an AI model from Microsoft, or from TypeSafe when Microsoft's doesn't answer.
              Your name, email, and account identifier aren't included. We use only providers that
              don't keep that data or train on it. The one exception is that OpenRouter screens
              requests for child sexual abuse material and may keep and report what it flags.
            </p>
            <p>
              If your entry passes, we keep only anonymous daily totals. If it is refused, we don't
              store it, though our server counts your refusals for the rest of the day to limit
              repeated attempts. If it is held, we store why, the model's scores, which model
              answered, and the prompt. Moderators see these with the entry and your name. We delete
              that record {SCREENING_KEEP_DAYS} days after a moderator decides, or sooner when you
              withdraw the entry or delete your account. To enforce a daily budget and prevent
              abuse, we also keep how many checks your account used each day and what they cost, for
              about 90 days. Deleting your account deletes that too.
              {contact && (
                <>
                  {' '}
                  If you think a check got your entry wrong, you can <Reach contact={contact} />.
                </>
              )}
            </p>
          </>
        )}

        <h3>Making games</h3>
        <p>
          Drafts are private to you. Previews of drafts stay on our server for up to an hour, and
          are removed sooner if you delete the game or your account.
        </p>
        <p>
          A game you publish starts private. Only you, the people you invite, and moderators can
          open it. Anyone holding its invite link sees its name, description, icon, and your name.
          Once we approve a game for the public catalog, anyone can play it, and other makers can
          copy and remix the code of its live version.
        </p>

        <h3>Private games you join</h3>
        <p>
          When you join a private game, or its maker invites you, we store that you have access and
          since when. The maker sees your name in the game's list of players. Results and tables in
          a private game are visible only to the people who can open it. We delete the record when
          you leave the game, when either of you blocks the other, or when the game or either
          account is deleted. If the maker removes you, we remember that until they make a new link,
          so the old one doesn't let you back in. Access you keep while a game is public applies
          again if it becomes private.
        </p>

        <h3>Game review</h3>
        <p>
          When you submit a game for review, moderators see your name, the code and daily content of
          that version, your note, the results of our checks, and the moves of a match you recorded
          if the game needs one. We keep the last 20 decisions for each game, with their notes, and
          only the latest recorded match. Daily content waiting for review is dropped once it is
          decided or its day has passed. All of it is deleted with the game or your account.
        </p>

        <h3>AI help</h3>
        <p>
          If you make or change a game with AI, we send your request, your recent requests about
          that game, and its code to OpenRouter, which passes them to an AI model provider. To draw
          an icon we also send the game's name, description, and current icon. We ask for providers
          that don't collect that data. Your name and email aren't included. We keep your 10 latest
          requests about games and 10 about icons, with their results, for up to 14 days, so you can
          come back to them, and delete them with your account. We keep the cost and time of each
          request for about 90 days to enforce a daily budget. If you report a suggestion,
          moderators see your request and the AI's answer, which may quote some of that game's code.
          We keep them as long as other reports.
        </p>

        <Slot
          name="privacy.section"
          props={{
            plans: paid || billingOn(actor),
            emailStays,
            friends,
            voice,
            voiceTotals,
            voiceNavigation,
            voiceNavigationOnWeb,
            matchmaking,
            friendsOnWeb,
            matchmakingOnWeb,
            analytics,
            telemetry,
            webTelemetry,
            insights,
            insightsPlatforms,
            insightsPlans,
          }}
        />

        <h3>On your device</h3>
        <p>
          Your browser remembers recently played games, games whose rules you have seen, favorites
          you marked without an account, links to entries that authors shared with you, your game
          settings, suggestions you dismissed, whether you turned on notifications, which tables you
          recently invited someone to or were offered notifications at, and whether you dismissed an
          offer to create an account or turn them on. It uses your favorites, recent games, and
          dismissed suggestions to suggest games to you. Recent games, the games whose rules you
          have seen, and dismissed suggestions aren't sent to us
          {analytics && ', though website analytics notes each game as you play it'}. It also stores
          copies of games so you can play offline. Manage those in{' '}
          <Link to="/offline">Offline games</Link>, or clear this site's data in your browser.{' '}
          {analytics
            ? 'Zolvery shows no ads and uses no ad trackers. The only outside service that measures visits in your browser is the website analytics described above.'
            : 'Zolvery shows no ads and uses no ad trackers or other third-party tracking.'}
        </p>
        <p>
          On the website, searching for a game happens on your device, and we don't keep what you
          type. A few games can use motion, such as tilting your phone, once you allow it. Your
          device reads the motion and tells the game only which way you tilted. We don't receive the
          motion readings.
        </p>

        <h3>Deleting your account</h3>
        <p>
          Open <Link to={APP_PAGES.delete}>your account</Link>, sign in if asked, and choose Delete
          account. This permanently removes your profile and profile picture, email, matches,
          results, votes, likes, ratings, favorites,{friends && ' friends and friend requests,'}
          {matchmaking && ' any search for players,'} the record of games you played, notification
          settings, reports, feedback, blocks, access to private games, and the games you made with
          their reviews. A few things remain without your name: results of matches you shared with
          other players, games others remixed from yours, anonymous statistics and AI costs, and the
          web addresses of deleted games, which are never reused.
        </p>
        <p>
          If Amazon Cognito doesn't respond while you delete your account, your email stays there
          until we can remove it. We keep Cognito's identifier for you until then, and the next time
          you sign in with that email we'll ask you to finish removing it.
        </p>
        <p>
          Deleted data can stay in our backups for up to 30 days. For 40 days we keep the random
          identifier of each deleted account and when it was deleted, so that restoring a backup
          removes the account again. In rare cases, such as when that record is lost with our
          server, a restore can bring back an account deleted after the backup was made.
          {contact ? (
            <>
              {' '}
              If either happens, you can <Reach contact={contact} /> to ask us to remove it.
            </>
          ) : (
            ' You can then delete it again.'
          )}
        </p>

        <h3>Changes to this page</h3>
        <p>
          When we change this page, we update the date at the top. Our{' '}
          <Link to={APP_PAGES.support}>support page</Link> has help with reporting, blocking,
          notifications, and deleting your data.
        </p>

        <Questions />
      </main>
    </Page>
  );
}

const Footer = () => <Link to="/privacy">Privacy</Link>;
const AccountLink = () => <RowLink to="/privacy">Privacy</RowLink>;

export default defineFeature({
  routes: [{ path: '/privacy', component: Privacy, prerender: Privacy }],
  slots: {
    'home.footer': [{ order: 100, component: Footer }],
    'signin.footer': [{ component: Footer }],
    'account.links': [{ order: 100, component: AccountLink }],
  },
});

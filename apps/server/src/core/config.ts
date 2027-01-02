import { resolve } from 'node:path';
import { type Trusted, trustedProxies } from './proxy';

/** Resource budget for a container of about 200 MB on a shared host. */
export const BUDGET = {
  /** Open sockets, including WebSockets. */
  connections: 200,
  /** Requests being handled at once. */
  inFlight: 64,
  bodyBytes: 256 * 1024,
  requestMs: 15_000,
  sqliteCacheKb: 8 * 1024,
  /** The async store. Limits follow Aurora DSQL. */
  db: {
    /** Rows and bytes one batch of a bulk write aims for. */
    batchRows: 500,
    batchBytes: 2 * 1024 * 1024,
    /** Parameters in one statement. */
    params: 10_000,
    /** What one transaction may change, cascades included. */
    txRows: 3000,
    txBytes: 10 * 1024 * 1024,
    /** Largest single value, row, and indexed key. */
    valueBytes: 1024 * 1024,
    rowBytes: 2 * 1024 * 1024,
    keyBytes: 1024,
    /** Connections to a remote database, and callers waiting for one. */
    connections: 6,
    waiting: 500,
    connectMs: 10_000,
    /** A statement unanswered for this long drops its connection. */
    queryMs: 30_000,
    /** How long a transaction waits for its turn. */
    queueMs: 30_000,
    /** Connections are replaced before DSQL ends them at 60 minutes. */
    connectionLifeMs: 50 * 60_000,
    idleMs: 5 * 60_000,
    /** Retries after a conflict, and the first pause. */
    retries: 5,
    retryMs: 20,
    /** The first pause for a migration, which conflicts while index builds finish. */
    migrateRetryMs: 250,
    /** Prepared statements kept per connection. */
    statements: 200,
    /** How long `/health` trusts the last successful check. */
    healthMs: 10_000,
    /** How long a migration waits for one index build. */
    buildMs: 30 * 60_000,
    /** How long copying a whole database out may take. DSQL ends transactions at 5 minutes. */
    snapshotMs: 270_000,
    /** Connections a backup or restore opens. */
    copyConnections: 2,
    /** Problems a refused copy lists. */
    problems: 20,
  },
  /** Shared copies of immutable files being served. */
  fileCacheBytes: 8 * 1024 * 1024,
  /** Files sent from disk in pieces, through buffers used again and again. */
  fileSend: {
    /** Immutable files on disk up to this size go through the shared cache. */
    cachedBytes: 128 * 1024,
    /** Size of one buffer, and of the largest piece sent at once. */
    chunkBytes: 128 * 1024,
    /** Buffers in all, one for each request in flight, so slow readers hold up nobody. */
    buffers: 64,
    /** Pieces waiting for a buffer. Past this many, a response is dropped. */
    waiting: 200,
  },
  /** Stored files in S3. */
  s3: {
    /** Calls under way at once, and calls waiting for their turn. */
    calls: 8,
    queue: 128,
    /** One try of a call, how many tries, and the first pause between them. */
    callMs: 5_000,
    tries: 3,
    pauseMs: 100,
    /** Largest stored file. */
    objectBytes: 4 * 1024 * 1024,
    /** Keys in one page of a listing, and the bytes of that page. */
    page: 500,
    listBytes: 1024 * 1024,
  },
  /** How long the journal remembers a deletion. Longer than backups are kept. */
  journalKeepMs: 40 * 86_400_000,
  /** Largest journal mirrored to S3. */
  journalBytes: 8 * 1024 * 1024,
  /** A response whose reader takes nothing for this long is dropped. */
  stallMs: 30_000,
  /** What one client address may use. Several people can share an address. */
  client: {
    /** Requests and WebSocket handshakes a minute. */
    perMinute: 1500,
    /** Requests in flight at once, out of `inFlight`. */
    inFlight: 32,
    /** Of those, how many only API calls may take, so a burst of files can't crowd them out. */
    forApi: 8,
    /** More requests that wait for a slot, and how long before they are refused. */
    queue: 48,
    waitMs: 2_000,
    /** Requests of every client waiting at once. Each holds one of `connections`. */
    queueInAll: 64,
    /** Open WebSockets. */
    sockets: 20,
    /** Sign-ins a minute that reach the identity provider. */
    signIns: 20,
    /** Keys each rate limit remembers. */
    keys: 5000,
  },
  auth: {
    /** Sign-ins waiting on the identity provider at once. */
    exchanges: 16,
    /** Of those, how many one client address may hold. */
    exchangesPerClient: 4,
    exchangeMs: 8_000,
    /** Tries at removing an identity at the provider, and the pause before the second. */
    removeTries: 3,
    removePauseMs: 400,
    /** No further try starts after this long. */
    removeMs: 6_000,
    /** Identities removed without their owners in one sweep. */
    forgets: 50,
    /** Sign-ins held in memory between two steps, such as on the way back to a phone app. */
    held: 500,
    /** Largest answer read from the identity provider. */
    responseBytes: 64 * 1024,
    sessionsPerPlayer: 10,
    openInvites: 100,
    /** Sessions, and players, remembered in memory. */
    cached: 2000,
    /** Tries at a sign-up or rename when someone else took the same name meanwhile. */
    nameTries: 3,
  },
  /** Guests who play at casual tables with only a name. */
  guests: {
    /** Guests alive at once. */
    total: 10_000,
    /** Past this many guests, new ones may only join tables and games that exist. */
    hostsBelow: 8000,
    /** New guests an hour, in all. */
    perHour: 600,
    /** New guests an hour who come to open a table, so joiners keep the rest. */
    hostsPerHour: 300,
    /** New guests from one client address. */
    perClientHour: 10,
    perClientDay: 30,
    /** Tables one guest may be waiting or playing at. */
    tables: 5,
    /** Unhurried tables one guest may be waiting or playing at, counted apart. */
    unhurriedTables: 10,
    /** Tables guests host, in all. */
    hosted: 10_000,
    /** Tables opened an hour by one guest and by all guests at one client address. */
    opensPerHour: 20,
    opensPerClientHour: 60,
    /** Matches an hour that start with no account holder playing. */
    onlyMatchesPerHour: 1500,
    /** Matches one guest may play in an hour and in all. */
    matchesPerHour: 30,
    matches: 500,
    /** Open sockets of all guests, out of 120. */
    sockets: 80,
    /** Table actions and moves a minute from all guests at one client address. */
    actionsPerClient: 180,
    movesPerClient: 600,
    /** Reports and blocks one guest may make. */
    reports: 3,
    blocks: 20,
    /** Reports a day from all guests at one client address, and from all guests. */
    reportsPerClient: 10,
    reportsPerDay: 100,
    /** Daily matches played without an account, counted apart from guests at tables. */
    daily: {
      /** Visitors without a name alive at once. */
      visitors: 20_000,
      /** New visitors an hour, in all and from one client address. */
      visitorsPerHour: 3000,
      visitorsPerClientHour: 20,
      visitorsPerClientDay: 60,
      /** Matches started an hour, in all and from one client address. */
      perHour: 6000,
      perClientHour: 60,
      /** Matches one guest may start in an hour and in all. */
      each: 30,
      kept: 300,
    },
  },
  rules: {
    /** Rules run one at a time in a single worker. */
    queue: 64,
    waitMs: 5_000,
    /** Wall-clock backstop; the sandbox's own budget normally stops a run first. */
    timeoutMs: 5_000,
    ticks: 2000,
    memoryBytes: 24 * 1024 * 1024,
    workerHeapMb: 32,
    /**
     * Compiled rules kept between runs, about 22 games. They sit outside the
     * worker's heap and go when the worker exits.
     */
    bytecodeCacheBytes: 8 * 1024 * 1024,
    /** The worker exits after this long idle. */
    idleMs: 60_000,
    /**
     * Publish checks wait behind other runs, but keep this share of the worker's
     * time. `mostMs` covers what one run of `timeoutMs` earns them, since one
     * run may play a whole turn.
     */
    behind: { share: 1 / 3, mostMs: 2_500, waitMs: 20_000 },
  },
  /** Steps between a move and the end of the bot moves after it, shown one by one. */
  steps: {
    /** Steps kept for one match. Longer runs are thinned out. */
    most: 6,
    /** Characters of one run's states, and of all runs kept. */
    runChars: 48 * 1024,
    keptChars: 2 * 1024 * 1024,
    /** How long a run is kept. */
    keepMs: 20_000,
  },
  telemetry: {
    /** How often measurements are sent. */
    everyMs: 60_000,
    callMs: 5_000,
    /** How long stopping waits for the last export. */
    closeMs: 1_500,
    /** What one interval may hold. See `Limits` in `zolvery/telemetry`. */
    limits: { series: 100, total: 400, spans: 30, failures: 10, perTrace: 10, logs: 10 },
  },
  insights: {
    /** How often counts are sent and a new day's report is looked for. */
    everyMs: 3600_000,
    /** Fewest players behind any figure about one game, group, or plan. `/privacy` promises five. */
    least: 5,
    /** Most games, and most groups of matches, in one day's report. */
    games: 300,
    /** Most groups of players, and most totals of single games, in one day's report. */
    splits: 150,
    /** Most matches read for one day's report. They are held in memory while it is made. */
    matches: 8000,
    /** Most players whose plan is read for one day's report. */
    plans: 2000,
    /** Most matches read from the six days before a report's day. */
    week: 8000,
    /** Most matches whose move times are read for one day's report, and moves read of each. */
    timed: 1000,
    timedMoves: 100,
    /** Most accounts that joined lately read for one day's report. */
    joined: 5000,
    /** Most totals one feature offers for one day's report. */
    totals: 1000,
    /** How long counts of a group too small to send wait for more players. */
    waitMs: 24 * 3600_000,
    /** Most groups of counts held between sends. */
    groups: 200,
    /** Tables opened from chat remembered. */
    chats: 2000,
    /** Events in one request. */
    batch: 100,
  },
  flags: {
    /** How often rules are read from where flags are managed. */
    pollMs: 60_000,
    callMs: 5_000,
    /** How long starting waits for fresh rules. */
    startMs: 3_000,
    responseBytes: 2 * 1024 * 1024,
    /** Accounts one flag may name. */
    accounts: 100,
    /** Longest payload of one remote setting. */
    settingChars: 16_000,
  },
  voice: {
    /** Dollars a day all voice commands may cost, and the most a moderator may allow. */
    dollars: 5,
    mostDollars: 100,
    /** Commands one account may send in a day and in a minute, and one address in an hour. */
    perDay: 1500,
    perMinute: 30,
    perClientHour: 3000,
    /** Times one account may turn voice control on or off in a minute. */
    switchesPerMinute: 30,
    /** Accounts counted in one day. */
    accounts: 20_000,
    /** Calls to the model at once, more waiting, and how long each may wait and run. */
    calls: 12,
    queue: 24,
    waitMs: 2_000,
    callMs: 5_000,
    retry: { tries: 1, backoffMs: 300, waitMs: 1_000 },
    bodyBytes: 64 * 1024,
    responseBytes: 128 * 1024,
    /** Game versions remembered as describing their moves or not. */
    games: 2000,
    /** How often counts are saved, and how often totals go to PostHog. */
    flushMs: 30_000,
    reportMs: 5 * 60_000,
  },
  billing: {
    /** Checkouts, portal visits, and cancellations one account may ask for a minute. */
    perMinute: 10,
    /** Times one account may ask what it is entitled to in a minute. */
    readsPerMinute: 120,
    /** One call to the payment provider, and calls under way at once. */
    callMs: 10_000,
    calls: 8,
    responseBytes: 2 * 1024 * 1024,
    /** How far a webhook's signed time may be from now. */
    signatureMs: 5 * 60_000,
    /** How long a checkout stays open. */
    checkoutMs: 60 * 60_000,
    /** How long a plan outlasts its paid period while a renewal is confirmed. */
    graceMs: 3 * 86_400_000,
    /** How often every subscription is compared with the provider's. */
    reconcileMs: 6 * 3600_000,
    /** How often owed cancellations are tried again. */
    retryMs: 10 * 60_000,
    /** Subscriptions read in one page and pages read in one reconciliation. */
    page: 50,
    pages: 1000,
    /** How long handled webhook events are remembered. */
    eventsMs: 30 * 86_400_000,
    /** Gifts shown to moderators. */
    gifts: 100,
    /** Players whose grants, and whether they subscribe, are remembered in memory. */
    cached: 2000,
  },
  /** Casual matches players' devices run alone. */
  devices: {
    /** Such matches open at once. */
    open: 2000,
    /** Bytes of saved copies kept for all of them. The oldest go first. */
    savedBytes: 32 * 1024 * 1024,
    /** Reports a minute from one match's host. */
    reportsPerMinute: 90,
    /** Largest message a device sends over its socket, and how many in 25 seconds. */
    socketBytes: 48 * 1024,
    socketMessages: 1500,
    /**
     * Pieces and characters forwarded each 10 seconds for one table, and for all.
     * Real-time tables get more pieces, as many as their pace needs, and those
     * of more than two people up to about twice as many characters.
     * Other tables get room for one of the largest views for each guest.
     */
    forwardPieces: 400,
    forwardChars: 1024 * 1024,
    forwardAllChars: 16 * 1024 * 1024,
  },
  /** Judged boards. */
  judging: {
    /** Finished matches whose judgments are counted in one transaction. */
    settle: 10,
    /** Entries looked at to spread one match's deal across groups. */
    pool: 120,
    /** Entries a player judged that are listed after a match. */
    judged: 24,
    /** Rounds with fewer ranked entries than this also show the unranked ones. */
    small: 30,
    /** Places shown in larger rounds. */
    top: 10,
    /**
     * Reports that hold an entry for review: at least `hold`, and `holdShare`
     * of the people who saw it. Accounts younger than `newMs` count half.
     */
    hold: 3,
    holdShare: 0.1,
    newMs: 3 * 86_400_000,
    /** Reports weighed for one entry. */
    reports: 200,
    /** Entries of one round shown to moderators at once. */
    sheet: 100,
    /** How far back a hidden player's votes are looked through, and how many go at once. */
    retractMs: 70 * 86_400_000,
    retract: 200,
  },
  /** Checking what players write before others see it. */
  screening: {
    /** Dollars a day all checks may cost, and the most a moderator may allow. */
    dollars: 1,
    mostDollars: 50,
    /** Checks one account may use in a day. Later entries wait for a moderator. */
    perDay: 100,
    /** Entries of one account refused in a day before later ones wait for a moderator. */
    refusals: 5,
    /** Accounts counted in one day. */
    accounts: 20_000,
    /** Calls to models at once, more waiting, and how long each may wait and run. */
    calls: 8,
    queue: 32,
    waitMs: 1_000,
    callMs: 1_500,
    /** Failures in a row after which a model rests for `restMs`. */
    failures: 5,
    restMs: 30_000,
    /** Characters of one submission a model reads. Longer ones wait for a moderator. */
    chars: 4000,
    /** Characters of context sent beside it. */
    context: 500,
    /** Verdicts remembered, so the same text isn't checked twice. */
    remembered: 500,
    /** How often waiting entries are tried again, and how many at a time. */
    sweepMs: 30_000,
    sweep: 40,
    /** How long an entry waits before moderators hear of it. */
    lateMs: 15 * 60_000,
    /** Held entries shown to moderators at once. */
    queueShown: 50,
    flushMs: 30_000,
  },
  sharing: {
    /** Finished rounds a showcase draws its entries from. */
    rounds: 14,
    /** Spare entries chosen for a showcase, and how long and for how many boards choices are kept. */
    spare: 10,
    cacheMs: 60_000,
    cached: 200,
    /** Top entries of each round offered for review, and how many wait at once. */
    perRound: 3,
    review: 40,
    /** Likes counted for one entry. */
    likes: 1000,
    /** Likes and answers one person may give a minute, and one client address without an account. */
    perMinute: 60,
    perClientMinute: 120,
    /** Arrivals through shared links counted a minute from one client address and in all. */
    arrivalsPerClient: 20,
    arrivalsPerMinute: 1200,
    /** Days arrival totals are kept. */
    arrivalDays: 365,
  },
  archive: {
    /** Days listed in one answer. */
    page: 31,
    /** Days before a self-made daily game was first seen that its archive also offers. */
    backfillDays: 30,
    /** Replays of past days kept for one player. The oldest go first. */
    keptPerPlayer: 300,
    /** Replays one player may start a minute. */
    startsPerMinute: 20,
  },
  /** Days added to an archive after they passed. Money is in US dollars. */
  backfill: {
    /** Built-in days one game may add, and how many when it declares no `daily.distinct`. */
    builtin: 365,
    builtinDefault: 30,
    /** Built-in days started as a trial before they open. */
    trials: 8,
    /** Uploaded days in one batch and in all for one game. */
    uploadBatch: 60,
    uploads: 365,
    /** Characters of one uploaded day, of one batch, and of a title. */
    chars: 16 * 1024,
    batchChars: 512 * 1024,
    title: 60,
    bodyBytes: 640 * 1024,
    /** Wall-clock time for checking one batch. */
    checkMs: 10_000,
    /** Batches and previews one account may send a minute. */
    perMinute: 20,
    /** Days looked through for empty ones. */
    scan: 2000,
    /** Recently filled days remembered, to catch replays starting meanwhile. */
    refills: 1000,
    /** Uploaded days listed for their author. */
    shown: 60,
    /** Generated days in one batch and in all for one game. */
    generateBatch: 30,
    generated: 90,
    /** Most spent generating one batch, one game, and every game, once. */
    batchDollars: 2,
    gameDollars: 5,
    totalDollars: 25,
    /** Failed days in a row that stop a batch. */
    failures: 3,
    /** Batches listed for one game, and generated days in one page. */
    batches: 10,
    page: 10,
  },
  usage: {
    /** Records of play read in one statement. */
    page: 2000,
    /** Games one account can be counted for in a day. */
    gamesPerDay: 40,
    /** Most recent records of play read when the order is worked out. */
    rows: 30_000,
    /** Most recent ratings, and most recent favorites, weighed when the order is worked out. */
    weighed: 10_000,
    /** Matches on players' devices being timed at once. */
    timing: 5000,
    /** Ratings and prompts one account may send a minute. */
    ratingsPerMinute: 20,
    /** Times a moderator may have popularity worked out again in a minute. */
    recountsPerMinute: 6,
  },
  review: {
    /** Listing dates and file permissions remembered. */
    remembered: 5000,
    /** Addresses of unlisted files last between one and two of these. */
    fileMs: 6 * 3600_000,
    /** Time the extra checks before review may spend running a game's rules. */
    scanMs: 12_000,
    /** Submissions and scans one maker may start an hour. */
    perHour: 40,
    /** Invitations one maker may change a minute. */
    invitesPerMinute: 60,
    /** Private games listed for one player. */
    shared: 100,
    /** Games moderators may keep unlisted at once. */
    unlisted: 400,
    /** Submissions in each list of the queue. */
    queue: 50,
    /** Decided submissions kept for each game. */
    kept: 20,
    /** UTF-8 bytes of content and of a playthrough one submission stores. */
    contentBytes: 960 * 1024,
    playthroughBytes: 512 * 1024,
  },
  discovery: {
    /** Changes to listing details one account may send a minute. */
    editsPerMinute: 30,
    /** Proposals shown to moderators at once. */
    proposals: 50,
    /** Accounts that must play both games before one suggests the other. */
    together: 10,
    /** Such suggestions kept per game. */
    togetherEach: 5,
    /** Searches a minute from one client address in a native app. */
    browsePerMinute: 300,
    /** Recent answers to such filters kept in memory. */
    browseAnswers: 40,
  },
  favorites: {
    /** Changes to favorites one account may send a minute. */
    perMinute: 60,
    /** Largest request, enough for a full list carried over from a device. */
    bodyBytes: 24 * 1024,
  },
  friends: {
    /** Changes to a friends list one account may send a minute. */
    perMinute: 30,
    /** Lookups by name or link one account may make a minute. */
    findsPerMinute: 15,
    /** New requests one account may send in an hour. */
    asksPerHour: 20,
    /** Requests one account may have waiting for an answer. */
    sent: 20,
    /** Requests that may wait for one account. */
    received: 50,
    /** Declined requests remembered for one account. */
    declined: 100,
    /** People offered from recent matches. */
    recent: 12,
    /** Largest request. */
    bodyBytes: 1024,
  },
  pictures: {
    /** Largest request, with its picture in base64. */
    bodyBytes: 328 * 1024,
    /** Uploads being read at once. */
    inFlight: 4,
    /** Uploads by one account in an hour and in a day. */
    perHour: 6,
    perDay: 15,
    /** Uploads an hour from one client address, and a minute from everyone. */
    perClientHour: 30,
    perMinute: 60,
    /** Removals a minute by one account. */
    removalsPerMinute: 20,
    /** Bytes of all stored pictures. Past this, only replacements are taken. */
    keptBytes: 256 * 1024 * 1024,
  },
  feedback: {
    /** Largest request, with its screenshot in base64. */
    bodyBytes: 352 * 1024,
    /** Requests being read at once. */
    inFlight: 6,
    /** Feedback an hour from one client address. */
    perClientHour: 10,
    /** Feedback a day from one account or guest. */
    perPlayerDay: 10,
    /** Feedback a day from everyone without an account, and from everyone. */
    anonymousPerDay: 60,
    perDay: 200,
    /** Feedback and screenshot bytes kept. The oldest go first. */
    kept: 1000,
    keptBytes: 32 * 1024 * 1024,
    /** Pieces of feedback in one answer to moderators. */
    page: 20,
  },
  /** The webhook that sends new feedback to the operator's receiver. */
  feedbackWebhook: {
    /** Pieces waiting to be sent, and being sent at once. */
    waiting: 100,
    inFlight: 2,
    /** How long the receiver has to answer. */
    callMs: 10_000,
    /** Attempts at one piece, and the pause after the first fails. It doubles each time. */
    attempts: 4,
    retryMs: 5_000,
    /** Seconds a link to a screenshot works. */
    linkSeconds: 3600,
  },
  compile: {
    /** Games compile one at a time. */
    queue: 6,
    waitMs: 10_000,
    /** esbuild is stopped after this long, or past this much memory. */
    killMs: 10_000,
    memoryBytes: 40 * 1024 * 1024,
    /** Largest request carrying a game's source. */
    bodyBytes: 896 * 1024,
    /** Time one game's publish checks may spend running its rules. */
    checkMs: 20_000,
    /** Wall-clock time for those checks, waits included. Past it the server is busy. */
    checkWaitMs: 60_000,
    /** Preview frames kept on disk. */
    previews: 24,
    /** Drafts one account may keep without an invitation to make games. */
    drafts: 20,
    /** Builds and checks for one such account, in a minute and in a day. */
    draftBuilds: 20,
    draftBuildsDaily: 300,
    /** How long a preview frame stays after it was built. */
    previewMs: 3600_000,
    /** Largest built frame. */
    frameBytes: 1536 * 1024,
  },
  previews: {
    /** Table pictures kept in memory. The oldest go first. */
    cacheBytes: 4 * 1024 * 1024,
    /** Table pictures drawn a minute, in all and for one client address. */
    perMinute: 120,
    perClientMinute: 30,
    /** Icon tiles for widgets drawn here and kept in memory, about 8 KB each. The build draws most. */
    tiles: 256,
    /** Icon tiles drawn a minute for one client address that asks for ones not kept. */
    tilesPerClientMinute: 300,
    /** Games' summaries kept in memory, and how many are asked for a minute. */
    summaries: 200,
    /** Characters of those summaries and the mini views kept with them. */
    summaryChars: 512 * 1024,
    summariesPerMinute: 240,
    /** Summaries waiting on the rules worker at once, so previews never crowd out moves. */
    summarizing: 4,
    /** How long a page waits for a summary before going without. */
    summaryMs: 1500,
  },
  /** Games played in home screen widgets. */
  widgets: {
    /** Share of the time taps may keep the server busy, and how much idle time saves up. */
    share: 0.5,
    burstMs: 8_000,
    /** Taps a minute in one game, and taps of one game under way at once. */
    perGameMinute: 90,
    perGame: 2,
    /**
     * Requests a minute from one client address, which many phones can share.
     * Past `fairMinute` taps, an address waits while less than half of `burstMs` is left.
     */
    perClientMinute: 600,
    fairMinute: 90,
    /** New games a minute from one client address. */
    startsPerClientMinute: 60,
    /** Taps under way at once and waiting, so widgets never crowd out matches. */
    running: 1,
    waiting: 16,
    /** Longest a tap waits for its turn. Phones give up after 5 seconds. */
    waitMs: 2_500,
    /** Taps one client address may have under way. */
    perClient: 6,
    /** Characters of a sealed game. */
    tokenChars: 32 * 1024,
    /** Pixels along the longer side of a board's picture. */
    side: 720,
    /** Pixels along each side of a piece shown under the board, and pieces remembered. */
    pieceSide: 96,
    pieces: 128,
    /** Games whose widget is remembered, and recent boards kept for the next tap. */
    games: 1000,
    boards: 64,
    /** Characters of those boards, and of the drawings and settings of mini games. */
    boardChars: 1024 * 1024,
    setupChars: 1024 * 1024,
    /** Bytes of packed pictures and figures kept for mini games, and of their resized copies. */
    artBytes: 1024 * 1024,
    artSizedBytes: 1536 * 1024,
    /** Pixels to the point in a mini game's picture. */
    scale: 2,
    /** Share of `burstMs` below which refreshes wait and only taps run. */
    refreshAbove: 0.25,
  },
  /** Players' own matches in widgets. */
  widgetMatches: {
    /** Requests a minute for one widget key or browser session. */
    perKeyMinute: 120,
    /** Moves remembered in case a tap is sent twice. */
    landed: 256,
    /** Moves needing no decision played after one tap. */
    followUps: 3,
    /** Matches looked through. */
    looked: 30,
    /** How long a finished match stays. */
    endedMs: 4 * 3600_000,
    /** Seconds between refreshes while waiting on someone, and otherwise. */
    waiting: 1800,
    idle: 7200,
    /** Seconds a watch waits before looking again at a match on screen, and while busy. */
    live: 20,
    liveBusy: 60,
    /** Drawn boards remembered, about 100 KB each, and avatars. */
    pictures: 12,
    faces: 64,
    /** Boards whose game's widget failed, remembered so they aren't tried again. */
    failed: 256,
    /** Games whose widget drawings are remembered. */
    setups: 64,
  },
  /** Pushes that tell widgets a match changed. */
  widgetPush: {
    /** How long one waits, so changes close together go out once. Longer than clients reuse an answer. */
    waitMs: 15_000,
    /** Least time between two to one device. */
    gapMs: 5 * 60_000,
    /** Pushes a day to one device. WidgetKit rations reloads at about 40 to 70. */
    perDay: 30,
    /** Pushes a minute in all. */
    perMinute: 300,
    /** Seconds a push stays worth delivering. */
    ttl: 1800,
    retryMs: 30_000,
    /** Players waiting for one, and being served at once. */
    waiting: 1000,
    inFlight: 4,
    /** Changed matches remembered for one waiting player. */
    changes: 8,
    /** Devices whose recent pushes and requests are remembered. */
    devices: 4000,
  },
  /** Keys that let a device's widgets reach its player's matches. */
  widgetKeys: {
    /** Keys kept in all and for one player. A player's oldest go first. */
    total: 20_000,
    perPlayer: 5,
    /** Past this many keys, guests get no more. */
    guestsBelow: 16_000,
    /** How long a key lasts at most. */
    lastsMs: 30 * 86_400_000,
    /** Asks a minute by one player, and new keys an hour from one client address. */
    asksPerMinute: 20,
    perClientHour: 60,
    /** Keys remembered in memory. */
    cached: 2000,
    /** Changes an hour to where one key's widgets are reached. */
    pushChangesPerHour: 20,
    /** How long an app has to collect a key its player approved in the browser. */
    pairingMs: 5 * 60_000,
  },
  /** Email the server sends. */
  mail: {
    callMs: 10_000,
    answerBytes: 16 * 1024,
  },
  /** Email about new reports. */
  reportAlerts: {
    /** Least time between two emails. Reports in between go in the next. */
    gapMs: 3600_000,
    /** How often waiting reports are looked for. */
    checkMs: 60_000,
    /** Pause after an email fails. It doubles with each failure in a row, up to `gapMs`. */
    retryMs: 5 * 60_000,
  },
  notifications: {
    /** Devices that get notifications, in all and for one player. A player's oldest go first. */
    total: 20_000,
    perPlayer: 5,
    /** Past this many devices, guests can't add more. */
    guestsBelow: 16_000,
    /** Changes a minute by one player, and new devices an hour from one client address. */
    changesPerMinute: 60,
    perClientHour: 30,
    /** Notifications an hour for one player, and a minute in all. */
    perPlayerHour: 60,
    perMinute: 600,
    /** Notifications waiting to go out, and being delivered at once. */
    waiting: 1000,
    inFlight: 8,
    /** How long one waits, so that news arriving together goes out once. */
    waitMs: 3000,
    /** How long a chat app may hold one back. */
    holdMs: 15_000,
    /** Holds and confirmations remembered. */
    holds: 2000,
    sendMs: 8000,
    retryMs: 20_000,
    /** Failed deliveries in a row before a device is dropped. */
    failures: 20,
    /** How long counts of outcomes gather before one line of the log. */
    logMs: 60_000,
    /** Approvals that link an app to a session, remembered in memory. */
    links: 2000,
    /** How long an app has to collect one the player tapped for. */
    linkMs: 10 * 60_000,
    /** How long one made without asking waits, as when moving over from web push. */
    quietMs: 86_400_000,
    /**
     * How long an app whose link lapsed, as on signing out, may come back unasked. As many
     * such apps are remembered as there may be devices. The app keeps its keys as long.
     */
    lapsedMs: 30 * 86_400_000,
    /** Calls an hour from apps at one client address. */
    claimsPerHour: 300,
  },
  /** Players looking for others to play with. */
  matchmaking: {
    /** Searches under way at once. Each is held in memory. */
    searches: 1000,
    /** How often searches are matched. */
    tickMs: 2000,
    /** Searches weighed as the start of a group in one pass. */
    anchors: 60,
    /** Tables started in one pass, so moves keep their share of the rules worker. */
    starts: 4,
    /** How long the list of games is kept. */
    gamesMs: 60_000,
    /** How long a game that failed to start is passed over. */
    restMs: 10 * 60_000,
    /** Changes a minute by one player, and reads a minute. */
    changesPerMinute: 30,
    readsPerMinute: 120,
    /** Games listed as wanted. */
    wanted: 12,
    /**
     * Real-time matches under way or offered at once. Each holds two of the
     * server's table connections and about 25 KB a second of forwarding.
     */
    realtime: 20,
  },
  /** Links between installs of the iPhone app and players. */
  consent: {
    /** A signed transaction is about 8 KB, and a notification carries one inside another. */
    linkBytes: 32 * 1024,
    noticeBytes: 128 * 1024,
    /** Links a minute by one player. */
    perMinute: 20,
    /** Installs linked to one player, and players linked to one install. The oldest go first. */
    perPlayer: 10,
    perInstall: 50,
    /** Verified certificate chains remembered. */
    chains: 16,
    /** How long a handled notification's id is kept. Apple retries for about three days. */
    noticeMs: 30 * 86_400_000,
    /** Suspended players deleted in one hourly sweep. */
    removals: 50,
    /** More automatic deletions than this in 24 hours wait for a moderator. */
    removalsPerDay: 5,
    /** Suspended players listed for moderators. */
    listed: 200,
  },
  /** Model calls the provider turned away for now, for AI help and generated dailies. */
  modelRetry: {
    /** Most further tries of one call. */
    tries: 4,
    /** The first wait, doubled each time. */
    backoffMs: 2_000,
    /** Most time one call waits in all. OpenRouter has asked for two minutes. */
    waitMs: 150_000,
  },
  /** AI help with games. */
  assist: {
    /** Most tokens one answer may use, and for a whole new game. */
    maxOutput: 12_000,
    newOutput: 14_000,
    /** Output tokens a new game and a change typically use. */
    typicalNew: 6_000,
    typicalChange: 1_500,
    /** Bytes of code a change typically sends. */
    typicalSource: 12_000,
    callMs: 150_000,
    /** Most and typical output tokens of one icon, and how long drawing it may take. */
    iconOutput: 4_000,
    typicalIcon: 700,
    iconMs: 45_000,
    /** Bytes of a drawn icon, and of a maker's own icon shown to the model. */
    iconBytes: 6 * 1024,
    iconSource: 16 * 1024,
    /** Requests in progress at once, and how many of them paid credits may hold. */
    running: 4,
    runningPaid: 3,
    /** Bytes of a game's code one request may read. */
    sourceBytes: 96 * 1024,
    /** Requests kept for each account about games, as many again about icons, and for how long. */
    kept: 10,
    keepMs: 14 * 86_400_000,
    /** Characters of an answer kept for a report. */
    keptAnswer: 8000,
    /** Earlier requests a follow-up remembers. */
    earlier: 4,
    /** Failed requests a day whose credits come back. */
    refunds: 5,
    /** Dollars a day all paid credits together may cost, at least and at most. */
    paidFloor: 5,
    paidCeiling: 100,
    /** The most dollars a day `ZOLVERY_AI_BUDGET` may allow. */
    budgetMost: 50,
    sweepMs: 3600_000,
  },
  /** Batches of daily puzzles reviewed ahead of time. */
  supply: {
    /** Characters of one day's content. */
    contentChars: 64 * 1024,
    /** Bytes of one batch file shipped with the server. */
    fileBytes: 4 * 1024 * 1024,
    /** Items kept for one game, and characters of their content. */
    items: 20_000,
    keptChars: 48 * 1024 * 1024,
    /** Days scheduled ahead for one game. */
    ahead: 400,
    /** Below this many scheduled days, moderators are warned. */
    low: 14,
    /** Approved items looked through to mix one day. */
    pool: 60,
    /** Wall-clock time for checking one import. */
    checkMs: 10_000,
    /** Pause between days scheduled in the background, so moves go first. */
    pauseMs: 50,
    everyMs: 15 * 60_000,
    /** Items in one answer unless it asks for up to `SUPPLY.decide`, and scheduled days. */
    page: 25,
    days: 30,
  },
  /** Generated daily content. One day of one game is made at a time. */
  generate: {
    /** How often batches of past days that wait are tried again. */
    everyMs: 15 * 60_000,
    callMs: 240_000,
    /** Pause after the model service fails. */
    retryMs: 60 * 60_000,
    /** Later days a generator sees, to avoid repeats. */
    ahead: 14,
    /** Most tries at one day. */
    tries: 5,
    /** Most model calls in one try. */
    calls: 4,
    /** Most tokens one answer may use. */
    maxOutput: 16_000,
    /** Characters of one prompt, and of one day's content. */
    promptChars: 24_000,
    contentChars: 16_000,
    /** Earlier days a generator sees, to avoid repeats. */
    recent: 30,
    /** Past days moderators see. */
    shownPast: 7,
    /** Moves the bot may take to prove content can be finished. */
    moves: 200,
  },
  /** Instances requested on demand. One is made at a time, in a worker that lives for one request. */
  requests: {
    /** Most instances in one request, by code, by code for whole weeks, and by a model, and requests waiting at once. */
    most: 100,
    weeks: 12,
    modelMost: 14,
    waiting: 8,
    /** Requests listed, and failures kept for each. */
    shown: 10,
    kept: 5,
    /** CPU time and heap for one instance, and wall-clock time, rests included. */
    cpuMs: 10_000,
    heapMb: 32,
    wallMs: 120_000,
    /** Tries of a generator's `make` for one instance, and repeats it may make. */
    draws: 20_000,
    attempts: 5,
    /** The worker rests `rest` times as long as it worked after each `sliceMs`. */
    sliceMs: 25,
    rest: 1,
    /** Longest wait for players' moves before each instance, and the pause between instances. */
    yieldMs: 5_000,
    pauseMs: 100,
    /** Memory the server holds past which no worker starts, and past which a running one stops. */
    startBytes: 140 * 1024 * 1024,
    stopBytes: 170 * 1024 * 1024,
    /** Pause while the server is busy, and how many pauses in a row stop a request. */
    retryMs: 30_000,
    retries: 10,
    /** Stored instances remembered to avoid repeats, newest first. */
    known: 5000,
    /** Requests by makers: instances in one, requests waiting across all makers, and those kept per game. */
    makerMost: 7,
    makerWaiting: 4,
    makerKept: 5,
    /** Tries at one instance for a maker, and failures in a row that stop their request. */
    makerTries: 3,
    makerFailures: 2,
    /** Output tokens one instance for a maker typically uses, review included. */
    makerTypical: 1_500,
    /** Characters of earlier content shown to the model for a maker. */
    makerRecent: 8_000,
  },
};

export interface Config {
  port: number;
  host: string;
  /** Where the database and blobs live. */
  dataDir: string;
  /** Build output: web/, games/, and worker files. */
  distDir: string;
  /** Public origin of the app, such as https://zolvery.com. */
  origin: string;
  /** Separate origin for frames, if any. */
  frameOrigin: string | null;
  /** Reverse proxies whose `X-Forwarded-For` is believed. */
  trusted: Trusted;
  /** Enables the fake issuer. Never in production. */
  dev: boolean;
  env: NodeJS.ProcessEnv;
}

export const isLoopback = (host: string) =>
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);

/** Throws unless development sign-in is confined to this machine. */
const isProduction = (env: NodeJS.ProcessEnv) =>
  env.NODE_ENV?.trim().toLowerCase() === 'production';

export function checkDev(c: Pick<Config, 'dev' | 'host' | 'origin' | 'env'>) {
  if (!c.dev) return;
  if (isProduction(c.env)) throw new Error('ZOLVERY_DEV cannot be set in production');
  const origin = new URL(c.origin);
  if (origin.protocol !== 'http:' || !isLoopback(origin.hostname))
    throw new Error('ZOLVERY_DEV needs an http ORIGIN on localhost');
  if (!isLoopback(c.host)) throw new Error('ZOLVERY_DEV needs HOST on localhost');
  if (Object.keys(c.env).some((k) => k.startsWith('COGNITO_') && c.env[k]))
    throw new Error('ZOLVERY_DEV cannot be combined with COGNITO_ settings');
  if (c.env.TRUSTED_PROXIES?.trim())
    throw new Error('ZOLVERY_DEV cannot be combined with TRUSTED_PROXIES');
}

/** The folder holding the database and stored files. */
export const dataDirOf = (env: NodeJS.ProcessEnv) => resolve(env.DATA_DIR ?? '.data');

export function loadConfig(env: NodeJS.ProcessEnv = process.env, distDir = 'dist'): Config {
  const port = Number(env.PORT ?? 3700);
  const dev = env.ZOLVERY_DEV === '1';
  const config: Config = {
    port,
    host: env.HOST ?? (dev ? '127.0.0.1' : '0.0.0.0'),
    dataDir: dataDirOf(env),
    distDir: resolve(distDir),
    origin: new URL(env.ORIGIN ?? `http://localhost:${port}`).origin,
    frameOrigin: env.FRAME_ORIGIN ? new URL(env.FRAME_ORIGIN).origin : null,
    trusted: trustedProxies(env.TRUSTED_PROXIES),
    dev,
    env,
  };
  checkDev(config);
  if (config.frameOrigin) {
    const [app, frames] = [new URL(config.origin), new URL(config.frameOrigin)];
    if (!/^https?:$/.test(frames.protocol))
      throw new Error('FRAME_ORIGIN must be an http(s) origin');
    // The server tells the two apart by host name alone.
    if (frames.host === app.host)
      throw new Error('FRAME_ORIGIN needs a host of its own, apart from ORIGIN');
    if (app.protocol === 'https:' && frames.protocol !== 'https:')
      throw new Error('FRAME_ORIGIN must use https when ORIGIN does');
  }
  if (isProduction(env) && !env.ORIGIN)
    throw new Error('Set ORIGIN to the public address of the app');
  return config;
}

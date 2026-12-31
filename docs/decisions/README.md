# Architecture decisions

Lasting decisions in MADR-lite form. To change course, add a new record that supersedes the old one.

| ADR                                               | Title                                                                 | Status   |
| ------------------------------------------------- | --------------------------------------------------------------------- | -------- |
| [0001](0001-one-game-model.md)                    | One game model with executable rules                                  | accepted |
| [0002](0002-deterministic-sandbox.md)             | A generic deterministic sandbox for rules                             | accepted |
| [0003](0003-isolated-frame.md)                    | Game views in an isolated, immutable frame                            | accepted |
| [0004](0004-small-server.md)                      | One small Node server with SQLite                                     | accepted |
| [0005](0005-invite-only-makers.md)                | Invite-only makers and capped AI help                                 | accepted |
| [0006](0006-optional-daily-and-time-ties.md)      | Optional daily matches and time as a tiebreak                         | accepted |
| [0007](0007-accounts.md)                          | A dedicated Cognito pool and server-held sessions                     | accepted |
| [0008](0008-shell-slots-and-embeds.md)            | Shell slots, modes, and embeds                                        | accepted |
| [0009](0009-server-run-matches.md)                | Leaderboards come only from server-run matches                        | accepted |
| [0010](0010-editor-and-publishing.md)             | Server-side compiling and immutable versions                          | accepted |
| [0011](0011-offline-app-and-android.md)           | Offline app and an Android wrapper                                    | accepted |
| [0012](0012-online-tables.md)                     | Online tables over shared matches                                     | accepted |
| [0013](0013-container-hosting.md)                 | One hardened container behind a shared proxy                          | accepted |
| [0014](0014-voting-rounds-and-entries.md)         | Voting rounds, examples, and structured entries                       | accepted |
| [0015](0015-realtime-replays.md)                  | Real-time games verified by replay                                    | accepted |
| [0016](0016-ai-budget-and-moderation.md)          | Reserved AI spending and reversible moderation                        | accepted |
| [0017](0017-per-client-limits.md)                 | Per-client limits and opaque rule failures                            | accepted |
| [0018](0018-metered-builtins-and-abuse-limits.md) | Metered builtins, forfeits on blocking, and per-maker AI shares       | accepted |
| [0019](0019-replace-the-apex-directly.md)         | Replace the previous site on zolvery.com directly                     | accepted |
| [0020](0020-aprovan-operates-hosting.md)          | Aprovan operates hosting                                              | accepted |
| [0021](0021-terms-before-sharing.md)              | Terms accepted before sharing                                         | accepted |
| [0022](0022-deletions-that-finish.md)             | Deletions that finish after interruptions and restores                | accepted |
| [0023](0023-shared-game-kit.md)                   | Shared cards, grids, and bot search                                   | accepted |
| [0024](0024-simultaneous-moves.md)                | Simultaneous moves on the server                                      | accepted |
| [0025](0025-shared-rules-sandbox.md)              | Shared packages as vendored tarballs, starting with the rules sandbox | accepted |
| [0026](0026-puzzle-kit.md)                        | Shared pieces for typed puzzles                                       | accepted |
| [0027](0027-shared-frame-and-frame-origin.md)     | Patchwork's frame and offline games on a frame origin                 | accepted |
| [0028](0028-dice-and-race-games.md)               | Shared dice and race turns                                            | accepted |
| [0029](0029-direct-play-at-casual-tables.md)      | Direct play at casual tables                                          | accepted |
| [0030](0030-archive-of-daily-games.md)            | Unranked replays of past daily games                                  | accepted |
| [0031](0031-online-only-games.md)                 | Games played only at online tables                                    | accepted |
| [0032](0032-setup-before-a-game.md)               | A setup screen before a game                                          | accepted |
| [0033](0033-card-table-kit.md)                    | A shared card table                                                   | accepted |
| [0034](0034-usage-ranking-and-ratings.md)         | Usage ranking and thumbs ratings                                      | accepted |
| [0035](0035-generated-dailies.md)                 | Generated daily content for official games                            | accepted |
| [0036](0036-guests-at-casual-tables.md)           | Guests at casual tables                                               | accepted |
| [0037](0037-one-shot-games.md)                    | Shared pieces and a guide for one-shot games                          | accepted |
| [0038](0038-private-games-and-review.md)          | Private games and review before listing                               | accepted |
| [0039](0039-game-discovery.md)                    | Game discovery                                                        | accepted |
| [0040](0040-motion-and-automatic-steps.md)        | Shared motion and automatic steps                                     | accepted |
| [0041](0041-game-feedback.md)                     | Feedback with a screenshot                                            | accepted |
| [0042](0042-hex-boards-and-jumps.md)              | Shared hex boards and jump moves                                      | accepted |
| [0043](0043-fill-in-puzzles.md)                   | Shared rules and controls for fill-in puzzles                         | accepted |
| [0044](0044-tiles-and-sets.md)                    | Tiles and hands of sets and a pair                                    | accepted |
| [0045](0045-step-puzzles.md)                      | Shared rules for step-by-step puzzles                                 | accepted |
| [0046](0046-server-hosted-games.md)               | Games whose table matches stay on the server                          | accepted |
| [0047](0047-puzzle-toolbar.md)                    | One light toolbar for puzzles                                         | accepted |
| [0048](0048-deterministic-physics.md)             | Deterministic physics for turn-based games                            | accepted |
| [0049](0049-hidden-role-games.md)                 | Shared pieces for hidden-role games                                   | accepted |
| [0050](0050-unhurried-tables.md)                  | Unhurried tables and a tables service                                 | accepted |
| [0051](0051-link-previews.md)                     | Link previews drawn from the spectator's view                         | accepted |
| [0052](0052-guests-host-tables.md)                | Guests host unhurried tables                                          | accepted |
| [0053](0053-sharing-through-a-host.md)            | Sharing goes through one host                                         | accepted |
| [0054](0054-turn-notifications.md)                | Turn notifications belong to a session                                | accepted |
| [0055](0055-games-fill-the-screen.md)             | Games fill the screen                                                 | accepted |
| [0056](0056-simpler-hidden-role-views.md)         | One prompt and a private panel in hidden-role views                   | accepted |
| [0057](0057-favorite-games.md)                    | Private favorites for every player                                    | accepted |
| [0059](0059-ios-prototype.md)                     | Web app first on iOS, with a native prototype                         | accepted |
| [0060](0060-paid-plans.md)                        | Paid plans behind a flag                                              | accepted |
| [0061](0061-archive-series.md)                    | The archive as a series of entries                                    | accepted |
| [0062](0062-archive-backfill.md)                  | Adding past days to the archive                                       | accepted |
| [0063](0063-specific-tags.md)                     | Specific tags with pages of their own                                 | accepted |
| [0064](0064-browse-home.md)                       | A home page built around categories                                   | accepted |
| [0065](0065-device-run-matches.md)                | Casual matches run on players' devices                                | accepted |
| [0066](0066-chat-invitations.md)                  | Invitations that start the game                                       | accepted |
| [0067](0067-android-test-builds.md)               | Signed Android test builds from CI                                    | accepted |
| [0068](0068-release-flags.md)                     | Release flags managed in PostHog                                      | accepted |
| [0069](0069-realtime-multiplayer.md)              | Real-time matches for several players                                 | accepted |
| [0070](0070-ai-game-building.md)                  | AI game building with credits                                         | accepted |
| [0071](0071-fewer-accent-colors.md)               | Fewer accent colors in games                                          | accepted |
| [0072](0072-summaries-and-short-links.md)         | Game summaries in previews and short share links                      | accepted |
| [0073](0073-game-size-and-data.md)                | A size limit for games and data loaded on demand                      | accepted |
| [0074](0074-rules-before-first-play.md)           | Rules before the first match                                          | accepted |
| [0075](0075-unlisting-games.md)                   | Moderators unlist and relist any game                                 | accepted |
| [0076](0076-one-dialog-for-the-top-bar.md)        | One dialog for the top bar                                            | accepted |
| [0077](0077-reviewed-puzzle-supply.md)            | Reviewed batches of daily puzzles                                     | accepted |
| [0078](0078-steady-layouts-and-paced-turns.md)    | Steady layouts and paced turns                                        | accepted |
| [0079](0079-shared-fact-bank.md)                  | A shared fact bank for trivia                                         | accepted |
| [0080](0080-icons-in-their-own-step.md)           | Game icons drawn in their own step                                    | accepted |
| [0081](0081-profile-pictures.md)                  | Profile pictures rebuilt as small PNGs                                | accepted |
| [0082](0082-tilt-gestures.md)                     | Tilt gestures read by the host                                        | accepted |
| [0083](0083-moderation-areas.md)                  | Moderation split into areas                                           | accepted |
| [0084](0084-party-kit.md)                         | Shared pieces for in-person party games                               | accepted |
| [0085](0085-sketch-pad.md)                        | A shared sketch pad and compact drawings                              | accepted |
| [0086](0086-answers-written-together.md)          | Answers written together at online tables                             | accepted |
| [0087](0087-stored-files-in-s3.md)                | Stored files in S3 or on disk                                         | accepted |
| [0088](0088-async-store.md)                       | An async store over SQLite and Aurora DSQL                            | accepted |
| [0089](0089-team-sports-kit.md)                   | Shared pieces for real-time team sports                               | accepted |
| [0090](0090-layout-defaults.md)                   | Layout and type defaults for every board                              | accepted |
| [0091](0091-names-once.md)                        | Player names shown once                                               | accepted |
| [0092](0092-capped-public-content.md)             | Capped public content and private puzzle supply                       | accepted |
| [0093](0093-icon-addresses.md)                    | Icon addresses named by their contents                                | accepted |
| [0094](0094-described-settings.md)                | Settings that explain themselves                                      | accepted |
| [0095](0095-after-a-match.md)                     | The end of a match                                                    | accepted |
| [0096](0096-top-five-places.md)                   | Celebrating and sharing a top five place                              | accepted |
| [0097](0097-table-lobby.md)                       | A lobby built around seats                                            | accepted |
| [0098](0098-teams.md)                             | Teams chosen before a match                                           | accepted |

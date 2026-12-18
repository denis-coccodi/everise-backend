# EveriseDb collections

Every collection of the `docs` table, its fields (besides `id`, `createdAt`, `updatedAt`), and where it's defined. Fields a service filters on are indexed (`INDEXED` in `src/db/sql-schema.ts`).

| Collection | Fields (besides id/createdAt/updatedAt) | Defined in |
| --- | --- | --- |
| `users` | email, username, characterName? and server? (the member's character in the game and its world, both or neither; the site calls them "Avar Kriss (Odin)" then), passwordHash? (unset: signs in only through a provider), googleId?, discordId? (the provider accounts tied to it), bio?, image?, darkMode? (unset: dark), role? (`staging-tester`; unset: user; admins come from `ADMIN_EMAILS`, never stored), emailConfirmed? (false until a password sign-up opens its link; unset: confirmed), pendingEmail? (a new address waiting for its link), sessionVersion? (in every token; raised when the password changes or the member signs out everywhere, which ends older sessions; unset: 0) | `src/users/user-model.ts` (`UserDoc`) |
| `follows` | followerId → users, followeeId → users | `src/profiles/profiles-service.ts` |
| `articles` | authorId → users (or `character:<id>` for a Waking Sands character's post: Tataru's, of guests' roulette results), slug? (only on posts from before ids were in links, so their old links still work), title, description, body, tags[], favoritedBy[] → users, media? (up to 4 attachments: image, gif or YouTube video; unset on posts from before, whose media is in the body), roulette? (a roulette result card), partyFinder? (a shared Party Finder listing as it was: dataCentre, icons, listing) | `src/articles/article-model.ts` (`ArticleDoc`) |
| `comments` | articleId → articles, authorId → users, body, media? (one attachment) | `src/articles/article-model.ts` (`CommentDoc`) |
| `media` | userId → users, contentType, width, height, size (bytes; the file is in R2 at `media/<id>`, ≤ 1 MB; older uploads have `data` instead until first read), uploadedAt (ms, the daily limit), attached? (false until a post or comment uses it; swept a day later) | `src/media/media-service.ts` (`MediaDoc`) |
| `emailConfirmations` | userId → users, email (the address the link went to), tokenHash (SHA-256), expiresAt, lastSentAt, sendsToday, dayStartedAt (one per account; deleted when opened) | `src/users/email-confirmation.ts` (`ConfirmationDoc`) |
| `passwordResets` | userId → users, codeHash (SHA-256 of the 8-letter code, which alone finds the account), expiresAt (15 minutes), lastSentAt, sendsToday, dayStartedAt (one per account; deleted when used) | `src/users/password-reset.ts` (`PasswordResetDoc`) |
| `signInFailures` | count, windowStartedAt (ms) (id: SHA-256 of the lowercased email address, so no address is stored; wrong passwords at sign-in within 15 minutes; deleted on a right one) | `src/users/sign-in-limit.ts` (`SignInFailuresDoc`) |
| `postLimits` | lastPostAt?, or windowStart? and count? (id: `user-<id>`, `guest-<hashed address>`, `guests`); until (id: `pf-post-<id>`, `pf-discord-<id>`, `post-discord-<id>`, `event-discord-<id>`, `venue-discord-<id>`: when a member may share a listing, post, event or venue again) | `src/roulette-posts/roulette-posts-service.ts`, `src/party-finder-shares/party-finder-shares-service.ts`, `src/articles/article-shares-service.ts`, `src/events/event-shares-service.ts`, `src/venues/venue-shares-service.ts` |
| `profileImages` | userId → users (or `character:<id>` for a Waking Sands character's picture), contentType, size (bytes; the file is in R2 at `profile-images/<id>`, ≤ 300 KB; older pictures have `data` instead until first read); `users.image` holds its URL | `src/users/profile-images-service.ts` (`ProfileImageDoc`) |
| `characters` | title?, persona?, bio? (their profile's), image? (an uploaded picture's URL; the file is a `profileImages` document owned by `character:<id>`) (id: the character's id, e.g. `barnaby`; unset fields keep the default from `src/waking-sands/cast/`) | `src/waking-sands/sands-model.ts` (`CharacterDoc`) |
| `sandsLines` | at (ms, strictly increasing), from (`member`, `note` or a character id), name, image?, userId? → users (a member's line), text (the room's last day, at most 200; older ones deleted on write) | `src/waking-sands/sands-model.ts` (`LineDoc`) |
| `sandsRoom` | present[] (character ids), busyUntil (ms; a round of answers is running) (one document, id `room`) | `src/waking-sands/sands-model.ts` (`RoomDoc`) |
| `siteStorage` | bytes (id: `uploads`; everyone's uploads in R2, against `UPLOAD_STORAGE_MB`) | `src/files/upload-storage.ts` |
| `notifications` | userId → users (who it is for), type (`favorite`, `comment` or `follow`), actorId → users and actor {id, username, image} (who did it, as they were then), articleId? → articles and articleTitle?, commentId? → comments and commentExcerpt?, at (ms), seen, read (id: `favorite:<article>:<member>`, `follow:<followee>:<follower>` or `comment:<comment>`: one per thing that happened; undoing it deletes it; the site's own, without actor: `pf-ended:<share>` with partyFinder {listingId, dataCentre, title}, `role:<member>:<ms>` with role, `market-alert:<alert>:<ms>` with marketAlert {alertId, item {id, name, icon}, price, quantity, world, maxPrice}) | `src/notifications/notification-model.ts` (`NotificationDoc`) |
| `sharedListings` | listingId, dataCentre, title, sharerId → users, sharerName, articleId? → articles (shared as a post), discord (shared in the Discord too, or only) (watched by the cron trigger until the listing is off its board, then deleted; older shares may still hold an unused expiresAt) | `src/party-finder-shares/shared-listing-model.ts` (`SharedListingDoc`) |
| `relayedPosts` | channel (`weekly` or `hunts`), kind (`fashion-report`, `island-sanctuary`, `hunt`), dataCentre? (a hunt train's, from its source server), postedAt, startsAt? (a hunt train's start: the time in its text, or postedAt), message (the Discord message as it was sent: content, embeds, attachments; pictures from Discord's file server copied to R2 at `relays/<file>`) (id: Discord's message id; no history: only the latest Fashion Report and Island Sanctuary season, and per data centre the hunt trains to come, running (2 hours) and the last started; deleted when deleted in Discord) | `src/relays/relay-model.ts` (`RelayedPostDoc`) |
| `relayCursors` | lastId (the newest Discord message looked at in the channel) (id: `weekly` or `hunts`) | `src/relays/relay-model.ts` (`RelayCursorDoc`) |
| `marketAlerts` | userId → users, item {id, name, icon, canBeHq} (as XIVAPI had it), maxPrice (gil per unit), quality (`all`, `nq`, `hq`), places [{type: `region` / `data-centre` / `world`, name}], email, paused (went off; waits for the price to rise above maxPrice), lastHit? {price, world, quantity, at} (at most 5 a member; deleted with the member) | `src/market/market-alert-model.ts` (`MarketAlertDoc`) |
| `marketAlertSlots` | ids[] → marketAlerts (id: the member's; at most 5, taken before an alert is written) | `src/market/market-alert-model.ts` (`AlertSlotsDoc`) |
| `marketAlertChecks` | until (id: `lease`: the check running, ms; 0 when none); groups {`<Universalis place>|<quality>`: {at (ms), items {<item id>: {price, world, quantity} or null}}} (id: `prices`: the cheapest listings read last; places no alert looks in are dropped) | `src/market/market-alert-model.ts` (`AlertPricesDoc`), `src/market/market-alert-checks.ts` |
| `chatUsage` | neurons, members ({users.id or `guests`: Neurons}) (id: the UTC day, `YYYY-MM-DD`; the Waking Sands daily limits) | `src/waking-sands/sands-model.ts` (`UsageDoc`) |

Tags and favorites have no collection of their own; they are arrays on articles.

Verify this table against the `*Doc` interfaces and `this.db.create(...)` calls before relying on it.

## Cached game data

The FFXIV data from XIVAPI (`src/duties`). Every refresh (`POST /api/duties/refresh`) replaces it, so it can be rebuilt at any time.

| Collection | Fields (besides id/createdAt/updatedAt) | Defined in |
| --- | --- | --- |
| `dutyGroups` | a duty group (`DutyGroup`: its duties, their levels, types and images), one document each | `src/duties/duties-service.ts` (`DutyGroupDoc`) |
| `dutyRoulettes` | roulettes[], icon (one document) | `src/duties/duties-service.ts` (`RoulettesDoc`) |
| `jobs` | jobs[] (the combat jobs), jobIcons[] (`{name, icon, group}` for every class and job of the four disciplines, crafters and gatherers too; missing before the refresh that first kept them) (one document) | `src/duties/duties-service.ts` (`JobsDoc`) |
| `dutyFights` | fights ({game territory id: `extreme`, `savage` or `ultimate`}, for the fight planner), latestExpansion (the newest ExVersion name, "Dawntrail") (one document) | `src/duties/duties-service.ts` (`FightsDoc`) |
| `dutyRefreshes` | dataVersion, fetchedAt, dutyCount, rouletteCount, jobCount (one per refresh) | `src/duties/duties-service.ts` (`RefreshDoc`) |
| `gameImages` | contentType (id: the game's icon id; the bytes are in R2 at `game-images/<id>`; images stored before have `data` instead, until first read) | `src/duties/images-service.ts` (`ImageDoc`) |
| `gameImageDownloads` | images[], pending[], failed[] (the current refresh's downloads); and the document `index`: ids[] of every stored image | `src/duties/images-service.ts` (`DownloadsDoc`, `IndexDoc`) |

## Cached FFLogs data

The fight planner's FFLogs reads (`src/planner`). Rebuilt from FFLogs whenever missing.

| Collection | Fields (besides id/createdAt/updatedAt) | Defined in |
| --- | --- | --- |
| `plannerCatalog` | json (the whole `ActionCatalog` as JSON text, sent as is) (one document, id `catalog`; built again by `POST /api/planner/catalog/refresh`) | `src/planner/catalog/catalog-service.ts` (`CatalogDoc`) |
| `fflogsReports` | report (the `LoggedReport`: title, times, players, every boss pull with its game territory and FFLogs difficulty; sorted into Extreme/Savage/Ultimate when answered), fetchedAt (ms) (id: the FFLogs report code, `a:` first for anonymous ones; read again after 2 minutes unless it ended an hour before it was read) | `src/planner/reports-service.ts` (`StoredReport`) |
| `plannerScripts` | zone, title, mechanics (`ScriptMechanic`: at in ms on cactbot's clock, name, ability ids, phase, block, enrage), enrageIds, ignoredIds, source (`{commit, path}` in cactbot's repository), readAt (id: the game zone, as a string; replaced when the cactbot sync reads its file again) | `src/planner/scripts/scripts-service.ts` (`ScriptDoc` in `script-model.ts`) |
| `plannerScriptsSync` | commit (cactbot's, last listed), etag, checkedAt (ms), files (path → GitHub blob sha as kept), pending (`{path, sha, attempts}` still to read), until (the lease, ms) (one document, id `cactbot`) | `src/planner/scripts/scripts-sync.ts` (`SyncDoc`) |
| `fflogsClears` | clears (up to four `{code, pullId}` of FFLogs' ranked kills, most recent first), fetchedAt (ms) (id: `<encounter>:<difficulty>`, FFLogs' numbers; asked again after a week) | `src/planner/clears-service.ts` (`StoredClears`) |
| `lodestoneCharacters` | character (the `LodestoneCharacter` the Lodestone showed: id, name, world, portrait, race, jobs…, or null where it has no such character), fetchedAt (ms) (id: `<name>@<world>`, lower case; asked again after a day, a missing one after an hour) | `src/lodestone/lodestone-service.ts` (`StoredLodestoneCharacter` in `lodestone-model.ts`) |

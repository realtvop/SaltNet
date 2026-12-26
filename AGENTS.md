# Repository Guidelines

## Keeping This Guide Current

Treat `AGENTS.md` as living project documentation. Whenever a change adds, removes, renames, or reorganizes modules, commands, tests, deployment paths, architecture boundaries, or contribution requirements, update this guide in the same commit or pull request. Review referenced paths and commands before merging so the file remains a reliable quick index to the current codebase.

## Project Structure & Module Organization

SaltNet is a four-package pnpm workspace:

- The root package is the Vue 3/Vite PWA. `src/main.ts` bootstraps Vue, Pinia, MDUI, and the router; `src/App.vue` is the application shell.
- `src/pages/` contains route-level views. Route declarations and browser-history behavior live in `src/components/app/router.ts`.
- `src/stores/` owns global Pinia state, currently including router layout, dialog-history coordination, and `gameServer.ts`: whose server's chart data the app shows (the main user's, or one picked in the top app bar for this session only; the picker is shown on the B50 and songs pages only, and those of another user show that user's server without letting it change).
- `src/components/data/` contains domain logic: `music/` for the loaded chart metadata (the downloaded SaltMeta document in IndexedDB, one converted list per server built on demand, and the converted list of the last server cached for startup; `getMusicInfoAsync()` follows the server in use, while collections, areas and Diving Fish always ask for `"cn"`), `chart/` for score/rating UI and calculations (`chart/chartPosition.ts` only reads the songs page's old position cache), `kaleidxscope/` for the songs-page overview component backed by the shared `ScoreSection` (its gate data lives in `shared/core/kaleidxscope/`), `user/` for profiles (`BindUserDialog.vue` asks for the server of a new user, CN by default, and never lets it change; only CN users have account bindings), updates, backups, rating history, the IndexedDB-backed per-chart score event history, the main user's profile card (`ProfileCard.vue`: the equipped plate behind the icon, rating, name, and title across all widths; `src/pages/users.vue` renders the equipped frame full-width at the top of the page, scrolling with the page, fading into `--mdui-color-surface`, and fixed at 210px (two user cards tall), placing the clickable `ProfileCard.vue` nameplate in the top-left and the action buttons in the top-right on wide screens or overlaid at the top-right corner of the nameplate on narrow screens (keeping the action buttons horizontally aligned with the other user cards across all widths), with the nameplate keeping its 720:116 ratio on wide screens; random equipped collections are drawn once per app launch; other users' cards show the name with the rating on the line below, shown by `src/pages/users.vue` only for the first user and only when `getProfileCardData` and the LXNS title list have every piece), `collection/` for the IndexedDB cache and Vue arrays around the shared LXNS collection mapping, shared collection visuals, combined requirement/progress display, collection dialogs, the compact card (`CollectionCompactCard.vue`) shared by ChartInfo's related collections and the area rewards, and the reactive wrapper (`relatedCollections.ts`) around the shared reverse-association index used by ChartInfo, and `map/` for the collections page's area (地图) tab: `index.ts` loads `shared/core/map/maps.json` on first use as its own chunk and names rewards (LXNS names for titles, plates, frames and icons, song titles from the loaded SaltMeta list, otherwise the data-table name), and resolves each reward's picture and collection, `MapProgressList.vue` is the tab, `MapInfo.vue` the detail dialog with a card per reward, `MapDistanceBar.vue` its bar with each reward marked at its real distance, and `MapBanner.vue` the area banner from the collection image host (`map/<area ID>.png`, extracted by `src/components/data/collection/scripts/extractMapImages.py <A000> <output folder>`; an area without one shows none).
- `extension/` reads scores on the official NET website (international server) and hands them to SaltNet: `src/reader.ts` is the panel, shared by the browser extension (`src/content.ts`, built into `extension/dist` by `pnpm build:extension`, `--local` for the dev server) and the bookmark script (`src/bookmark.ts`, which `bundle.ts` serves and emits as `/net-sync.js` through `vite.config.ts`). See `extension/README.md`.
- `src/components/integrations/net/` receives those scores: `session.ts` holds the dialog state and takes a payload from the page that opened this one (`?net_import`, checked by origin), from the clipboard, or from `net-relay` when `VITE_NET_RELAY_URL` is set, and `NetImportDialog.vue` previews it and writes it to a user of that server (a sign-in for the user being updated is written without the preview). `credentials.ts` keeps the SEGA IDs typed in `BindUserDialog.vue` by user uid, in plain text, in their own IndexedDB entry: never put them in the user object, which is synced and exported. `App.vue` forgets those of removed users. `signIn.ts` updates a user with a saved SEGA ID directly. Updating a user who is not on the CN server tries the SEGA ID, then maishift, and otherwise opens this dialog.
- `src/components/integrations/maishift/` updates a user outside the CN server from their public maishift profile (`user.maishift.handle`, typed in `BindUserDialog.vue`), straight from the browser. It needs `VITE_MAISHIFT_API_KEY` at build time, which must never be committed; without it nothing about maishift is shown. The update time is when the player last synced to maishift, and scores older than the stored ones are refused.
- `src/components/integrations/` contains external-service adapters for Diving Fish, LXNS, Nearcade, SaltNet, and asset loading. Keep service-specific API types and token logic inside the relevant folder.
  SaltNet's `postAPI` and `postAPIJSON` are web wrappers around the shared client that turn its
  `SaltNetError` back into a plain `Error` with the same message.
- `shared/core/` holds platform-neutral domain logic shared by the web app and the CLI. It must not
  depend on Vue, MDUI, localForage, `import.meta.env`, the DOM, or anything under `src/`; its own
  imports are relative, and web code imports it through the `@core/*` alias. `pnpm check` type-checks
  it with `shared/core/tsconfig.json` (no DOM or Node types) and the `saltnet/shared-core-boundary`
  block in `eslint.config.js` rejects framework imports. See `shared/core/README.md`. Current
  contents:
    - `mai/`: rank, combo and sync enums.
    - `music/`: types, SaltMeta conversion and fetching, cached-data restoration, `MusicSort` order,
      (`music/saltmeta.ts`: the catalog adds the DX offset to banquet ids too, so use
      `getCatalogMusicId` to look up a song by its game id, `getGameMusicId` for the way back, and
      `getSaltNetMusicIdForChartType` only for stored score keys),
      and the precomputed simplified/traditional, pinyin and romaji search index (`music/search.ts`; `createMusicSearchVariants` also reports which of the three a normalized text was reached by, and `createMusicSearchIndex` is built from it). `music/duplicates.ts` folds the banquet songs that upstream lists twice into one entry (only the CLI asks for it; the web app keeps both) and `music/fetch.ts` offers the SaltMeta download and the conversion separately as well as together. A list is built for one server (`cn`, `intl` or `jp`; CN by default): its songs, version names, levels and constants, with the newest two versions counted as new. `withServers` also keeps what every server says about each chart.
    - `config.ts` and `http.ts`: `CoreConfig` and the injectable `FetchLike`.
    - `chart/`: difficulty (`getChartConstantLabel` shows a banquet chart's level, as it has no real
      constant), chart identity, recent-change ordering, chart position calculation
      (`chart/position.ts`), score lookup
      (`chart/scoreLookup.ts`: finding a chart's score in the per-chart score map and turning it into a
      chart score, rated by the given chart's constant instead of the synced rating when a chart is passed), DX score stars (`chart/dxScore.ts`), the judgements behind an
      achievement (`chart/judgement.ts`: the closest score the chart can really give, then every Break
      combination and every combination of the other notes (Tap and Touch merged) for it as lazy generators, natural ones
      first; used by the 判定分布 tab of the 容错计算 dialog) and the rating calculation (`chart/rating/`).
    - `course/`: dan-course definitions and ordered chart matching.
    - `kaleidxscope/`: CN gate conditions, life calendars, draw pools.
    - `collection/`: collection types, LXNS data mapping and validation, static characters and
      partners, collection ownership (`collection/ownership.ts`), scored collection charts
      (`collection/progress.ts`), version-plate requirement/progress evaluation, and the
      music-to-collection reverse index builder, and the collections page's text search
      (`collection/search.ts`: names match by text, pinyin and romaji with the song search index,
      cached by name; descriptions and other texts by their normalized text only; the 地图 tab
      searches area and reward names with it too). The characters in `additionalCollections.json`
      are generated from the game's data tables by
      `src/components/data/collection/scripts/genAdditionalCollections.py <StreamingAssets/A000>`
      (disabled characters are skipped); the partners in `static.ts` are edited by hand. CLI
      tests derive their collection counts from these lists, so a data update needs no test edits.
    - `map/`: areas (地图). `maps.json` is generated from the game's data tables by
      `src/components/data/collection/scripts/genMaps.py <A000> [<option folder> ...]` (later
      folders replace earlier ones; areas already in the file that no folder has are kept and
      listed). `type.ts` has the area and reward types; `progress.ts` turns a user's `data.maps`
      (the backend's `maps`, distances in meters; a game sync whose response has no `maps` keeps
      the stored ones) into per-area progress and groups areas by CN version (`groupMaps`, names from
      `getMapVersionName`: the island, with PRiSM PLUS's 55xxxx areas apart as 舞萌DX 2026): with user
      area data only the started ones (with distance or a clear, locked or not: the client locks
      collab areas whose event is closed; unstarted and unknown ones are left out), filtered by state; without it every area, with no progress. It
      also searches area and reward names, places distances to scale (`getMapDistancePercent`)
      and formats distances in km.
    - `user/`: `inGame.ts` (in-game user types, including `UserMap`), `type.ts` (the stored user profile, detailed score
      map, favorites and their helpers), `gameBackup.ts` (building the in-game format backup: music
      detail, items, characters), `profileCard.ts` (the profile card's data, or null when a piece is missing; collections equipped as random are drawn from the owned items or favorites with a seed from the user and their last sync time), `ratingHistory.ts` (normalizing and appending rating
      history; `normalizeRatingHistory` takes an optional clock), `backup.ts` (the user data backup file: building a v1 backup and reading v0 and v1
      backups, including their score history; a Diving Fish OAuth authorization is never written or
      read, because its refresh token rotates), `migrateData.ts` (migrating and timestamping updated
      score records and B50 lists, and supplementing record data) and `scoreHistory/`: the score
      history types (`type.ts`), detecting score changes between two score maps (`candidates.ts`),
      building a batch's events (`batch.ts`), the play-count estimate (`estimate.ts`), the display
      helpers (`presentation.ts`) and `userIdentity.ts` (stable user UIDs and detecting a changed
      account identity).
    - `query/`: the songs-page query helpers in `songs.ts` (ordering, category filtering, position
      indexes, grouping and statistics as pure functions), which re-exports the web search in
      `search.ts`: existing matches ranked by exact ID, whole title/alias, name prefix, name
      substring, name pinyin/romaji, artist, charter, then score/status. Equal relevance preserves
      incoming order; transliteration is cached per metadata object and refreshed when text changes.
      `advancedSearch.ts` combines field filters with ordinary search on the selected scope.
      The ALL tab offers all grades via `ALL_GRADES`. B50 and gain use the full player data.
      `level.ts` and `scoreCondition.ts` share level ranges and minimum score thresholds with
      CLI refs, which add command-specific validation errors.
      `b50.ts` holds the B50 page's query helpers (the record selection for the B50 modes, sorting,
      rating sums and `getB50Gain`, the rise of the normal B50 total if one chart reached a rating:
      its whole rating when its section is not full, which the chart info dialog does not take into
      account; `rerate` rates every record by the chart data in use, which the web app asks for and
      the CLI does not), and `chartInfo.ts` holds the chart info dialog's rating calculations (the rating stage
      table and its display modes, and the user's B50 floor the gains are shown against).
    - `fixtures/`: a trimmed real SaltMeta document with a helper that converts it, used as fixed
      test data by every package, plus a trimmed copy of the four LXNS collection lists (`lxns.ts`)
      and a made-up web user backup (`web-backup-v1.json`: two users, fake tokens, four score
      events) that the CLI backup round-trip test (`cli/tests/commands/backupFixture.test.ts`) reads.
    - `integrations/`: `diving-fish/type.ts`, `diving-fish/client.ts` (the player query, the
      records by Import-Token or OAuth access token, the upload by Import-Token, and the B50 built
      from records, with the base URL from `CoreConfig` and an injected `fetch`),
      `diving-fish/oauth.ts` (Diving Fish account authorization through the OAuth device flow for a
      public client: starting a pairing, polling, refreshing and revoking through an injected
      transport, because the authorization server sends no CORS headers and the web app relays it
      through the SaltNet backend), `diving-fish/convert.ts` (the Diving Fish music
      list and chart score converters), `net/` (the official NET website: page parsing, collecting page by page, reading the stream of `net-relay`, checking a received payload, matching titles to charts, and the messages between the two pages), `maishift/client.ts` (a public maishift profile read into the score shape of `net/`, whose `match.ts` finds the charts), `lxns/type.ts`, the public `lxns/fetchCollection.ts`,
      `lxns/token.ts` (the token endpoint, applying and refreshing an authorization),
      `lxns/oauth.ts` (the storage-free half of the OAuth flow: PKCE, the authorize URL, reading a
      pasted code, checking a stored transaction, exchanging the code and checking the exchanged
      token's expiry),
      `lxns/client.ts` (the player API request and the score converters), and `saltnet/client.ts`
      (the SaltNet backend client with the primary and fallback addresses from `CoreConfig`, an
      injected `fetch` and typed errors).
    - `sync/`: score syncing from the game, LXNS and Diving Fish moved out of the update worker:
      source choice (game, LXNS, Diving Fish OAuth, Import-Token, then the public username), fetching,
      merging with existing scores, applying a sync update to a user (`apply.ts`), working out the
      ratings, B50 and total of an update from its full records and the catalog instead of taking the
      source's (`rerate.ts`, called by the web app and the CLI before an update is applied; an update
      without full records, or one whose B50 may hold a chart the catalog lacks, is left as it came;
      NET and maishift imports do the same in `net/match.ts`), progress through
      a `report` callback, network calls and uploads from the caller. A sync never refreshes a Diving
      Fish token: the caller refreshes it first, so a sync cannot replay a rotated refresh token.
      A game sync response's optional `maps`, `favorites`, `favoriteMusics` and equipped ids in `info` (`iconId`, `nameplateId`, `trophyId`, `frameId`, `partnerId`; a fast update answers with an empty `info`) keep the stored value when absent or null, and item kinds missing from `items` are kept from the stored lists. The users page's profile card reads the equipped icon, plate, title and frame (`user/profileCard.ts`); the rest are saved only. `gameBackup.ts` exports only the collection kinds it always had.
    - `util/`: `toHalfWidth`.
- `src/components/rendering/` is the frontend rendering client. Reusable B50 payload, image, font, and download-filename logic lives in `shared/rendering/` and is consumed by both packages.
- `pnpm build` ends with `script/generateBuildInfo.cjs`, which writes `dist/latest.json`:
  `buildTime` (the last substantive web-code commit, shown on the about page), `contentHash`,
  `assets` (kept for older workers) and `files`, the SHA-256 of every served file except
  `latest.json` and `sw.js`. `contentHash` is one SHA-256 over the paths and hashes of every listed
  file except `index.html`, sorted by code unit so the file system's or locale's order never changes
  it; both values are written into `index.html` (`window.spec`) before it is hashed. Paths in `files`
  use the same order. `src/components/app/checkForUpdate.ts` posts `{action: "update"}` when either
  value differs from the page's, so images, fonts and bundled JSON that do not move `buildTime`
  still update. On install and on that message, `public/sw.js` reads
  `latest.json` itself and downloads only the core files and `/assets/*` whose hash differs from
  the `X-SaltNet-Hash` header of its cached copy. Every download is checked against its hash before
  anything is written, pages are written last, and the previous build's files stay until the next
  update. Success is posted on the `updateFinish` channel, failure on `updateFailed`. The settings
  page's 清除应用缓存 button (`forceUpdate`) adds `force: true`, which downloads and replaces
  every one of those files regardless of hash; image and font caches stay.
- `public/sw.js` serves song covers under their existing SaltMeta cache URLs. On a miss it tries LXNS, then SaltMeta, and only saves a decodable PNG. Concurrent requests for the same cover share a lookup. At most six cover requests run at once. Covers the page reports on screen go first, top to bottom; the rest wait in the order the page first asked for them, and a fallback keeps its cover's place. `src/components/integrations/assets/coverPriority.ts` (started in `src/main.ts`) watches cover images and posts the on-screen list to the worker as `{action: "coverPriority", urls}`. Each request gets 15 seconds from when it leaves the queue. When both sources fail, the worker returns the local placeholder without saving it under the song URL. This also covers browser-side B50 rendering when the worker controls the page. The remote renderer fetches its own images. Icon, plate and frame images (`getCollectionImageURL`) point at LXNS (`assets2.lxns.net/maimai/{icon,plate,frame}/<id>.png`); the worker stores them under their old `collectionimg.maimai.realtvop.top/<kind>/<6-digit id>.png` URLs so existing caches keep serving, runs them through the same six-request queue and on-screen priority as covers, falls back to the old host, and returns a network error instead of the placeholder when both fail. Characters and partners stay on the old host.
- `net-relay/` is a stateless Vercel function that signs in to the official NET website with a SEGA ID and streams its pages back; `src/index.ts` answers requests with web types, `src/session.ts` handles the sign-in and cookies, `src/node.ts` is the Node entry and `build.ts` bundles it for Vercel. It cannot move to Cloudflare Workers, which the website refuses. It imports the page list and stream format from `shared/core/integrations/net/`. Never store or log what players enter. See `net-relay/README.md`; `pnpm check` covers its types, `pnpm test:net-relay` its behavior and `pnpm --filter saltnet-net-relay build` its bundle.
- `sync-worker/` is the self-contained SaltNet Sync Worker (D1). See its AGENTS.md and README.md. Use `pnpm --filter saltnet-sync run check`, `test` and `build` from the workspace. It owns its formatting checks. Keep its standalone pnpm lockfile current alongside the workspace lock. The sync-worker workflow tests the standalone tree and publishes the generated branch from main. Never edit that branch directly. `pnpm sync:deploy` targets real Cloudflare resources.
- `render-service/` is the Cloudflare Worker/Vercel image-rendering package. `src/worker.ts` is the Worker entry, `tests/` contains its Vitest suite, and both root and package-level `api/render/[...path].ts` files adapt the shared HTTP handler for Vercel deployments.
- `cli/` is the `saltnet` command-line tool for agents (package `saltnet-cli`, Node 24.12 or newer). It
  imports core through the same `@core/*` alias as the web app. The design is in
  `docs/spark/2026-11-10-saltnet-cli-design.md`, and `cli/README.md` tells users how to build and
  install it.
    - `src/main.ts` is the entry point (it only connects `runCli` in `src/cli.ts` to the real
      process). `build.mjs` bundles it and the parts of `shared/core` it uses into
      `cli/dist/saltnet.mjs` with esbuild (git-ignored; the `bin` entry points at it), and
      `build.mjs --outfile <path>` writes the bundle to a caller-selected path instead. Defaults for
      the backend, render service and LXNS client are read from the web app's `.env` files at build
      time (`build-defaults.mjs`). A plugin in `build.mjs` puts stand-ins in place of `pinyin-pro`,
      `wanakana` and `opencc-js/t2cn` that load the real module on first use, so a command that
      never searches does not spend its start-up evaluating them.
    - `src/commands/` holds the typed command registry, the pieces the commands share and one file
      per command; the list of commands is in `index.ts`.
        - `registry.ts` is the single source that argument parsing, `--help`, `schema` and `guide`
          are generated from. An `optional-string` option takes the next word as its value only when
          there is one that does not start with `-`. Every command also declares the JSON Schema of
          its `data` as `dataSchema`, put together with the builders of `src/output/schema.ts` from
          the shapes in `src/catalog/schemas.ts`, and `tests/commands/dataSchemas.test.ts` checks
          what each command prints against it with Ajv, a dev dependency of the package, so a field
          that is added, dropped or retyped without updating the schema fails a test.
        - `describe.ts` has the shared machine-readable option, positional, usage and error
          descriptions; `parse.ts` and `values.ts` are the never-throwing parser, and `help.ts`
          renders help. A value that starts with `-` is written `--option=<value>`, which the
          missing-value error and the help's general notes say; `values.ts` reads enum values
          without regard to case or width and range values in full-width digits as half-width
          ones.
        - `schema.ts` (commands, envelopes and public views) and `guide.ts` (the generated Markdown
          guide; `guide --skill` prints the same guide as a Claude Code skill) are the
          self-description commands.
        - `listOptions.ts` has the `--limit`/`--offset`/`--fields` options every list command
          shares, and `confirm.ts` the shared `--yes` option and content-bound destructive-operation
          confirmation.
        - `metadata.ts` has the `useMetadata` helper through which a command gets the catalog
          current; `useStoredMetadata` only makes the stored rows current, for `sql`, and
          `METADATA_ERRORS` is the shared public failure list for both.
        - `userScores.ts` resolves the shared `--user` option and adds score meta and warnings.
        - `search.ts` is the `search` command (default `--limit` 10).
        - `song.ts` and `chart.ts` are the `song` and `chart` commands. Both take `--with related`
          through `withRelated.ts`, which fetches the LXNS collections only when it is given and
          gives each related collection the selected user's `owned` and `progress`, and both take
          `--user`. `chart` always prints the chart info dialog's rating stage table in
          its concise mode as `stages`, empty for a chart without a constant, and `--with` also
          takes `stages` (the full table), `friends` (the dialog's ranking of the local users on
          this chart), `history` (this chart's score events, as `history <chart>` prints them),
          `position` (the chart's place among the charts of its level and its play count) and `all`.
        - `calc.ts` is the `calc` command, the dialog's calculator: the rating and rank for
          `--achievements`, the lowest achievement rate that reaches `--rating`, or the full stage
          table without either. A constant from 1.0 to 15.0 needs no catalog and reads no user,
          while a chart reference is resolved as `chart` resolves it, with `--user`. Every stage
          that `chart` and `calc` print has `gain`, the rise of the selected user's normal B50 total
          if the chart reached that stage, and `calc` with a chart and `--achievements` or
          `--rating` also gives the `gain` of its result. `--achievements` is rounded to the four
          decimal places the game keeps before anything is computed from it.
        - `charts.ts` is the `charts` command. Its filters are `--level`, `--constant`, `--diff`,
          `--version`, `--search`, `--gate`, `--course`, `--plate`, `--collection`, `--fav` (every
          chart of the songs in a local favorite), `--achieved` and `--missing` (each takes one
          minimum rank, `clear`, combo or sync condition; `--missing` also keeps charts without a
          score; next to exactly one `--plate` or `--collection` the condition may be left out, and
          then each chart is judged by that collection's own requirement,
          `checkCollectionChartFinish`), `--recent` (charts whose score has a change time; it also
          makes `recent` the default order) and `--user`. The gate, the course and the favorite are
          resolved before anything is fetched; the collections are fetched only for `--plate` and
          `--collection`. `--sort`, `--asc`, `--desc` and `--group-by` work too, and `--limit` and
          `--offset` apply to each group when grouped; `--stats` counts the whole filtered result,
          or each whole group, before paging. The score filters, orders and groups and `--stats`
          need a user (`requireUserForScores` in `userScores.ts` fails before anything is fetched),
          while a plain `charts` runs without one and prints `score: null`. `--sort gain` orders by
          the rise of the normal B50 total if each chart reached `--target` (a rank or an
          achievement rate from 0 to 101, default `sss+`), adds `gain` to every row and needs a user
          too.
        - `b50.ts` is the `b50` command: the normal, fit, AP, FC, PC and NB modes of the web app's
          B50 page, always two groups, B35 and B15, each paged on its own, with the rating sums of
          the whole groups in the chosen mode. Every chart row adds that mode's `rank`, `rating` and
          `ratingConstant`. It needs a user, PC50 orders by the records' own play counts and warns
          `NO_PLAY_COUNTS` when none is positive, and a user with only the Diving Fish public B50
          has scores for the normal mode only. `--image <file>` also draws the whole B50 of that
          mode as a PNG through the render service, as the web app's online rendering does
          (`--dx-score` shows the DX scores), and writes it with mode 0600 (`FILE_EXISTS` unless
          `--overwrite`); `image` is then `{ path, byteSize }`, otherwise null. `--fields` is
          checked before the image is requested, and a mode without any chart draws nothing and
          warns `NO_IMAGE`.
        - `rating.ts` is the `rating` command: the selected user's current rating and, with
          `--history`, the history the web app's rating page shows, oldest first with each entry's
          change. A rating that is not a safe integer is null, and history entries that are not
          objects or have no safe-integer rating are left out before the changes are counted. It
          reads no catalog and never goes online.
        - `history.ts` is the `history` command: the stored score events of every chart or of one,
          newest first, with `--since` (an ISO time, or a positive number of days or hours such as
          `7d`), `--all-changes` (without it, events that change only the play count are hidden, as
          in the web app), the shared paging and fields, and `missing`, the counts of events whose
          record cannot be placed in the catalog. `src/catalog/historyView.ts` shapes each event as
          the shared chart row plus its changes.
        - `collection.ts` holds `collection list` (every collection of every kind with `--kind`,
          `--search` and `--owned`/`--no-owned`, each with whether the selected user owns it and its
          `progress` as the web app counts it; with no users it needs only the LXNS collections, no
          catalog, and `owned` and `progress` are null, while with a user it loads the catalog and
          reports the score meta and warnings) and `collection show` (a collection's conditions, its
          `owned` and `progress`, the charts they name as chart rows with `done`, by default only
          the charts not done yet (`--all` lists all of them), `missing` for songs the catalog
          lacks, and `--user`).
        - `course.ts` holds `course list` (static, no catalog needed) and `course show` (a course's
          life rule and its tracks as chart rows in play order, each with its `track` number, plus
          `missing` for tracks the catalog lacks, and `--user`).
        - `kaleidxscope.ts` is the `kaleidxscope` command. The overview of all gates needs no
          catalog and rejects `--user`; with a gate it adds the calendar, key songs and pools and
          accepts `--at`, `--diff` and `--user`.
        - `status.ts` is the `status` command: the data directory, the schema version, and for the
          songs and the collections when each was fetched and whether it is fresh, stale, built by
          another version or missing, plus the upstream songs that were merged, each user's score
          freshness against `scores.staleDays`, and each user's credential state (`credentials`).
          It reads stored raw users (`lxnsAccountIdOf`) and checks LXNS credentials against
          settings `lxns.refreshTokenDays` and `lxns.expiringWarnDays`.
          It adds an `LXNS_EXPIRING` warning, whose fix binds that user to LXNS again (`0` for the
          default user), for expiring or expired LXNS tokens. It never goes online and never
          creates the data directory.
        - `config.ts` holds `config list`, `config get`, `config set` and `config unset`: the
          settings as rows with their value, source and default; `set` and `unset` change one entry
          of `config.json`; all four run even when the settings have errors.
        - `sql.ts` is the `sql` command: one SELECT over the public views with `--limit` (default
          1000, at most 10000) and `--fields`. Only the sources the views it names need are made
          current, so a query that names no view needs no catalog and creates nothing. It runs in
          the sandbox described under `src/store/`.
        - `refresh.ts` is the `saltnet refresh` command; the downloads themselves are
          `src/catalog/refresh.ts`.
        - `user.ts` holds `user list`, `show`, `add`, `edit`, `remove` and `default`; removal uses
          the shared content-bound confirmation, checked again inside the delete transaction,
          refuses while that user's sync runs, and deletes that user's credentials under the
          credentials lock.
        - `ingame.ts` holds `ingame backup` (exporting the in-game format JSON backup for a user with
          a game ID, with mode 0600; item slots that are not lists are written as empty ones; warns
          `PARTIAL_BACKUP` when characters are missing or empty) and
          `ingame check-login --qr -` (reads a QR code or link from stdin, checks that it belongs
          to the selected user's bound in-game account, and returns `user` and `isLogin` without
          logging in or writing local data).
        - `bind.ts` holds `user bind` and `user unbind` for `ingame`, `df-token`, `df-name` and
          `lxns`; `user bind ingame` supports `--id` and `--qr -` (GetQRInfo via SaltNet backend
          without retry), `df-token -` validates through Diving Fish records and stores the token
          strictly in `credentials.json`, `df-name` sets the name and is rejected if a token is set,
          and `lxns` starts an offline PKCE authorization or completes it with `--callback -`.
          Identity changes (`hasStrongIdentityChanged`) preview the account change and discarded
          rows, then require a content-bound `--yes` code. The printed fix uses the stable uid and
          repeats neither QR lookup nor OAuth exchange. Confirming replaces the uid in place,
          clears player data and score history, and moves the retained credentials. Replacing a
          game account also clears the old game name, unbinds Diving Fish and LXNS, and drops
          their credentials and the old uid's pending LXNS authorizations.
          Unbind removes bindings locally without network, including `lxnsIssuedAt` for LXNS, and
          LXNS unbind also cancels that user's pending authorizations. Every write holds the user's
          sync lock and then the credentials lock through the SQLite write and the credentials
          rename, and reads the user again inside the transaction. Credential modifications stage
          `credentials.json` before database transactions that also change credentials. `--yes`
          where no confirmation applies is `USAGE`, and a rejected `df-token` is hidden in the
          error message, whose fix is the bind command to run again with a new token. An identity
          change holds the sync locks of both the old and the new uid, in sorted order
          (`withBindingLocks` in `users/bindIdentity.ts`), so a sync of the new uid cannot start
          while its credentials are still being moved.
        - `fav.ts` holds `fav list`, `create`, `rename`, `delete` (content-bound confirmation),
          `add` and `remove`. As in the web app, a favorite holds songs by the music id of their
          side together with the difficulty each was added at, and `charts --fav` lists every chart
          of those songs.
        - `backup.ts` is the backup interchange: `import` decodes the web v0/v1 format, strips
          credentials, refuses while any sync runs, replaces users plus score events, and records
          itself in the sync journal under the credentials lock after content-bound confirmation,
          dropping pending authorizations; `export` restores selected credentials and writes a
          private web-compatible v1 file. The confirmation binds the backup bytes, every replaced
          user in order, which credentials the import would leave (never their values) and the
          options; v0 users, and v1 users without a uid of their own, get stable uids from the file
          digest and their position. `import` takes the sync locks of every stored and incoming uid
          in sorted order, checks the confirmation again inside the replacement transaction,
          removes the credential entries it changes before committing SQLite and publishes the
          final credentials after it, and keeps `lxnsIssuedAt`; a failure before the commit puts
          the original `credentials.json` back while it still holds the credentials lock, and the
          parse error of a malformed payload is never kept as a cause (it can quote tokens).
          `export` reads users, events and `credentials.json` in one `Store.read` under the
          credentials lock, so an import cannot publish between the reads. Both keep or restore an LXNS authorization only for the LXNS account it
          was stored for.
        - `sync.ts` fetches scores from the game, LXNS (matching authorization), or Diving Fish
          (import token or username with a public B50 fallback and the `PUBLIC_B50_ONLY` warning).
          Auto picks the enabled game account first. `--qr -` reads a QR code or link from stdin for
          a full game update. For a QR code from another game account, `sync.qrOtherAccount`
          defaults to `error`, which refuses before login and prints a `user bind` command.
          Explicit `rewrite` works only without Diving Fish and LXNS bindings or a pending LXNS
          bind. It saves the QR account's game ID and continues the existing history locally,
          with `GAME_ACCOUNT_CHANGED`. A fast game update uses the stored ID and
          supplements the game records with LXNS or the Diving Fish import token. The sync lock
          protects the SQLite transaction and the `sync_runs` journal. The result reports counts, rating before and
          after, and up to 20 changes ordered by rating gain. After committing an in-game sync,
          it uploads the raw game records to the bound Diving Fish and LXNS accounts in that order.
          `--no-upload` disables uploads. Failures appear in `uploads` and as `UPLOAD_FAILED`
          warnings while the local sync remains successful.
          `--all` runs the same sync for each user in stored order, skips manual-update users,
          includes each user's result or error and warnings, and warns `SOME_FAILED` when any user
          fails. `--dry-run` reports the source,
          mode, upload targets and side-effect level without network, stdin or local writes.
    - `src/guide/` has the hand-written parts of the guide (`handwritten.ts`: the rules, where the
      usual questions are answered, the glossary of players' words, and the skill's name and
      description) and the deterministic registry-generated Markdown (`markdown.ts`, whose
      `renderSkill` puts the skill's frontmatter before it). The hand-written parts name commands in
      inline code only, and `tests/commands/guide.test.ts` parses each complete one with the real
      parser and checks the command and options of each one with a placeholder.
    - `src/output/` turns a command's result into output: the versioned JSON envelope
      (`envelope.ts`, whose history is `ENVELOPE_CHANGES`), the choice between json, tsv and text
      (`format.ts`, `render.ts`, `tsv.ts`, `text.ts`, `table.ts`; a text page past the end gives
      the total instead of a range), `--fields` projection (`fields.ts`: the requested paths are
      checked against the item schema of the command's `dataSchema`, the leaves of a nullable
      object included, and the TSV and text columns come from that schema, so an empty page is
      checked the same way and prints the same header as a full one; a grouped TSV puts `group`
      first; the `sql` columns come from `meta.columns`), paging (`paging.ts`), the builders for the JSON Schemas of `data` (`schema.ts`;
      an object lists every key it has, so a field that is added or dropped without updating its
      schema fails a test) and the warning codes (`warning.ts`).
    - `src/render/b50Image.ts` builds the render request body as the web app's B50 page does
      (`buildB50RenderPayload`, `toRenderChartPayload`, `getPlayerSecondaryName`), checks it with
      `parseB50Payload`, posts it to `<render.url>/render/b50` with one retry, and takes the answer's
      bytes (`bytes()`, never the text) only when they start with the PNG signature and the IHDR
      chunk and end with the IEND chunk.
    - `src/errors.ts` defines `CliError` and the error-code/exit-code table, and `src/toCliError.ts`
      turns anything thrown into a `CliError`.
    - `src/runtime/` resolves the data directory (`SALTNET_HOME`, default `~/.saltnet`) and layers
      every setting from an environment variable, `config.json`, the build defaults and built-in
      defaults.
        - `configRows.ts` shapes the settings as the rows `config list` and `config get` print;
          `configFile.ts` changes one entry of `config.json` for `config set` and `config unset` by
          rewriting the whole file in one step through `files.ts`, which `catalog/snapshots.ts` uses
          too, and leaves a file that is not a JSON object alone. Writers take a lock next to the
          file (`config.json.lock`, a directory published by renaming one that holds a unique
          owner file; one whose owner process is gone and whose owner file is older than 5 seconds
          is taken over) and fail with `DB_LOCKED` after waiting 5 seconds; a data directory that
          cannot be written is named in the error.
        - `outputFile.ts` resolves output file paths against the working directory, checks
          `FILE_EXISTS` with a fix adding `--overwrite`, and writes text or bytes atomically with
          mode 0600. Without `--overwrite` the final write links the finished temporary file into
          place (or copies it exclusively where links are not supported; `files.ts` with
          `overwrite: false`), so a file created after the early check is still `FILE_EXISTS`.
          Given the command's name (`b50 --image`), the early check also makes sure the parent is
          an existing directory, so a `USAGE` error comes before any request; no command creates
          directories.
        - `io.ts` wraps stdout/stderr/stdin and the network (`fetch`, whose responses may have
          `arrayBuffer`) so tests can inject them.
        - `http.ts` gives commands a `fetch` (`ctx.http()`) that validates header characters before
          sending, redacts header values from error messages and causes, adds the User-Agent and a
          deadline (`network.timeoutMs` unless the caller names another timeout setting), retries
          read requests once on connection failures, timeouts, body-read errors or 429/5xx statuses
          when requested, and reports failures as `NETWORK`/`UPSTREAM_ERROR`, a timeout with the
          advice in its message and, as its `fix`, the one command that raises the setting
          (`raiseTimeoutCommand`: twice the time that ran out, at least a minute, within the
          setting's range; none when it is at its maximum). Its responses also have `bytes()`, the body as it came,
          for a binary body that `text()` would destroy by decoding it as UTF-8. Requests other
          than GET and HEAD, and requests with an Authorization or Import-Token header, do not
          follow redirects unless the caller asks; such a 3xx is an `UPSTREAM_ERROR` that is not
          retried.
        - `credentials.ts` strictly reads the versioned credential file (users and pending OAuth
          authorizations), saying in the message what to do on parse failures (no command repairs
          the file, so there is no fix), serializes modifications with
          `withCredentialsLock`, prunes expired authorizations, orphaned user entries and LXNS
          authorizations whose user now has another LXNS id in `updateCredentials`, and stages
          mode-0600 whole-file replacements. Each LXNS authorization is stored with the LXNS id it
          was issued for (`lxnsAccountId`) and the time the refresh token was issued (`lxnsIssuedAt`),
          and `matchingLxnsAuthorization` is the one check that an authorization belongs to a
          user's LXNS account. Pending LXNS binds can hold a hash of the submitted code and the
          exchanged token with its issue time. Credential parse errors omit file contents. Copies of
          the per-user map keep every own key, `__proto__` included.
    - `src/util/` has small helpers (edit distance and nearest names, name folding, display width,
      command-line splitting and quoting (`splitCommandLine`, `quoteArg`, `joinCommandLine`), times
      with a UTC offset). `printedCommand.ts` builds the commands printed as a `fix` so that they
      run as printed: `user bind` names the default user `0`, a uid made only of digits, starting
      with `uid:`, empty or with spaces around it is written `uid:<uid>`, a `--user` value that
      starts with `-`
      is written `--user=<uid>`, such a user of `user bind` goes after `--` with the options before
      it, and such a file is written `./<file>`.
    - `src/store/` is the SQLite database, opened lazily through `ctx.store()`.
        - `sqlite.ts` loads `node:sqlite` synchronously without its experimental warning, and
          `store.ts` opens it in WAL mode and offers `transaction` and `read` (several queries
          against one consistent view).
        - `migrations.ts` holds the numbered layout steps tracked by `PRAGMA user_version` with a
          backup into `cache/` first. Migration 4 adds `users` (whose `raw` column keeps each web
          user object without its tokens, so a backup can be exported exactly; the other columns and
          the user tables are copies of parts of it for queries), `scores`, `b50_snapshot`,
          `user_items`, `user_characters`, `rating_history`, and `score_events`; migration 5 adds
          `favorites` and their `favorite_charts`, which stay on this machine and are never part of
          a backup; migration 6 adds `sync_runs`; migration 7 lets `score_events`
          hold events from the official NET website (`net`).
        - `locks.ts` holds the expiring named locks; `maintainLock` renews a lease on a timer and
          takes a renewal that throws for a lost lease, so the holder's next check fails inside
          the command instead of the timer killing the process. `errors.ts` maps SQLite failures
          to CLI errors; opening the store for writing on a read-only data directory names the
          directory that needs write access.
        - `sandbox.ts` and `query.ts` are where `sql` runs. `openSandbox` copies only the public
          views a query names, from the database attached read-only, into a throwaway in-memory
          database that an authorizer limits to `SELECT` of those copies, so no base table is
          reachable and the real database is detached before the query is prepared; `runQuery` runs
          exactly one statement there and turns the rows into JSON values, reporting what SQLite
          objects to as `SQL_ERROR`. A statement Node prepared from text without SQL (blanks,
          comments, semicolons) stays reachable until the process ends: Node does not forget one
          that is collected, and closing the database then finalizes freed memory and crashes.
    - `src/catalog/` keeps the metadata in that database.
        - `store.ts` replaces the songs, charts and versions built from SaltMeta and the LXNS
          collections (one transaction each; collection kinds are `title`, `icon`, `plate`, `frame`,
          plus `character` and `partner` from `static.ts`).
        - `static.ts` writes the dan courses, characters and partners that ship with the CLI
          whenever their content fingerprint (`staticBuilder()`) differs from the one stored in
          `meta_state` (the KALEIDXSCOPE data stays out of the database).
        - `snapshots.ts` keeps the raw downloads in `cache/`, `load.ts` reads the rows back into the
          structures the web app keeps (`SavedMusicList`, the mapped collections), and `refresh.ts`
          downloads the sources under the `metadata` lock, renewing its lease while it downloads
          and checking inside the write transaction that it still holds it (a refresh that lost it
          writes nothing).
        - `ensure.ts` is what a command calls before it reads them: `ensureMetadata` (its first
          half, `ensureStored`, makes the rows current without loading them and is what `sql` calls)
          rebuilds rows built by another CLI version from the `cache/` snapshots, downloads what is
          missing or older than `metadata.maxAgeHours`, falls back to the stored rows with a
          `STALE_METADATA` warning, and honors `--offline` (`OFFLINE_NO_CACHE`). A download that has
          usable stored rows to fall back on gets the short `metadata.timeoutMs`, one with nothing
          to fall back on gets `network.timeoutMs`, and so does every download of `saltnet refresh`.
        - `songs.ts` regroups the loaded music into songs as the commands talk about them (one
          SaltMeta entry with its SD and DX side, `buildSongCatalog`) and indexes them by music id,
          chart key, title and alias (`chartKey` is the one place that writes a chart key).
        - `search.ts` finds songs for a text (by music id, title, alias, pinyin, romaji, artist or
          charter), ranks the hits and reports how each was found (`matchedBy`); the song
          reference's last step reuses it. It also finds charts for `charts --search` (a song found
          only by a charter gives just that charter's charts).
        - `chartQuery.ts` selects the charts for `charts` (every filter optional, all must pass; the
          order is the game's, hardest difficulty first and the newest song first within it).
        - `chartSort.ts` orders charts
          (`--sort default|constant|achievements|rating|playcount|version|recent|gain`, descending
          unless `--asc`). With scores, `default` is the web app's order (played charts first by
          achievement rate, the rest in the game's order) and `recent` breaks ties by achievement
          rate, rating and constant; charts without a value, or of an unknown version, come last;
          equal charts are told apart by chart key, so the order is always the same.
        - `chartGroups.ts` splits them into groups for `--group-by`. The groups come in a fixed
          order, constants and versions from the highest and the newest, levels from the hardest,
          difficulties from BASIC, ranks and combo and sync statuses from the best; charts with no
          constant, or without that score status, make a group whose key is null, last; `--sort`
          only orders the charts inside a group.
        - `chartStats.ts` counts a result for `--stats` (`countChartResultStats`: total, played, SSS
          with SSS+ included, SSS+, FC, AP and FDX, the counts the web app's songs page shows).
        - `chartSets.ts` works out the charts a gate (every grade of the songs of its key condition
          and pools), a course (its tracks in play order), a plate or a collection (the charts its
          requirements name) stand for, as sets of chart keys that a query intersects:
          `chartQuery.ts` takes them as `within`, and `chartSort.ts` takes the play order of a
          course as `order`, which `--sort default` uses in place of the game's order. `listedPools`
          and `gateMusicIds` leave out the pool of scrambled charts, whose song no command counts as
          one the gate asks for.
        - `chartRow.ts` shapes a chart as the commands print it, while `chartScore.ts` adds the
          selected user's score and B50 place (the shared chart row, `constantOf` (the constant a
          chart has; null where the game has none), and the charter, note counts and statistics only
          `chart` adds; unknown values are null). The play count is the score history's estimate
          where there is one, as on the web app's songs page, otherwise the record's own count.
        - `courseView.ts` shapes a course (`courseInfo`) and its tracks (`courseTracks`) as the
          commands print them, and `gateView.ts` the gate overview, the life calendar and a gate's
          songs (`gateOverview`, `gatePhases`, `gateDetail`, which pick one chart per song like the
          web app does and put songs the catalog lacks in `pending`).
        - `collectionView.ts` shapes a collection as `collection list` prints it (`collectionRow`;
          `collectionDetail` adds its conditions; ownership and progress come from a
          `collectionUserContext` built once per command with the core functions the web collection
          page uses), picks the charts it names (`collectionChartEntries`, `collectionChartRow`, and
          `collectionChartDone` for each chart's `done`) and finds the songs the catalog lacks
          (`missingCollectionSongs`).
        - `relatedView.ts` works out what uses a song or a chart (`relatedTo`: the collections whose
          conditions name it with the charts each condition asks for, the dan courses that have it
          as a track and the gates that take it as a key or pool song, by the same rules as the
          `charts` filters).
        - `statusView.ts` shapes what `status` says about the two downloaded sources
          (`sourceStatus`: when it was fetched, its age, whether it is fresh, stale, built by
          another version or missing, and the counts it holds) and the upstream songs that were
          merged (`mergedDuplicatesOf`).
        - `views.ts` is the contract `sql` offers. `PUBLIC_VIEWS` lists `v_charts` (including the
          default user's score), `v_scores`, `v_score_events`, `v_rating_history`, `v_collections`,
          `v_collection_targets`, `v_user_items`, `v_user_characters`, `v_course_tracks`,
          `v_favorites` (one row per favorite entry), and `v_sync_runs` (one row per journal row,
          newest first), each a SELECT over the tables (optionally
          after a `WITH` prefix; `v_collection_targets` uses one to parse each collection condition
          once instead of once per row) with its columns described and the downloaded sources it
          needs, so a query only makes current what it reads. `VIEWS_VERSION` rises when a query
          could notice a change and `VIEWS_CHANGES` records those versions; `viewsMentionedIn` finds
          the views a query names outside its string literals and comments.
        - `schemas.ts` holds the JSON Schemas of the shapes several commands print (the chart row
          and its collection and course variants, a song's type, what uses a song or a chart, a
          source's status, a setting row), written with the builders of `src/output/schema.ts` and
          reused by each command's `dataSchema`.
    - `src/refs/` turns what a user typed into those entities.
        - `difficulty.ts` has the difficulty spellings, and `status.ts` the game's spellings of
          ranks, combo statuses and sync statuses (the stored spellings such as `sssp` or `fsdp`
          too), the score conditions of `charts --achieved` and
          `--missing` (`parseScoreCondition`, `scoreReachesCondition`) and the `--target` of
          `charts --sort gain` (`parseTargetRate`).
        - `level.ts` reads levels such as `13+`, and ranges where `13..14` takes `13`, `13+` and
          `14`; `version.ts` finds a CN version by name, by name without `maimai ` or `舞萌`, by a
          unique part, or by its plate character.
        - `named.ts` holds the steps gates, courses, plates and collections are looked up by: a
          whole name, then a part of a name that only one item has; several hits are `AMBIGUOUS_REF`
          with at most 10 candidates, none is `NOT_FOUND` with the 5 nearest names or a fallback
          list.
        - `gate.ts` (`resolveGate`: id, name or short name), `course.ts` (`resolveCourse`: id or
          name), `plate.ts` (`resolvePlate`: a plate or the joined label of neighbouring plates with
          the same requirements, such as `熊華極`) and `collection.ts` (`listCollections` of every
          kind, `resolveCollection`: `kind:id` or a whole name; candidates are written as `kind:id`)
          use those steps.
        - `setting.ts` (`resolveSetting`) finds a setting by its whole dotted key without regard to
          case or width, never by a part of a name, because `config set` writes.
        - `song.ts` (`resolveSong`) takes a music id, chart key, exact title, exact alias, then the
          search index, with `AMBIGUOUS_REF`/`NOT_FOUND` candidates, and `chart.ts` (`resolveChart`)
          a chart key, or a song reference plus difficulty and `--type`. Music ids and chart keys
          in full-width digits and letters are read as half-width ones, in `catalog/search.ts`
          too.
        - `user.ts` resolves `uid:<uid>` to exactly that uid, otherwise the default position, a
          numeric index, an exact uid or display name, then a folded display name; `favorite.ts` resolves a favorite by its whole name, then by a
          part that only one favorite has.
        - `time.ts`: `parseTime` reads ISO 8601 times, in the machine's zone when written without
          one; `parseTimeOption` turns anything else into `USAGE`; `parseSinceOption` also takes a
          positive number of days or hours counted back from now, such as `7d` or `24h`.
    - `src/users/` is the only writer of the user tables (`repository.ts`). It validates token-free
      raw users and score events, projects their typed copies, assigns catalog chart keys,
      preserves user order, provides raw-user, row-count and event reads, and shapes the
      credential-free rows used by `user` and `status` (`view.ts`). Replacing music recomputes every
      stored user chart key in the catalog transaction. `rows.ts` also gives `userForCoreScores`,
      a copy of a user without the raw score and rating-history values core cannot look up or
      compute with (records whose `ra`, `achievements` or `ds` is not a finite number), which the
      score commands pass to core; `users.raw` and exports keep them.
        - `bindIdentity.ts` previews an identity replacement against the same row fingerprint as
          `user remove` and stages credential changes before the SQLite write. The repository
          replaces the user in its existing slot and cascades deletion of the old user's rows.
        - `lxnsBind.ts` starts the OAuth transaction under the user's sync lock (it needs
          `lxns.clientId`), completes the user's one pending transaction with the pasted code
          under the same lock, and saves the checked exchange privately for 15 minutes.
          `user bind <user> lxns --yes <code>` completes a pending identity change from that
          exchange. It uses the token's profile claims, like the web app, and creates no
          `sync_runs` entry.
        - `scores.ts` reads one selected user's score source, play-count estimates and B50 positions
          once for chart rows (keeping that normal B50 selection, which every `gain` is computed
          against), and turns a stored score into the core `ChartScore` the collection functions
          read (`collectionChartScore`).
        - `history.ts` reads the score events and the records' links in one consistent view and
          builds each record's timeline before `--since` and the play-count filter apply;
          `readChartScoreHistoryEntries` gives one chart's timeline to both `history <chart>` and
          `chart --with history`.
    - `src/favorites/repository.ts` is the only writer of the favorite tables and keeps their
      positions contiguous.
    - `src/sync/` holds score syncing, uploads, the `sync_runs` journal, sync locks and token refresh.
        - `types.ts` defines sync result data shapes, change items, sources and modes.
        - `sources.ts` resolves sync sources (`auto`, `ingame`, `lxns`, `df-token`, `df-name`)
          and builds credential-bearing user working copies for core. The fixes it prints repeat
          the invocation's `--no-upload`, `--dry-run` and `--offline`, and name other bound
          sources in the message, never in the fix.
        - `clients.ts` constructs `SyncClients` with core clients and network retries, wraps calls to
          capture upstream errors, and maps them to `CliError`. Game score reads use
          `network.updateTimeoutMs` and the LXNS supplement refreshes authorization on demand.
          SaltNet reads try the fallback address as their one retry when both addresses are set,
          and retry a single address once in `http.ts`. A definite Diving Fish username rejection
          wins over a passing SaltNet failure. A game update reply without `userName`, `rating`,
          `divingFishData` or both B50 lists is `UPSTREAM_ERROR` before core reads it
          (`assertGameUpdate`), and a fast update that timed out keeps its timeout message and the
          command raising `network.updateTimeoutMs` (`gameTimeoutFix`).
        - `ingame.ts` reads and normalizes the QR input, checks its account with `GetQRInfo` before
          login, and sends QR requests once with safe error messages and no fallback replay.
          `requireGameBackend` fails with `USAGE` naming `api.url` when neither game address is
          set, before stdin is read or anything is sent.
        - `changes.ts` reports the records the current sync brought, orders the changes by rating
          gain, and computes summary counts (`charts`, `added`, `improved`; a chart is improved when
          its achievement rate, DX score, combo or sync rises and none of them falls).
        - `storedUser.ts` (`applySyncToStoredUser`) applies an update to a stored user as the web app
          does: core reads the copy without the records it cannot look up, the update replaces
          `detailed` and `b50` only when it has them, and every other part of the stored data stays
          as it was. When an old score fails event validation and the chart has no history, the
          first valid score is stored as an initial event.
        - `execute.ts` applies the QR account policy before taking `withSyncLock` and compares the
          QR account again with the user read under the lock. It starts the journal with `beginRun`,
          fetches scores, and writes the update, score events and successful `finishRun` in one
          transaction using `applySyncToStoredUser` and `buildScoreHistoryBatchEvents`. Core's
          upload callbacks queue raw game records, which are sent after that transaction commits.
          The sync lock is checked again immediately before the QR login.
        - `all.ts` selects users and collects each sync result. `plan.ts` reads a read-only
          SQLite snapshot and shares source, mode, binding and upload decisions with execution; a
          plan that fails keeps the chosen source and reports a null mode, no uploads and a local
          effect. The plan applies the same LXNS access-token check (`checkLxnsAccess`) and the
          same missing-backend check as execution.
          `secrets.ts` redacts credentials, also in their `encodeURIComponent` and form-encoded
          spellings, from sync diagnostics and detects echoed credentials before an upstream
          result is saved.
        - `uploads.ts` sends each upload once without following redirects, under the same sync
          lock, which it checks immediately before each request. It refreshes LXNS authorization when needed and journals each target separately
          with the record count and credential-free diagnostics.
        - `journal.ts` is the sole writer of the `sync_runs` table (`beginRun`, `finishRun`,
          `recordRun`, `readRuns`, `interruptRuns`). It checks summaries recursively against credential keywords and
          rejects non-plain JSON values, ensuring no token or secret is ever recorded.
        - `lock.ts` manages the per-user sync lock `sync:<uid>` (`withSyncLock`, `assertNoSync`).
          It auto-renews while active, calls `interruptRuns` on taking the lock to mark that user's
          abandoned runs, and protects concurrent mutations. `SYNC_IN_PROGRESS` says that the
          other run may have been interrupted and when its lease expires.
        - `lxnsToken.ts` refreshes LXNS access tokens under the caller's sync lock (`lxnsAccessToken`),
          used by `sync` and uploads before requests. Under the account rule, it writes refreshed
          tokens (`lxnsAuthorization`, `lxnsAccountId`, `lxnsIssuedAt`) conditionally only if the
          stored entry still matches the refreshed authorization's account and refresh token, and on
          `invalid_grant` or identity change clears credentials only if the entry still matches.
          It needs a valid stored LXNS id and checks the access token's `id` claim before using it;
          it waits for the credentials lock on the live clock and saves the issue time it took once.
          One invocation sends a refresh token at most once: after a refresh of it failed, a later
          call (the upload after a fast sync's LXNS supplement) fails with
          `LxnsRefreshSkippedError` instead of sending it again.
    - `tests/` holds the Vitest suite.
        - `harness.ts` runs a command line in-process with captured output; `createHarness` has no
          network unless a test brings one. `mockHttp.ts` answers requests from a table (honoring
          the request's redirect policy and recording every request of a redirect chain),
          `delayedRoute` answers late and honors the request's signal, and `binaryResponse` answers
          with bytes whose `text()` decodes UTF-8 as real `fetch` does.
        - `setup.ts` gives each test file a throwaway `SALTNET_HOME` and `HOME`, and `tempHome.ts`
          gives each test its own fresh data directory.
        - `fixtureCatalog.ts` builds the song catalog of the fixed SaltMeta fixture,
          `madeCatalog.ts` builds made-up songs for tests (as a catalog, or as a complete
          `SaltMetaBuildResult` to store), and `madeChart.ts` makes one made-up
          chart as a catalog entry for the sort and group tests.
        - `madeUsers.ts` inserts made-up users and all their child rows directly with SQL for store
          and view tests, and `scoreUsers.ts` writes made-up score users through the repository for
          chart-row tests.
        - `commandRun.ts` runs one command through the harness against the mocked network (a test
          can add or remove environment variables) and fails the test when the command fails with
          an error code it does not publish.
        - `dataSchema.ts` checks a value against a published schema with Ajv in strict mode;
          `commands/describe.test.ts`, `schema.test.ts`, `guide.test.ts` and `errorCodes.test.ts`
          cover the generated descriptions and published failures.
        - `examples.ts` lists the commands without a guide example. The `sync` example uses
          `--all --dry-run` so it can run without network or account access.
        - `caught.ts` returns the `CliError` a call throws, and `zone.ts` (`useTimeZone`) runs a
          test file in a fixed time zone (the commands write times in the machine's own offset).
        - `printedCommand.ts` reads a printed `fix` with the real parser (`parsePrintedCommand`,
          and `printedCommands` for a fix that offers several), so a test can check the command,
          user and options it reaches.
    - `e2e/` builds a bundle with `build.mjs --outfile` in a temporary directory, preloads a
      fixture-only `fetch`, and seeds it with one refresh, an import of the made-up web backup
      (`shared/core/fixtures/web-backup-v1.json`, confirmed through its `error.fix`) and a favorite.
      It checks the score commands against what the core functions give for that backup (the gains
      on a copy of the seed with a user without scores, since the backup's made-up ratings leave
      every gain of its users at 0) and runs every generated guide example offline on its own copy
      of the seed data; an example with `--fields` must hold exactly those fields of the rows the
      same command prints without it. Each example has its own working directory containing a seed
      backup for the import example. A confirmation example may return exit code 6; the test
      validates its failure envelope and runs `error.fix` against the same data and working
      directory. A second test runs every example again on an empty data directory (`refresh`
      against the fixture `fetch`, the rest with `--offline`): each must succeed or fail with an
      error code its command publishes (never `INTERNAL`), with that code's exit code and a `fix`
      that parses as a command, and with no data it must meet both `OFFLINE_NO_CACHE` and
      `NO_USER`. The bundle is built by whichever test runs first, so either test can run alone.

Static assets belong in `public/`; structured source assets belong in `src/assets/`. Utility and generated-data scripts live in `script/`. Do not edit generated `dist/` files or local `.wrangler/` state.

## Architecture & Navigation Index

Start feature tracing at the route in `src/components/app/router.ts`, then follow the page into its data module or integration adapter. Production uses hash history while development uses HTML5 history; dialog navigation is coordinated between `src/stores/dialog.ts` and `src/stores/router.ts`. For B50 image issues, inspect `src/components/rendering/takumiB50.tsx`, `shared/rendering/`, then `render-service/src/http.tsx`. For music-data updates and search indexing, check `shared/core/music/saltmeta.ts`, `shared/core/music/fetch.ts`, `src/components/data/music/musicApi.ts` (the web wrapper that reports failures), `src/components/data/music/index.ts` (cache and Vue state), and `shared/core/music/search.ts`. For songs-page ordering, category filtering, position indexes, text search, grouping and statistics, inspect the pure functions in `shared/core/query/songs.ts`; `src/pages/songs.vue` only passes its reactive state to them, and `shared/core/query/songs.test.ts` snapshots their results (`pnpm test:query`). For B50-page record selection, sorting and rating sums, inspect the pure functions in `shared/core/query/b50.ts`; `src/pages/b50.vue` only passes its state to them, and `shared/core/query/b50.test.ts` snapshots their results (`pnpm test:query`). For the chart info dialog's rating calculations, inspect the pure functions in `shared/core/query/chartInfo.ts`; `src/components/data/chart/ChartInfo.vue` only passes its state to them, and `shared/core/query/chartInfo.test.ts` snapshots their results (`pnpm test:query`). For dan-course data or its songs-page category, inspect `shared/core/course/` and `src/pages/songs.vue`. For KALEIDXSCOPE gate data or its songs-page category, inspect `shared/core/kaleidxscope/`, `src/components/data/kaleidxscope/`, and `src/pages/songs.vue`; life timestamps are stored with the CN UTC+8 offset. For collection or version-plate data, trace `shared/core/integrations/lxns/fetchCollection.ts` (via the web wrapper `src/components/integrations/lxns/fetchCollection.ts`), `shared/core/collection/map.ts`, `src/components/data/collection/index.ts` (cache and Vue state), then `src/pages/collections.vue` or `src/pages/songs.vue`. Version-plate tabs combine adjacent plates with identical score requirements into compact labels such as `熊華極` (sharing the category suffix once) through `getVersionPlateTabs` in `shared/core/collection/versionPlate.ts`, retaining the first plate as the selection value. Broader data-shape notes are documented in `docs/component-data-types.md`.

`index.html` uses `viewport-fit=cover`, so the page handles every screen-edge inset itself through
the `--safe-*` variables in `src/style.css`. The app bar and the bottom navigation fill the top and
bottom insets; `#app` pads the sides, and the bottom when there is no bottom navigation. Position
fixed elements with `--app-bar-height`, `--nav-bar-height`, `--content-left-padding` and `--safe-*`
instead of fixed offsets.

Dialogs add same-URL browser-history entries under `history.state.__saltnetDialog`. Closed,
unmounted, or reload-stale dialog entries are skipped during `popstate`/initial reconciliation so
they cannot become empty navigation stops. Register every MDUI function dialog with
`markDialogOpen`/`markDialogClosed`; custom dialogs containing nested MDUI components must use
`.self` lifecycle listeners.

LXNS OAuth never redirects back: every authorization, in the web app and the CLI, uses the
out-of-band redirect `urn:ietf:wg:oauth:2.0:oob`, which must be registered for both LXNS applications
(production and local); the "无回调地址" option in the LXNS developer panel registers it. The authorize page opens in a
new tab, LXNS shows the code there, and the user pastes it into `LXNSOAuthDialog.vue`. Pending
authorizations use expiring, state-keyed local storage records (`oauthSession.ts`) and stable user
UIDs, so “继续落雪授权” can complete the newest one after the app was closed; user writes are
awaited through `shared.persistUsers()`. Never exchange a code without its local transaction and PKCE
verifier. Token endpoints accept flat OAuth responses as well as the legacy API envelope.
PKCE, the authorize URL, reading the pasted code, the transaction check, the code exchange and the
token expiry check come from `shared/core/integrations/lxns/oauth.ts`; the storage and the dialog
stay in `src/components/integrations/lxns/`.

Diving Fish accounts are authorized with the OAuth device flow (a pairing code), never a redirect,
so installed apps need no callback handling. `auth.diving-fish.com` sends no CORS headers, so
`src/components/integrations/diving-fish/oauth.ts` relays every authorization request through the
SaltNet backend (`divingFishDeviceAuthorize`, `divingFishDeviceToken`, `divingFishRefreshToken`,
`divingFishRevoke`); the records API itself is called directly with the Bearer token. The refresh
token rotates and replaying a spent one revokes the whole authorization, so: a refresh never goes to
the fallback address, refreshes of one user are serialized across tabs with Web Locks and adopt a
pair another tab already saved, the update worker never refreshes (`updateUser.ts` refreshes before
posting the user to it), and backups never carry the authorization. `DivingFishPairingDialog.vue`
shows the code, opens the verification page and polls until the user answers.

## Build, Test, and Development Commands

Install all workspace dependencies with `pnpm install`. From the repository root:

- `pnpm dev` starts the frontend Vite server.
- `pnpm check` runs Vue/TypeScript checks, the DOM-free `shared/core` type check, the `cli/` type check, and verifies Prettier formatting.
- `pnpm lint` runs ESLint across the repository. Violations that predate the CLI work are frozen in
  `eslint-suppressions.json` (ESLint bulk suppressions), so only new violations fail. After fixing
  old ones, run `pnpm exec eslint . --prune-suppressions` to shrink that file; when moving a file
  that has suppressed violations, move its entry along with it. The antfu defaults skip every
  directory named `output`; `eslint.config.js` un-ignores `cli/src/output/` and
  `cli/tests/output/` only, so a new source directory of that name must be added there too.
- `pnpm build` type-checks, builds the frontend, and generates build metadata.
- `pnpm preview` serves the production frontend build locally.
- `pnpm build:cli` bundles the CLI into `cli/dist/saltnet.mjs` (run it with
  `node cli/dist/saltnet.mjs <command>`; `saltnet guide` prints the rules, common questions, glossary,
  commands, error codes and views an agent needs, `saltnet guide --skill` prints the same as a Claude
  Code skill, and `saltnet schema` describes the same machine-readably); `pnpm test:cli`
  runs its fast unit suite. `pnpm test:cli-e2e` builds its own bundle into a temporary directory and
  runs every guide example against fixed data without network access. When developing or testing
  the CLI, point `SALTNET_HOME` at a temporary directory so the real `~/.saltnet` is never read or
  written. The bundle bakes in the web app's `.env` defaults, so do not paste the output of
  `config list` or `config get` anywhere public. `cli/README.md` (in Chinese, for users) has the
  commands that install the bundle as a global `saltnet` command and its guide as a Claude Code
  skill; nothing in the repository runs them.
- `pnpm --filter saltnet-render-service dev` starts the Worker with Wrangler.
- `pnpm --filter saltnet-render-service test` runs its Vitest suite.
- `pnpm --filter saltnet-render-service check` type-checks the service.
- `pnpm test:course` validates the static dan-course snapshot and ordered chart matching.
- `pnpm test:kaleidxscope` validates the gate, noise-stage, and final-sequence snapshot, life-phase boundaries, and chart matching. Unconfirmed life calendars remain empty unless explicitly requested as estimates; the noise calendar uses a labeled three-day estimate from October 1 at 07:00 UTC+8.
- `pnpm test:collection-index` runs focused tests for collection caching, initialization, the
  LXNS collection fetch and mapping (and that its web wrapper keeps the web app's plain `Error`), static character/partner data, the ChartInfo reverse
  association index (core builder and web wrapper), collection ownership and scored collection
  charts, version-plate tab merging, and area progress with the checks on `maps.json`.
- `pnpm test:score-history` validates score-change detection, building batch events, IndexedDB
  history, generations, user-backup compatibility, in-game format backup generation
  (`gameBackup.test.ts`), the server of a user, and rating-history normalization.
- `pnpm test:recent` validates the recent charts tab ordering, score change timestamp sorting, and limits.
- `pnpm test:music-search` validates music search transliteration, script variants, and metadata indexing.
- `pnpm test:music-data` validates the music list of each server, SaltMeta fetching (success, HTTP, version and network failures), restoration of cached music data, the duplicate-song merge, and the shared SaltMeta and LXNS test fixtures.
- `pnpm test:integrations` validates the Diving Fish client, device-flow helpers and converter, reading and matching NET scores (made-up pages), the SaltNet backend
  client with a made-up fetch, that the web wrappers keep the web app's errors and logging, and
  the sync, applying updates, and `toHalfWidth` tests.
- `pnpm test:query` compares the songs-page query helpers (ordering, category filtering, position
  indexes, search, grouping and statistics), the B50 page's record selection, sorting and rating
  sums, the B50 gain (`b50Gain.test.ts`, checked by hand), and the chart info dialog's rating stage tables, display modes and B50 floor with committed
  snapshots on the fixed fixture data, validates every DX-score star threshold, checks that the
  judgement enumeration lists every play of small charts exactly once, and validates web
  search relevance, stable ties, compatibility with the existing match set and chart positions.
  Regenerate the snapshots only for an intentional behavior change.
- `pnpm test:build-info` verifies that version timestamps ignore documentation-only and
  formatting-only commits, and commits that only touch `cli/`, `net-relay/`, `sync-worker/` or `docs/`, and checks the per-file
  hash list and content hash written to `latest.json` and `index.html`, including their order.
- `public/sw.js` bypasses its caches for requests with an Authorization header, a `nocache` query
  parameter (any value), or `cache: "no-store"`. Sync requests use `no-store` to bypass the HTTP
  cache too. Activation removes legacy authenticated entries and sync responses from Main and ExternalRes.
- `pnpm test:sw-update` exercises the worker's app update: only files whose hash changed are
  downloaded, a mismatched copy is asked for again past the HTTP cache, a failed update leaves the
  cache untouched, the previous build's files stay for one more update, a forced update replaces
  every file but no other cache, and install falls back to the core list.
- `pnpm test:song-covers` exercises the worker's cache reuse, source order, response validation,
  placeholder behavior, merging of concurrent cover requests, the concurrency limit and queue order,
  on-screen priority, and the per-request timeout, plus the page-side ordering of on-screen covers.
- `pnpm test:oauth` validates authorization recovery, user identity targeting,
  the Diving Fish relay transport and its serialized refresh, the LXNS pending-request lookup,
  token response compatibility, refresh-token handling, serialized durable user writes,
  initial dialog-history reconciliation, the core token and client tests, and the core OAuth
  helpers (PKCE against the RFC 7636 example, the authorize URL, reading the pasted code, the
  transaction check, the code exchange and the token expiry check).

There is no aggregate test script: before committing, run `pnpm check`, `pnpm lint`, every
`pnpm test:*` script above, and the render-service `test` and `check` commands (plus `pnpm build`
for web changes).

## Coding Style & Naming Conventions

Use TypeScript and Vue single-file components. Prettier enforces four-space indentation, double quotes, semicolons, 100-character lines, and LF endings; use `pnpm pret:fix` for formatting. ESLint uses the Antfu Vue/TypeScript configuration. Keep Vue block order as `script`, `template`, `style`; use kebab-case component names in templates. Name components in PascalCase (`ChartInfo.vue`), composables with `use...`, and variables/functions in camelCase.

When the web app shows an error to the user, also pass the caught error itself to `console.error`,
so its stack can be traced; never log tokens or other credentials. Core code reports through
`SyncOptions.onError` instead, because the CLI shares it.

## Testing Guidelines

Vitest tests live in `render-service/tests/`, alongside focused frontend data modules, and next to
the modules in `shared/core/`, using `*.test.ts` or `*.test.tsx`. Core tests may read fixed data
with Node built-ins but must not import anything from `src/`; the fixed data they share lives in
`shared/core/fixtures/`. The build metadata script has a Node test at
`script/generateBuildInfo.test.cjs`. Add focused regression cases alongside the affected service,
frontend module, core module, or script code. No coverage threshold is enforced.
Frontend changes must at minimum pass `pnpm check`, `pnpm lint`, and `pnpm build`; manually
exercise affected routes and browser back/forward behavior for UI or dialog changes. Before moving
page logic into `shared/core/`, snapshot its behavior on fixed data first (see
`shared/core/query/songs.test.ts`) so that the move can be shown to change nothing.

## Commit & Pull Request Guidelines

Follow the repository's Conventional Commit style, such as `feat: add reversed song tab setting`, `fix(render): cache full B50 fonts`, or `style(chart): refine spacing`. Keep commits narrowly scoped. Pull requests should explain behavior changes, link relevant issues, list validation commands, and include before/after screenshots for visible UI work. Review AI-generated code for readability and disclose the tool and model used, as required by the README.

## Security & Configuration

Never commit API keys, tokens, or local Wrangler state. Keep deployment-specific values in environment configuration and document any newly required variables in the relevant package.

## Cloud sync

Settings mounts `src/components/integrations/sync/SyncSettings.vue`. `src/stores/sync.ts` starts in App.vue after shared storage recovery and schedules sync only when bound. Successful score updates in `src/components/data/user/update/updateUser.ts` request immediate sync after the history batch is saved. Other edits debounce for 1.5 seconds. The sync directory owns snapshots, their split into per-entity rows (`entities.ts`), three-way merges and the Worker V2 client. `pack.ts` stores users, history and favorites losslessly by column behind a `p1` prefix; bodies without it are plain JSON from earlier versions. Never drop stored score fields that the music data could derive, since devices with different music data would keep overwriting each other. The `meta/format` row marks a packed account: a device whose base lacks it (`basePacked` in `state.ts`) uploads everything again once. Clients from before the packed format cannot read a packed account. `api.ts` sends every request as a plain-text POST to avoid CORS preflights and falls back to the `Authorization` header for Workers deployed earlier. Merging happens only on the client; the Worker stores opaque rows. Keep deployment credentials device-local. Use `pnpm test:sync` for the client suite.

# Twisted Threads architecture

This guide describes the current code, rather than the historical migration
notes in `PROJECT_SUMMARY.md`. Check the referenced source when behavior matters;
the implementation is authoritative.

## Technology

- Meteor 3.3.2 (`.meteor/release`) provides the application runtime, MongoDB
  access, accounts, methods, and publications.
- React 19 is the UI layer. React Router 7 (`react-router`) handles
  client-side routes.
- Redux 5 with React-Redux and Redux Thunk holds application and UI state.
- Bootstrap 5, React-Bootstrap, and SCSS are used for styling and UI controls.
- Rspack, through Meteor's `rspack` package, builds the client and server;
  Sass is compiled with `sass-embedded`.
- Formik is used by forms; SimpleSchema and Collection2 validate Mongo
  collections.
- Mocha/Chai tests run through Meteor's `meteortesting:mocha` driver.

Dependency versions and available npm scripts are in `package.json`; Meteor
packages are listed in `.meteor/packages`.

## Application layout and startup

- `client/main.js` imports the shared collection definitions, Bootstrap CSS,
  and mounts `imports/client/containers/App.js` into `#root`.
- `server/main.js` loads server publications and configures accounts, roles,
  and server startup behavior.
- `imports/client/components/` contains reusable React UI; `containers/`
  contains route-level pages; `forms/` contains forms; `modules/` contains
  client state and helpers.
- `imports/modules/` contains shared Mongo collections, schemas, permissions,
  and constants.
- `imports/server/modules/` contains server publications and utilities;
  `server/methods/` contains Meteor method implementations.
- `server/test/` holds server-focused tests; `imports/main.test.js` contains
  Meteor's basic app tests.

## Routing and page composition

`imports/client/containers/App.js` composes the Redux `Provider`, React Router,
and `DatabaseProvider`. Routes are declared in `DefaultContainer`; the
standalone print route has its own container. The database provider uses
`withTracker` to subscribe to route-dependent data and exposes shared values
through `AppContext`.

Routes are client-side paths. When adding a route, also check the deployment
web-server configuration: `App.js` explicitly notes that deep links may need
to be allowed by nginx.

## Data and state flow

Mongo collections are declared in `imports/modules/collection.js` and shared
between client and server. Server publications define which documents and
fields a client can see; permission selectors live in
`imports/modules/permissionQueries.js`. Client subscriptions populate
Minimongo, and `withTracker`/`react-meteor-data` reads that reactive data for
React.

Mutations and server-side operations generally go through Meteor methods in
`server/methods/`. Redux is used for client-side application/UI state and
feature workflows, not as the source of truth for persisted Mongo documents.
The store is configured in `imports/client/modules/store.js`; reducers are
combined in `rootReducer.js` (auth, color books, errors, page, pattern, pattern
images, search, and sets). Redux Thunk handles asynchronous action flows.

## Image processing and uploads

The previous image code used Jimp 0.9.8, whose image-processing dependencies
were flagged as vulnerable. Updating to Jimp 2.3.1 failed in Meteor with
`Cannot find module '@jimp/plugin-print/load-font'`; adding the print plugin
directly did not resolve it. A custom Jimp assembled from core, codecs, and
resize/rotate plugins (without print support) got past that import, but the
Meteor app then exposed other bundling/runtime failures: Node filesystem code
was loaded in the browser, and Jimp's `file-type` dependency could not be
resolved on the server, even after adding it directly. The custom build also
failed the preview test, so it was abandoned as part of the Jimp replacement
work in [issue #136](https://github.com/Shelagh-Lewins/twisted-threads-2/issues/136).

Related upstream reports are [Jimp #1325](https://github.com/jimp-dev/jimp/issues/1325)
(the same `plugin-print/load-font` error in Jest),
[Meteor #14402](https://github.com/meteor/meteor/issues/14402) and
[Meteor #13436](https://github.com/meteor/meteor/issues/13436) (package
`exports` resolution), and [Meteor PR #13520](https://github.com/meteor/meteor/pull/13520)
(proposed `exports` support). These are related reports, not confirmation of
the exact root cause in this app.

The current implementation removes Jimp and separates image processing by
environment:

- Browser Canvas scales and rotates pattern previews before they are sent to
  the server; previews are generated vertically but displayed horizontally.
- On the server, `image-size` checks image dimensions before Sharp decodes and
  validates the actual image content.
- Pattern-image uploads go to per-user `.staging/` S3 keys first. The server
  checks size, format, and decoded pixel limits before copying valid uploads
  to generated permanent keys. Invalid or orphaned objects are cleaned up
  directly or through the durable S3 cleanup queue.
- Pattern previews are validated on the server and stored in S3.

## Search and filtering starting points

- The navbar autocomplete is `imports/client/components/Search.js`. It
  dispatches actions from `imports/client/modules/search.js` and subscribes to
  `search.patterns`, `search.users`, and `search.sets`.
- Those publications are in
  `imports/server/modules/searchPublications.js`; their results use isolated
  client collections declared in `imports/modules/searchCollections.js`.
  Publications apply the shared permission queries. Current matching uses
  escaped, case-insensitive regular expressions; do not assume the text
  indexes created at startup mean these publications use Mongo `$text`.
- The existing all-patterns page is
  `imports/client/containers/AllPatterns.js`. It combines
  `PatternFilterForm`, `PaginatedList`, and `PatternList`. Filtering and
  pagination are passed to the `patterns` publication in
  `imports/server/modules/publications.js`; page number is represented in the
  URL query string.
- `PatternFilterForm` also provides page-scoped text search on All Patterns,
  New Patterns, and a user's Patterns tab. The term is stored as the `search`
  URL query parameter, searched against pattern names and matching tag names
  on the server, and preserved when pagination changes. Each page's existing
  publication scope remains in force. The `patternCount` publication and the
  page publications use the same selector, so pagination totals match the
  visible results. The separate `pattern.getPatternCount` method also uses the
  shared selector and serves the account's pattern-limit check. The
  navbar search dropdown's first action opens All Patterns with its current
  term prefilled, where the user can refine results with the filters.
- Pattern-list filters also include multi-select tablet-hole values (2, 4, 6)
  and pattern types from `ALLOWED_PATTERN_TYPES`. Empty selections mean no
  restriction. Keep these selectors in `getPatternFilter` so all list
  publications and counts stay aligned.
- Page publications add a short membership field to their rows in Minimongo.
  Containers read only rows bearing the active page's field and wait for the
  page, preview, and owner subscriptions before displaying cards. The server
  caps pattern pages at the largest page size offered by the UI. Invalid page
  numbers are normalized before querying. Automatic corrections replace the
  current history entry. Both page and count failures use the listing's
  retry action. A count failure keeps the loaded cards visible.
- For public All Patterns and New Patterns, the listing indexes put visibility
  first and the complete sort, including the ID tie-breaker, before the tablet
  range. On a disposable copy of the December 2026 database dump, MongoDB
  examined 60 documents for a 60-row first page on both routes, down from 4,753
  under the existing index set. The existing filter-first indexes remain
  available for other query shapes.
- Counts use MongoDB's count operation. Viewers share an observer for public
  patterns. Signed-in viewers also share an observer for their own private
  patterns across sessions. The observers watch fields that affect list
  membership, batch invalidations, and refresh active counts. Identical counts
  in flight are reused. Observers stay warm for 30 seconds between subscriptions
  and stop when idle.
- Missed-hole and idle-pick filters use the derived `hasMissedHole` and
  `hasIdlePicks` fields. A missed hole is any `-1` thread index in the main
  threading or either border; an idle pick is any stored weaving instruction
  with `numberOfTurns === 0` in the main chart or either border.
- The colour-count range filter uses the stored `threadColorCount` field rather
  than recalculating colours during searches. Shared thread-reference counting
  is in `imports/modules/threadColorCounts.js`; it includes main and border
  threading, excludes empty holes and weft, and counts normalized palette hex
  values once. Pattern details use the same normalized-hex summary to aggregate
  thread counts when duplicate palette entries have the same colour. Pattern
  loading replaces malformed or missing palette colours with black in Redux,
  reports each palette index and original value, and leaves saved pattern data
  unchanged. Black is also used when counting those references. Palette edits
  accept only `#RGB` and `#RRGGBB` on both the client and the server. Pattern
  writes keep the derived search fields current. The range is applied by the same
  server selector as the other list filters.
- Relative chart edits carry the values the editor is about to toggle. The
  server rejects the edit if those values have changed. A change to unrelated
  values, such as turn counts during a direction toggle, can still be saved.
  The client submits toggles in order and reconciles the chart with Minimongo
  once pending edits settle.
  Positional edits carry the chart layout revision the editor is displaying.
  Adding or removing a row or tablet increments that revision in the same
  write as the layout change. Existing charts start at revision zero.
  The editor refreshes a changed layout when idle and keeps its controls
  mounted but disabled while a layout change saves. If an edit fails, it
  waits for submitted edits to settle and rebuilds from Minimongo. Local
  tablet guides survive rebuilds of the same layout. A dismissed palette
  warning stays hidden for the same pattern until the reported repairs change.

## Thread color count backfill

Existing patterns need a one-time backfill before the colour-count, missed-hole,
and idle-pick filters can return complete results. The script
`.scripts/backfillThreadColorCount.sh` invokes `mongosh`, loads the shared
derived-field helpers, and processes patterns with a cursor and bounded
`bulkWrite` batches. It does not run on app startup or during search. It is
safe to run in dry-run mode first, and live writes require both `--apply` and
`--confirm-live`. The script recalculates all three derived fields for every
pattern, updates only missing or incorrect values, and can be rerun to finish
an interrupted migration or repair stale fields. Writes compare both source
and derived fields against the snapshot used for calculation. Verification
rereads and retries conflicting records so a concurrent edit cannot be
overwritten by an older calculation. Install MongoDB Shell (`mongosh`) on the
local machine before running it.

Set `MONGODB_URI` and `MONGODB_DATABASE` in the shell, then test against the
local database:

```sh
export MONGODB_URI='mongodb://127.0.0.1:3001'
export MONGODB_DATABASE='meteor'
bash .scripts/backfillThreadColorCount.sh --target local --dry-run
bash .scripts/backfillThreadColorCount.sh --target local --apply
```

For the live database, keep the SSH tunnel active and point the URI at its
forwarded local port. Run a dry run before applying:

```sh
export MONGODB_URI='mongodb://127.0.0.1:4321'
export MONGODB_DATABASE='<live-database-name>'
bash .scripts/backfillThreadColorCount.sh --target live --dry-run
bash .scripts/backfillThreadColorCount.sh --target live --apply --confirm-live
```

Use the appropriate authentication options in `MONGODB_URI` without putting
credentials in tracked files. Confirm the selected database and dry-run output
before applying changes.

For a new search/filter page, decide whether it needs a new page-level query
and publication or can reuse these flows. Keep permission checks server-side,
and inspect the published fields, pagination/count behavior, and existing
loading state before extending a query.

## Adding a list or filter page

Use the all-patterns page as the closest end-to-end example:

1. Add the page component and register its route in
   `imports/client/containers/App.js`. If it belongs in the main menu, add its
   item to `imports/client/components/MainMenu.js`. Check the deployment
   web-server configuration for direct navigation to the new path.
2. Follow the page's data pattern. `AllPatterns.js` reads filters and page size
   from Redux, reads the current page from the URL query string, subscribes
   through `withTracker`, and renders `PatternFilterForm`, `PaginatedList`,
   and `PatternList`. The filter form validates its inputs, submits the complete
   filter state, and resets pagination when filters change. Page number is encoded
   as `?page=...`; `changePage` is in `imports/client/modules/page.js`.
3. If the query needs new filter state, extend the existing filter action and
   reducer state in `imports/client/modules/pattern.js`. Pass the filter and `{ skip, limit }`
   to the publication. Keep the publication's selector and fields narrow.
4. Validate publication arguments with `check`, combine the filter with the
   appropriate permission query, and apply sorting/pagination in
   `imports/server/modules/publications.js`. For patterns, shared filter
   construction is in `imports/server/modules/utils.js`.
5. Keep the list and count publications on the same selector. If a new
   selector field affects membership, include it in the observer projection in
   `imports/server/modules/patternCount.js` so its changes refresh the count.
6. Add focused coverage alongside the existing publication, method, or
   utility tests. Relevant examples are
   `server/test/01 publications.test.js`,
   `server/test/02 methods.pattern.test.js`, and
   `server/test/10_utils.test.js`.

This is a reference flow, not a requirement to put every new page's state in
Redux or to reuse the pattern publication. Choose the smallest fitting
approach, but preserve URL behavior, authorization, result fields, and count
parity where applicable.

## Conventions and gotchas

- React code includes both class and function components. Route pages commonly
  combine `connect` with `withTracker`; forms may use Formik and connect
  directly. Follow the nearest working example rather than assuming one style
  is used everywhere.
- Treat publications and methods as server trust boundaries. Validate
  arguments with Meteor `check` helpers, derive access from `this.userId`, and
  reuse `getPatternPermissionQuery`, `getSetPermissionQuery`, or
  `getUserPermissionQuery` where they fit. Do not rely on client-side filtering
  to protect private data.
- Publications expose selected fields, not necessarily full Mongo documents.
  Update the field allowlist when the UI needs additional data, and avoid
  publishing sensitive or unnecessary fields.
- Server code uses Meteor 3's asynchronous Mongo APIs in many places
  (`fetchAsync`, `findOneAsync`, `countAsync`, `updateAsync`). Prefer these
  patterns for new asynchronous server code.
- The search dropdown is not a full search-results page. Its dedicated result
  collections isolate search documents from normal subscriptions, and its
  current matching logic is regex-based; a new page may need a distinct query,
  result shape, pagination strategy, and indexes.
- Adding a client route may also require a deep-link change in the nginx
  configuration on the target host (the active path is noted in `App.js`).
  This repository has an archived nginx sample under `.deploy/`, not
  necessarily the active configuration; confirm the target environment.

## Local development and tests

- `npm start` starts Meteor; `./run_meteor.sh` loads `.env-test` and starts
  Meteor with trace warnings.
- `./test_meteor.sh` runs the Meteor Mocha suite. Pass a test-name grep string
  to run a focused subset, for example `./test_meteor.sh "pattern.edit"`.
- `npm run test-app` runs Meteor's full-app test mode.
- `.env.template` documents environment settings; `run_meteor.sh` sources
  `.env-test`. Keep credentials out of tracked files.
- ESLint configuration is in `.eslintrc.json`; `package.json` currently has
  no lint or build script.

Run the narrowest relevant tests after a change. Check the current scripts and
test setup before choosing a command because Meteor test commands can run in
watch mode.

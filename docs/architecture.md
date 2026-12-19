# Twisted Threads architecture

This guide describes the current code, rather than the historical migration
notes in `PROJECT_SUMMARY.md`. Check the referenced source when behavior matters;
the implementation is authoritative.

## Technology

- Meteor 3.3.2 (`.meteor/release`) provides the application runtime, MongoDB
  access, accounts, methods, and publications.
- React 18 is the UI layer. React Router DOM 5 handles client-side routes.
- Redux 5 with React-Redux and Redux Thunk holds application and UI state.
- Bootstrap 5, Reactstrap, and SCSS are used for styling and UI controls.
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
  publication scope remains in force, and `pattern.getPatternCount` uses the
  same search filter so pagination totals match the visible results. The
  navbar search dropdown's first action opens All Patterns with its current
  term prefilled, where the user can refine results with the filters.
- Pattern-list filters also include multi-select tablet-hole values (2, 4, 6)
  and pattern types from `ALLOWED_PATTERN_TYPES`. Empty selections mean no
  restriction. Keep these selectors in `getPatternFilter` so all list
  publications and the count method stay aligned.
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
  unchanged. Black is also used when counting those references. Pattern writes
  keep the derived search fields current. The range is applied by the same
  server selector as the other list filters.

## Thread color count backfill

Existing patterns need a one-time backfill before the colour-count, missed-hole,
and idle-pick filters can return complete results. The script
`.scripts/backfillThreadColorCount.sh` invokes `mongosh`, loads the shared
derived-field helpers, and processes patterns with a cursor and bounded
`bulkWrite` batches. It does not run on app startup or during search. It is
safe to run in dry-run mode first, and live writes require both `--apply` and
`--confirm-live`. The script recalculates all three derived fields for every
pattern, updates only missing or incorrect values, and can be rerun to finish
an interrupted migration or repair stale fields. Install MongoDB Shell
(`mongosh`) on the local machine before running it.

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
   and `PatternList`. The filter form validates its inputs, dispatches filter
   actions, and resets pagination when filters change. Page number is encoded
   as `?page=...`; `changePage` is in `imports/client/modules/page.js`.
3. If the query needs new filter state, add its actions, reducer state, and
   updates in the relevant client module (pattern filters live in
   `imports/client/modules/pattern.js`). Pass the filter and `{ skip, limit }`
   to the publication. Keep the publication's selector and fields narrow.
4. Validate publication arguments with `check`, combine the filter with the
   appropriate permission query, and apply sorting/pagination in
   `imports/server/modules/publications.js`. For patterns, shared filter
   construction is in `imports/server/modules/utils.js`.
5. Keep the count method aligned with the publication selector: pagination
   relies on `pattern.getPatternCount` in `server/methods/pattern.js` counting
   the same visible, filtered records that the publication can return.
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

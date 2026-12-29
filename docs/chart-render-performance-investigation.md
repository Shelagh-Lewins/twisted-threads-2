# Chart render performance investigation

## Fixes to carry forward to `c538512`

Both fixes belong in [`App.js`](../imports/client/containers/App.js).

1. Set `useTransitions={false}` on `BrowserRouter`. React Router 7 otherwise
   schedules route updates with `React.startTransition`. The controlled test
   below brought both slow navigations under 0.7 seconds with this setting.
2. After the detail subscription is ready, rebuild the chart whenever Redux
   has unready data or `loadedPatternId` differs from the requested pattern ID.
   The shared `isLoading` flag still drives the loading display. An unrelated
   page can change that flag, so the chart data check uses its own readiness
   and identity. Preserve the layout-revision refresh and its pending-edit
   guard when Redux already holds the requested pattern.

Apply these changes on top of `c53851221ef4e4dd9dc36026041c3d96393712eb` with its
Rspack configuration and direct `react-router` imports. The classic-bundler
Router shim, dependency changes made for isolation, and temporary console
diagnostics were part of the investigation. The remaining review findings
about view-level readiness and summary-only documents are follow-up work.

The Rspack build on `c538512` with both fixes started successfully using a
separate local database. The three route URLs and their JavaScript assets
returned HTTP 200. Targeted ESLint and six chart-loader assertions passed.
Browser timing with the original pattern data on the Rspack build remains to
be checked. The timings below came from the intermediate investigation build.

## Reported behavior

Opening an individual pattern and then its Interactive Weaving Chart took
roughly 5-6 seconds locally. The delay was reported in both Chrome and
Firefox, in development and with Meteor's `--production` test mode. The same
chart had previously loaded quickly in local development; the deployed
production site was also reported as fast.

More specifically, loading the large pattern and its weaving design takes
about 1-2 seconds, but opening the Interactive Weaving Chart and closing it
each take 4 seconds or more. This points the investigation toward chart
mount/unmount and route-transition work, rather than pattern data loading
alone.

The follow-up narrowed the slow paths to clicking a card in All Patterns to
open pattern detail and clicking Interactive Weaving Chart from that page.
Direct page loads were reported as normal. The A/B test below covered those
two clicks. The earlier report about closing the chart still needs a retest.

## Router transition A/B test

The test used the local Meteor build in a signed-out browser session. All
Patterns was filtered to `2Loch 40 Brettchen symm Mitte`
(`gd77k5Y7TaiQc7fnR`). The interactive chart had 56 rows and 2,240 cells.
Each setting was tested three times on the same pattern, timing from the click
until the destination chart was present and had a chance to paint.

| Navigation | Default Router scheduling | `useTransitions={false}` |
| --- | ---: | ---: |
| All Patterns → pattern detail | 5.33 s median (0.55–5.34 s) | 0.57 s median (0.52–0.62 s) |
| Pattern detail → Interactive Weaving Chart | 5.35 s median (5.25–5.35 s) | 0.35 s median (0.34–0.35 s) |

The URL changed within a few milliseconds in both settings. Restoring the
default brought back the delay on both clicks (5.31 s and 5.25 s respectively).
Manual testing after reapplying the opt-out also felt substantially faster.

React Router 7's `BrowserRouter` wraps its internal navigation updates in
`React.startTransition` by default. The A/B test isolates that scheduling as
the trigger for the observed delay. The exact work React waits for or repeats
before the chart appears remains unknown. The route-aware database provider is
a candidate for follow-up because it runs Meteor calls, MiniMongo queries, and
Redux dispatches during route renders, including navigation between views of
the same pattern. [React Router's transition documentation](https://reactrouter.com/explanation/react-transitions)

### Recommendation

Keep `<Router useTransitions={false}>` in
[`App.js`](../imports/client/containers/App.js) for this migration. It is a
supported opt-out and applies to all Router navigation. Expensive destination
renders can block input while React completes them. The application source
currently has no explicit `Suspense` or `ViewTransition` usage. Before release,
smoke-test browser Back and Forward, switching between patterns, and opening
and closing the chart while signed in. Investigate the database provider
separately if delays persist or Router transitions are needed later.

## Stale pattern data found during the investigation

Console diagnostics for pattern `gd77k5Y7TaiQc7fnR` showed that the route ID and
subscribed document ID matched, and the document had a pattern design. However,
Redux still had the previous `loadedPatternId` (`N52TmtTKazz2iSje8`),
`patternDataReady` was false, and the shared `isLoading` flag was false.
`App.js` gated `savePatternData` on that shared flag, so it skipped building
chart data for the selected pattern.

The exact component that cleared the shared flag has not been confirmed. A
competing loading-state update is consistent with the evidence; for example,
`RecentPatterns` clears the same global flag with a delayed timeout. The loader
now checks whether Redux has ready data for the requested pattern ID and builds
the data when it does not, regardless of the shared loading flag. It still
clears the loading indicator once the subscription is ready. Targeted ESLint
and whitespace checks pass; runtime retesting is still needed.

This fixes the diagnosed stale/missing chart-data path, but does not establish
the cause of the separate 4-second chart open/close delay.

## Forward-isolation results

- Starting from `a4312f2`, upgrading only Meteor Collection2/SimpleSchema and
  npm `simpl-schema` to the versions used by `9bc3c2c` still loaded the chart
  quickly. `react-markdown` was left unchanged. These schema dependency changes
  alone are not sufficient to reproduce the slowdown.
- With those schema upgrades retained, applying the React Router 7 migration
  from `9bc3c2c` made loading slow again while still using Meteor's native
  bundler. This shows the Router migration group is sufficient to reproduce
  the issue without Rspack; it does not identify which part of that group is
  responsible.
- Changing only `reactRouter.js` from React Router's development CommonJS
  entry to its production CommonJS entry did not improve loading. The
  development entry itself is not sufficient to explain the delay.

## Commit boundary established

The known-fast and known-slow revisions are adjacent:

- `a4312f20f13ed63136d2e6a83c2f4e6ee4308dd4` (`[issue-136] replace reactstrap with react-bootstrap to unblock React upgrade`) was tested and loaded normally.
- `9bc3c2cfaf14b9ac0ba748a367d259d2a9d967ad` (`[issue-136] further updates`), whose parent is `a4312f2`, was tested and loaded slowly.
- `c53851221ef4e4dd9dc36026041c3d96393712eb` later added Rspack.

The app was also tested with Rspack disabled while retaining the code from the
later commits; it started after temporary compatibility adjustments and
remained slow. This indicates Rspack is not required to reproduce the delay.
That fallback test was not a clean commit comparison: it used Meteor's
`nodsec:scss`, excluded Rspack-generated files, and locally adjusted a React
Router HMR check to let Meteor's classic bundler load it.

## Changes at the fast/slow boundary

The principal change in `9bc3c2c` is the React Router migration:

- `react-router-dom` / React Router 5.3.4 was replaced with `react-router` 7.18.8.
- `App.js` changed from `Switch` and `Route component` declarations to nested
  `Routes`, `Route element`, and `Outlet` declarations. Pattern and user tabs
  that used optional route parameters became separate routes.
- New `imports/client/modules/routerCompat.js` recreates `withRouter`,
  `history.push` / `replace`, and the route props expected by existing pages.
  New `imports/client/modules/reactRouter.js` re-exports the Router APIs.
- Router imports were updated in `MainMenu`, `Navbar`, `PatternFilterStateSync`,
  `PatternFilterForm`, pattern/list summary components, and route containers.
  Behavior-level call-site changes include the React Router 7 `matchPath`
  signature in `MainMenu` and replacing `useHistory` with the compatibility
  history hook in filter components. Most other edits are import changes.
- `App.js` also updated its `matchPath` call to the new signature; its
  pattern-subscription and `savePatternData` logic was otherwise substantially
  unchanged.

`reactRouter.js` explicitly selected React Router's development CommonJS entry.
Switching only to the production CommonJS entry did not improve loading, so
this entry choice is not the cause by itself.

Other changes in `9bc3c2c` that should remain separate test variables:

- Meteor Collection2 changed from 4.1.5 to 5.0.1, and SimpleSchema from 2.0.0
  to 3.0.0.
- The npm `simpl-schema` dependency changed from 1.13.1 to 3.4.9.
- `react-markdown` was removed.

No chart-rendering implementation was changed in `9bc3c2c`; the chart
container's change there is its Router imports.

## Original isolation plan

Start at the known-fast `a4312f2` revision and add changes from later commits
forward, testing the same pattern, local data, browser, and build mode after
each step. Use a disposable branch or worktree so the known-good checkout and
its data remain undisturbed. Do not compare a development build with
`--production`.

1. Record the baseline timing on `a4312f2`.
2. Apply only the Collection2 and SimpleSchema version upgrades from
   `9bc3c2c`, leaving the `react-markdown` dependency unchanged, and retest.
   This was tested and remained fast.
3. Apply the Router migration from `9bc3c2c` and retest. This was tested and
   loaded slowly. Treat the package
   change, compatibility helpers, consumer updates, and `App.js` route rewrite
   as one initially coherent step: the old Router APIs are not available in
   React Router 7, so applying those pieces individually may not leave a
   runnable app.
4. Since the Router step introduced the delay, isolate the route tree and
   compatibility wrappers. The development-versus-production CommonJS entry
   was tested and made no difference.
5. Add the Rspack changes from `c538512` last and retest.

Measure chart navigation separately from pattern-data loading. Add temporary
timing marks around the chart route transition, the Interactive Weaving
Chart's first React commit, and its unmount/return transition. Since the
pattern and weaving design load faster than opening or closing the chart,
timing `savePatternData` is secondary unless those marks show it runs during
the chart transition. This distinguishes route-transition work from chart
rendering without relying on summed inclusive profiler rows.

The Router transition A/B test above supersedes the plan to isolate the route
tree and compatibility wrappers first. Timing individual operations remains
useful if the underlying scheduling interaction needs investigation.

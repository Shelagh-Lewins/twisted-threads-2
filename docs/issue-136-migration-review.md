# Issue 136 migration summary and review

Reviewed the four commits in `f31a57c..ade5c64` and the pre-merge follow-up
on `issue-136-4-updates-main`. The committed range covers 165 files, including
the npm lockfile and 68 SCSS files.

## Changes by commit

| Commit | Changes |
| --- | --- |
| `a4312f2` | Upgrades React and React DOM from 18.3.1 to 19.3.1 and replaces Reactstrap with React-Bootstrap 2.10.10. Migrates buttons, links, close controls, spinners, alerts, form controls, and grid props. Updates password-form layout and moves the Patreon link to a plain external anchor. |
| `9bc3c2c` | Upgrades React Router from 5.3.4 to 7.18.8. Replaces `Switch` with `Routes` and `Outlet`, makes pattern and user tabs explicit, and adds an adapter for legacy `history`, `location`, and `match` consumers. Updates the account and login links for route-relative navigation. Upgrades Collection2 from 4.1.5 to 5.0.1, Meteor SimpleSchema from 2.0.0 to 3.0.0, and npm `simpl-schema` from 1.13.1 to 3.4.9. Removes the unused `react-markdown` dependency. |
| `c538512` | Adopts Meteor's Rspack integration, explicit client and server entry points, direct React Router imports, the SWC JSX transform, and Sass Embedded. Converts Sass imports to `@use`, exposes list dimensions through CSS custom properties, styles pagination links, and reserves scrollbar space. Uses page or subscription readiness in Home, Recent Patterns, All Patterns, New Patterns, User, and Set, reducing their dependence on Redux's shared pattern loading flag. Moves weaving-cell autofocus into an effect with cleanup. |
| `ade5c64` | Disables React Router navigation transitions and rebuilds chart data when the ready Redux data belongs to a different pattern or has been invalidated. Preserves the newer-layout refresh and its pending-edit guard. Records the performance experiment and its limits. |

The Rspack commit explicitly registers the nine server method modules from
the server entry point, adds a full-app method-registration smoke test, and
wraps the S3 presigned POST helper so the image tests can stub a mutable object.
The branch also updates the dependency lockfile, stack documentation, and
generated-build ignore rules. The existing Meteor release file specifies
`METEOR@3.6.4`. See [the Rspack configuration](../rspack.config.js),
[server entry point](../server/main.js),
[S3 wrapper](../server/modules/s3PresignedPost.js), and
[chart performance investigation](chart-render-performance-investigation.md).

## Implemented before merge

| Original finding | Follow-up |
| --- | --- |
| **P2 · Cached summaries could reach the chart builder** | The route loader exposes a pattern only after the detail subscription is ready and the document has both `patternDesign` and `threading`. A ready subscription with only a summary displays the unavailable state. [Route state](../imports/modules/patternRouteData.js) |
| **P2 · Returning to a pattern could show unavailable while its subscription was pending** | Pattern detail, interactive weaving, print view, and the navbar use the route provider's readiness. The duplicate pattern loading action shared with the auth reducer was removed. Keyboard handlers stay safe while detail is pending. The existing layout refresh and pending-edit guard remain in the loader. [Database provider](../imports/client/containers/App.js) |
| **P3 · Home preview widths stayed at their initial measurement** | Home registers and removes the same resize callback, and preview sizing uses a one-card fallback for narrow containers or missing CSS dimensions. [Home](../imports/client/containers/Home.js) · [Preview sizing](../imports/client/modules/getListPreviewDimensions.js) |
| **P3 · Rspack build and deploy requirements were missing from the runbook** | The README points to the actual Meteor release, uses `meteor npm ci`, and records the Eagle checks for Passenger's Node version and Nginx serving the generated stylesheet. [README](../README.md#deploy-to-the-eagle-test-server) |

## Re-review fixes

### Chart refresh when server inputs change

Redux keeps a snapshot of the server fields used to build the chart, including
the pattern design, threading, palette, orientations, borders, tablet guides,
dimensions, and layout revision. A same-revision cell change now refreshes the
chart. Unchanged chart inputs reuse the existing chart when switching views.
Pending local edits defer refreshes until the last edit settles, when the
callback compares against the latest detail document and preserves the prior
forced reload after edit failures. [Chart source](../imports/modules/patternChartSource.js) ·
[Loader](../imports/client/containers/App.js) · [Edit settlement](../imports/client/modules/pattern.js)

### Pattern-specific weaving progress

The interactive chart is keyed by pattern ID. It restores the selected
pattern's saved row when detail arrives, including on browser Back, and
cancels scheduled scrolling on unmount. [Interactive chart](../imports/client/containers/InteractiveWeavingChart.js)

### Failed detail subscriptions

A failed detail subscription shows a shared error with a **Try again** action
in pattern detail, the interactive chart, and print view. The subscription is
owned by the current pattern and retry attempt. Late callbacks from a stopped
attempt are ignored. A ready subscription containing only a summary still
shows the unavailable state. [Subscription and retry](../imports/client/modules/usePatternSubscription.js)

## Maintainability and release checks

- The Router adapter keeps the route migration readable and limits changes to
  legacy class components. Keep it narrow and remove redundant `withRouter`
  wrappers when the affected pages move to the native hooks.
- The page-local loading changes are worth keeping. All Patterns and New
  Patterns now render nearly identical error, retry, spinner, and pagination
  UI, with similar markup in the User patterns tab. Extract that shared
  presentation when those flows next change. Keep request parameters and
  subscription ownership with each page.
- Keep the transition opt-out. The recorded A/B test reproduced the delay
  when the default was restored. The current app has no explicit Suspense or
  View Transition usage that calls for re-enabling it. The database provider
  still mixes route reads, subscriptions, method calls, and Redux writes.
  Separate those responsibilities if repeat work is measured or if route
  transitions are needed later. The follow-up removes the duplicate
  `setsForUser` subscription and registers pattern-related subscriptions in
  the reactive computation so they follow the current pattern.
- Keep the explicit server imports and the full-app wiring test. The present
  smoke test covers one auth method. A staging pass should also exercise
  pattern edits, creation and copying, image upload and preview generation,
  and reads and edits of older patterns under the upgraded validators.
- Move function-component defaults into parameters when touching those
  components. A local React 19 check with the automatic JSX runtime skipped
  `defaultProps`. `AddTabletsForm` still declares its limit that way. Its
  current `Threading` caller supplies a limit for both the main pattern and
  borders, so this is a maintenance risk for future callers. See
  [the form](../imports/client/forms/AddTabletsForm.js) and
  [the caller](../imports/client/components/Threading.js).
- Exercise browser Back and Forward with filters, direct account and pattern
  tab URLs, fast switches between patterns, opening and closing the chart
  while signed in, and narrow layouts. These cover the places where the
  Router, loading, and Bootstrap changes overlap.

## Dependency follow-up

- Keep the tested lockfile for this merge. The available Rspack and SWC
  updates fit the current version ranges. Review them together in a separate
  toolchain update and rerun lint, the production build, and the chart smoke
  test. Treat the React Router 8, ESLint 10, and Babel runtime 8 upgrades as
  separate major-version changes. [npm outdated documentation](https://docs.npmjs.com/cli/outdated/)
- On 28 December 2026, `meteor npm audit --omit=dev` reported four moderate
  findings in the `js-beautify` dependency chain and zero high or critical
  findings. npm suggested downgrading from 2.x to 1.15.4, which uses different
  versions of `editorconfig` and `glob`. An isolated lockfile with 1.15.4
  still reported the same four moderate findings. Keep `js-beautify` on 2.x
  for this migration and track the advisories separately. Verify that pattern
  exports can still be reimported before adopting a future formatter change.
  [Pattern export code](../imports/client/modules/patternAsText.js)

## Verification

- The branch's browser checks and tests passed as reported by the maintainer.
- `meteor npm run lint` and `git diff --check f31a57c HEAD` passed in review.
- `meteor build --server-only --directory` completed. Rspack flagged the
  approximately 1.31 MiB JavaScript and 333 KiB CSS assets before transfer
  compression. Track cold load size independently from the fixed chart clicks.
- The packaged server started on a separate empty local MongoDB following
  `npm install --omit=dev` and `npm prune --omit=dev`. It served the All
  Patterns page and stylesheet, and `auth.getUsersForPage` responded over DDP.
  Passenger, real S3 operations, and the browser edge cases above remain
  staging checks.
- After the pre-merge fixes, the Meteor server suite reported 403 passing
  tests against a separate database. Four targeted route-state tests also
  passed under Node, along with checks for the loader's rebuild decisions and
  preview sizing. A read-only check found both required detail fields in all
  47,919 patterns in the original local database. Lint and the production
  build passed again.
- With the re-review fixes, the Meteor server suite reported 411 passing
  tests, including eight chart-source and route-state regression cases.
- Browser checks on the follow-up confirmed a chart rebuild after a simulated
  same-revision update in the browser cache and chart reuse when switching
  views with identical inputs. Switching from a 56-row chart to a 12-row chart
  and going Back restored their independent saved rows. A simulated detail
  subscription error recovered on retry, and a late error from the previous
  attempt left the recovered chart in place. These simulations used a local,
  signed-out browser session.
- On the 2,240-cell pattern used in the original investigation, three local
  runs took 545–814 ms from All Patterns to detail and 263–357 ms from detail
  to the interactive chart with the saved row visible. Eagle deployment
  checks remain pending.

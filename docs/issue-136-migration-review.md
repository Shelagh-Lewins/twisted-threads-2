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

- The Router adapter preserves the route props existing pages use. See the
  [post-release checklist](#post-release-follow-up) for its removal.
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
- Keep the active server method imports and the full-app wiring test. The
  test covers an auth method and verifies that the retired preview migration
  methods are unavailable.
- Repeat the Eagle smoke test on the production candidate after the changes
  below.

## Dependency follow-up

- Keep the tested app lockfile for this release. The
  [post-release checklist](#post-release-follow-up) covers toolchain upgrades.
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
  The Eagle smoke test later covered Passenger and real S3 operations.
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
  to the interactive chart with the saved row visible.

## Eagle test result

The 29 December 2026 deploy built and uploaded the bundle, but installed its
server dependencies with Node 22.23.5 and got a Passenger administration
HTTP 500 during both the restart and the rollback restart. The bundle
required Node 26.15.1. The active release had reverted to the legacy bundle.
Running Passenger status with elevated privileges succeeded.

On Eagle, the maintainer installed Node 26.15.1 alongside Node 22, reinstalled
the new bundle's dependencies, and set the test site's `passenger_nodejs`
directive. Nginx reloaded after the symlink switch. The immediate restart
command got a connection reset, but a subsequent request returned HTTP 200
and the running Passenger process was verified in the new release directory
with the Node 26 executable.

The initial CSS request returned HTTP 403. The old Nginx allowlist matched
root-level CSS and JavaScript names with 40-character hashes. Rspack's
`/build-chunks/main.<hash>.css` fell through to the default `deny all`.
A narrow location for that stylesheet inherited Passenger and returned
HTTP 200. The packaged client manifest already mapped the stylesheet URL
to the file, so the Rspack configuration needed no change.

The maintainer reported passing the signed-in chart open and close checks,
Back and Forward navigation with independent saved rows, copying and
editing an older pattern, print view, image upload and deletion, preview
generation, direct URLs, list filtering and narrow layouts. The branch
requires no MongoDB data migration based on the schema review and these
checks.

## Before production

### Eagle and production configuration

| | Eagle2025 test host | Dedicated production host |
| --- | --- | --- |
| Apps on the host | Twisted Threads shares Passenger with other apps. | The host serves Twisted Threads only. |
| Node installation | Keep Twisted Threads on its tested, version-specific binary at `/opt/node-v26.15.1-linux-x64/bin/node`. The other apps keep their existing runtimes. | Use one machine-wide Node installation. Upgrade it manually when the candidate bundle requires a different version. |
| Nginx setting | Keep the existing `passenger_nodejs /opt/node-v26.15.1-linux-x64/bin/node;` in the Twisted Threads HTTPS site block. | Set `passenger_nodejs` explicitly to the absolute path of the global Node binary. Use `/usr/local/bin/node` only if that is the verified path on the host. Keep an existing directive if it already points to the right binary. |
| Stylesheet route | Keep the tested narrow `/build-chunks/` stylesheet rule alongside the default deny rule. | Check the stylesheet URL through the production vhost. Add the corresponding narrow rule if the production allowlist blocks it. |

The consistent part is the explicit `passenger_nodejs` setting in the
Twisted Threads HTTPS site block. Each setting points to the runtime
appropriate for that host. The shared deploy script works with both and
checks the Node version Passenger is actually running before switching
releases.

### Deploy a patch on the current Node runtime

Production runs Node 26.15.1. For a patch that keeps the same Node
version and stylesheet URL pattern, verify the merged candidate on Eagle,
then run `./hippogriff2025_deploy.sh` from the same `master` commit.
The 4.0.1 audit patch deployed through this process without a Node or
Nginx change. See the [deployment result](#packaged-server-audit-patch).

The same-runtime rollback was tested on Eagle during the 4.0.0 release.
The rollback script verifies the restored app process and HTML response.
If rollback occurs, also check that the previous release's stylesheet
returns HTTP 200 with a CSS content type.

### Prepare the production host for a Node upgrade

1. Confirm the active Passenger app root with `sudo passenger-status`.
   Record the active bundle path, its `.node_version.txt`, the runtime of
   its running process, and the production site's Nginx config. Store a
   config backup outside Nginx's included directories, for example in
   `/var/backups`. Record whether the active bundle is a directory or a
   symlink before the first release-directory switch.
2. Read `.node_version.txt` from the **candidate** bundle. The Eagle build
   specified `v26.15.1`. On the dedicated production host, upgrade the
   machine-wide Node installation manually using the host's normal
   installation method. Keep the previous runtime available for rollback.
   Verify `command -v node`, `node --version`, and `npm --version` as the
   deploy user. Install the candidate's server dependencies with the
   matching Node and npm.
3. Confirm the HTTPS site's `passenger_nodejs` points to the machine-wide
   Node executable, for example `/usr/local/bin/node` if that is where
   the host's global install is available.
   If production has the same default-deny policy as Eagle, add the
   following location alongside the existing asset locations. It inherits
   Passenger so Meteor serves the manifest asset. Confirm the URL pattern
   against the candidate manifest.

   ~~~nginx
   location ~ "^/build-chunks/main[.][0-9a-f]{16}[.]css$" { }
   ~~~

   Coordinate the runtime upgrade and bundle switch in the same
   maintenance window so an old bundle does not restart on the new
   runtime. Validate the Nginx config with `sudo nginx -t`, switch the
   bundle, and reload Nginx. Confirm the live app, stylesheet and running
   Passenger process's Node executable. If the upgrade fails, restore the
   previous bundle and machine-wide Node version before reloading.
   Restore the previous `passenger_nodejs` setting if its path changed.

### Shared deployment scripts

Both [Eagle](../eagle2025_test_deploy.sh) and
[Hippogriff](../hippogriff2025_deploy.sh) use the shared
[upload script](../.deploy/common/initiate.sh) and
[remote deployment script](../.deploy/common/work.sh).

- Before building a release for either host, run `meteor npm ci` on the
  computer with the repository checkout. This installs the build
  dependencies from `package-lock.json`. If you already ran it against
  the current lockfile, you can reuse that install. The deploy script
  installs the packaged server dependencies separately on the server.
- Each host's local deployment `.env` sets `SERVER` for SSH and `SITE_URL`
  for the HTTPS verification requests. Set `SITE_URL` to the site's
  canonical HTTPS URL without a path or trailing slash. The check connects
  to Nginx on the deploy host's loopback interface and uses the URL's
  hostname for TLS and virtual-host selection. Update `SITE_URL` when
  the site moves domains. See [the template](../.deploy/.env.template).
- Routine deployments run as the app user. Before installing dependencies
  or switching, the script compares the candidate's required Node version
  with the active bundle's requirement and the version of the actual
  running Passenger executable. If the versions differ or the existing
  app is unavailable, it stops and prints the manual step required.
- The script installs dependencies with the running Node's directory on
  `PATH` and uses `npm ci --omit=dev` with the
  [server shrinkwrap](../.deploy/common/server-npm-shrinkwrap.json) included
  in the archive. The app repository's lockfile covers the separate local
  build dependencies.
- To restart the app, the script updates Passenger's `tmp/restart.txt`
  under the active bundle and makes requests through the local HTTPS
  listener. Use Passenger's default restart-file directory. The script
  checks HTTP 200 and the expected content types for All Patterns and the
  candidate's manifest stylesheet, then verifies the running process's
  release directory and Node executable. On failure, it restores the
  previous bundle and requests another restart. It retains the releases
  for verification and rollback.

### Trial the updated script on Eagle

1. **On Eagle**, verify that the HTTPS site config uses the installed
   Node binary directly. Keep the working stylesheet location.

   ~~~nginx
   passenger_nodejs /opt/node-v26.15.1-linux-x64/bin/node;
   ~~~

   If you already switched to the earlier launcher, restore the direct
   binary path, run `sudo nginx -t && sudo systemctl reload nginx`,
   and load All Patterns. If you added the earlier dedicated sudoers rule,
   remove it with `sudo visudo -f /etc/sudoers.d/twistedthreads-deploy`.
   The current deploy script needs neither helper.
2. **On your computer**, from the local `twisted-threads-2` checkout,
   run `meteor npm ci` if you have yet to install against the current
   lockfile, then run `./eagle2025_test_deploy.sh`. The script should report
   that it verified the new release, its Node runtime and its stylesheet.
3. **On Eagle**, repeat the smoke test and exercise rollback before
   promoting the deployment scripts to production. If the script cannot
   observe a new process after writing `tmp/restart.txt`, check the
   Passenger restart directory and Nginx error log before retrying.

### Finish application and dependency follow-ups

- The obsolete preview migration import, server methods and disabled
  client migration script were removed. The
  [full-app wiring test](../server/test/serverMethods.app-test.js)
  checks that the retired methods are unavailable and an active method
  still responds.
- Audit the generated bundle under `programs/server` separately from the
  app lockfile. The **unpatched 4.0.0** server install on Eagle reported
  eight findings (three moderate, four high, one critical). The patch
  below reports zero server findings. The latest app-lockfile audit
  still reports four moderate findings in the `js-beautify` dependency
  chain. Track those as a separate dependency update.
- Build the final candidate and repeat the Eagle smoke test above with
  the updated deployment scripts. After deploying that candidate to
  production, verify the served release, stylesheet and DDP connection,
  then open a known pattern and its chart. Keep the rollback release
  available through those checks.

### Packaged server audit patch

The 4.0.0 Eagle and production installs shared the critical `tar`
and high `underscore` findings. The patch keeps Meteor at 3.6.4 and
updates the server dependencies after the Meteor build:
`node-gyp` 13.2.0, `semver` 7.8.6, and `underscore` 1.13.9, with
scoped `tar` 8.2.3 overrides for `node-gyp` and
`@mapbox/node-pre-gyp`. [The build step](../.deploy/common/prepare-server-bundle.cjs)
checks the generated pins against the expected Meteor manifest before
copying the audited shrinkwrap into the archive. The deploy command also
stops if `.meteor/release` changes. When upgrading Meteor, first build and
audit an unpatched bundle. If Meteor has fixed the issues, remove the
patch and its release check. If any fixes are still needed, review the
generated pins, regenerate the shrinkwrap, and repeat the bundle tests
before updating the release check.

The local candidate's native rebuilds passed and its server audit
reported zero vulnerabilities. With a disposable MongoDB, the built
bundle served All Patterns and its stylesheet, returned a DDP method
result, and resized and encoded an image with the bundled `sharp`.

Eagle deployed the locked candidate as `20261229155557-VfJOopsL`.
`npm ci --omit=dev` completed the native rebuilds and reported zero
vulnerabilities. The deploy script verified Node 26.15.1 and the
stylesheet. The maintainer confirmed that image upload and preview
generation passed on this Eagle build. The earlier 4.0.0 same-runtime
rollback test still applies because the patch leaves the release switch
and rollback logic unchanged.

On 29 December 2026, 4.0.1 deployed successfully to Hippogriff from
`master` at `41f2b4b`. The first attempt rolled back because deployment
verification used the former hostname, `twistedthreadstest.org`, which
failed TLS certificate validation. The retry succeeded after the local
deployment `.env` was updated to `SITE_URL=https://twistedthreads.org`.
The production install reported zero vulnerabilities for the packaged
server, and the maintainer confirmed that the app loaded and looked
correct. The four moderate app-lockfile findings in the `js-beautify`
chain remain separate follow-up work.

## Post-release follow-up

- **Finish the React Router 7 migration.** Move function components to
  Router 7 hooks. For class components and connected pages, pass the
  specific route values or navigation callbacks they use. Remove
  [`routerCompat.js`](../imports/client/modules/routerCompat.js) after its
  last caller is gone. Keep `useTransitions={false}` during this cleanup.
  Retest filter URLs with Back and Forward, direct pattern and user tab
  URLs, and switches between charts with independent saved rows.
- **Move React 19 function-component defaults into parameters.** Update
  [AddTabletsForm](../imports/client/forms/AddTabletsForm.js) and
  [ThreadCounts](../imports/client/components/ThreadCounts.js) to preserve
  their existing defaults when callers omit props. Check the tablet limit
  for both the main pattern and its borders, and check the thread counts
  on the pattern page and in print view. Class-component defaults can stay.
- **Review dependency upgrades separately.** Review Rspack and SWC updates
  together and rerun lint, the production build, and the chart smoke test.
  Plan React Router 8, ESLint 10 and Babel runtime 8 as independent major
  upgrades. Continue auditing generated Meteor server dependencies
  separately from the app lockfile and carry forward any upstream items
  recorded in the production audit decision. Verify the packaged server
  install and native rebuild again when a Meteor or bundle dependency
  changes.
- **Measure cold-load performance.** Measure compressed transfer sizes and
  cold-load timing on a representative page before choosing any code
  splitting. Record chart navigation timings separately to preserve the
  comparison with the [chart investigation](chart-render-performance-investigation.md).

## Recorded: test-server maintenance — 30 Dec 2026

**Completed:** On Ubuntu 22.04.5, the initial `apt update` could not verify the Passenger repository (`NO_PUBKEY D870AB033FB45BD1`). We verified Phusion’s published signing-key fingerprint (`C6F4 48ED 4BC8 0A4E 9525 7250 D870 AB03 3FB4 5BD1`), installed it in `/etc/apt/keyrings/phusion-passenger.gpg`, and scoped the Passenger source with `signed-by`. A subsequent `apt update` verified the Passenger index without warnings.

The root disk was 96% full; we reduced the systemd journal from about 2.4 GB to 488 MB, leaving about 3 GB free. This permanently discarded older journal history. The cleanup was initially one-time; a persistent journal cap was configured later, as described below.

A simulated regular upgrade initially showed 5 upgrades and no removals. We ran `sudo apt upgrade` interactively; it upgraded `landscape-common`, MongoDB client/tools packages, Node.js, and `tmux`, and restarted services including MongoDB, MySQL, Nginx, and SSH. The reboot-required kernel was `5.15.0-217-generic`; after reboot, that kernel was running. Checks showed no failed units, `mongod`, MySQL, Nginx, and SSH active, and no `dpkg` audit issues.

After fixing the Passenger key, the simulation showed four Passenger packages upgrading from `6.1.1` to `6.3.1`, with no installs or removals. The test site was reported healthy after the Passenger update, and `dpkg-query` confirmed all four packages at `1:6.3.1-1~jammy1`. A subsequent `apt list --upgradable` showed only the six held MongoDB packages.

The cloud-init notice was evaluated: cloud-init reports `configdrive`, and version `26.1-0ubuntu1~22.04.2` includes the CVE fix. Root’s password is locked, SSH password authentication is disabled, and no other users had access. The MOTD notice script was removed; no credential change was indicated.

**Log retention configured on test:** Added `/etc/systemd/journald.conf.d/90-local-size-limit.conf` with `SystemMaxUse=500M`, restarted journald, and vacuumed archived journals. The reported journal usage was `512.0M` with no additional archived data eligible for vacuuming. Added `logRotate: reopen` under MongoDB `systemLog` and `/etc/logrotate.d/mongodb` with daily rotation, a 100 MB size threshold, seven rotations, compression, and a `SIGUSR1` postrotate signal. A forced rotation succeeded: MongoDB remained active, the new `mongod.log` was 2.3 KB, and the retained `.1` archive was 450 MB (left uncompressed by `delaycompress` until a later rotation). The full `/etc/logrotate.conf` dry run included the rule and reported no immediate rotation needed. The test site was smoke-tested and reported healthy.

The `logrotate.timer` was confirmed active, with its next run scheduled for 00:00 UTC on 31 Dec 2026.

**Still outstanding on test:** verify that the first scheduled rotation compresses the `.1` archive as expected. ESM updates and the Ubuntu 24.04 release upgrade were not done.

**MongoDB compatibility hold:** `apt-mark showhold` confirmed holds on `mongodb-org`, `mongodb-org-database`, `mongodb-org-mongos`, `mongodb-org-server`, `mongodb-org-shell`, and `mongodb-org-tools`. Installed MongoDB packages were at `7.0.28`; APT offered `7.0.50`. These holds are believed to be deliberate so MongoDB stays compatible with Meteor. Keep them; do not unhold, force-install, or use `full-upgrade` for them until the Meteor-supported MongoDB version is confirmed and a coordinated database backup/update is planned.

## Production maintenance — 30 Dec 2026

The production server was Ubuntu 22.04.5, with 9 GB free and no failed units before the update. `apt update` completed without repository-signature warnings. The regular-upgrade simulation proposed 21 upgrades, no new packages or removals, and kept back the six held MongoDB packages plus held `nodejs`. The approved regular upgrade completed; it updated Nginx/Passenger and other packages, generated the initramfs for `5.15.0-217-generic`, and restarted services including MongoDB and SSH. The explicit holds were preserved.

Before reboot, `nginx -t` passed, UFW was active with SSH and HTTP/HTTPS allowed, and only the held MongoDB packages and Node.js remained upgradable. After reboot, the server was running kernel `5.15.0-217-generic`; no units were failed, Nginx/MongoDB/SSH were active, and the production site was reported healthy.

The production cloud-init package was `26.1-0ubuntu1~22.04.2` (fixed for the Jammy CVE) and its datasource was `configdrive`. No other users had access, so no credential change was indicated. The MOTD notice is still present unless removed separately. Two ESM Apps security updates and the Ubuntu 24.04 release upgrade remain separate decisions.

**Production MongoDB log rotation:** The root filesystem was 87% used with 11 GB free; `/var/log/mongodb` used about 1 GB. The production `mongod.conf` had duplicate `systemLog` sections and no `logRotate: reopen`, while logrotate sent MongoDB `SIGUSR1`. Consolidated the sections, set `logRotate: reopen`, and updated `/etc/logrotate.d/mongodb` to rotate the active log daily or at 100 MB, retain seven rotations, compress with `delaycompress`, create logs as `0640 mongodb mongodb`, and signal `mongod.service` after rotation. `logrotate -d` parsed the rule and showed rotation was due; the dry run made no changes. A forced rotation succeeded: MongoDB remained active, the former 343 MB archive compressed to 27 MB, and the new active log was small. MongoDB log usage fell to about 686 MB. Final checks showed no failed units, MongoDB/Nginx/SSH active, and `nginx -t` successful. The older timestamped MongoDB archives remain outside the numbered rotation rule; retain or remove them only according to production log-retention requirements. Root remained at 87% used (67 GB of 78 GB, 11 GB free).

**Ubuntu Pro/ESM on test and production:** The free personal subscription was attached to both servers. Production `pro status` confirmed ESM Apps, ESM Infra, and Livepatch enabled. After `apt update`, production showed one unheld ESM security update (`ruby-rack`); the upgrade simulation proposed only that package, with no installs or removals, and preserved the six MongoDB and Node.js holds. The user reports completing the updates on both servers and that both sites look healthy.

## Production runbook

1. **Prepare:** Schedule downtime, confirm app/database backups and provider-console access, and check current service health. Don’t assume production has the same package list or disk situation as test.
2. **Inspect:** Run `cat /etc/os-release`, `df -h /`, `df -i /`, `systemctl --failed --no-pager`, then `sudo apt update`. Investigate repository signature errors; don’t bypass them.
3. **Preview:** Review `apt list --upgradable`, `apt-mark showhold`, and `sudo apt-get -s upgrade`. Preserve the MongoDB holds if required by Meteor; don’t unhold or force-upgrade those packages. Check available space and any proposed removals before proceeding.
4. **Upgrade:** If the changes are understood and downtime is acceptable, run `sudo apt upgrade` interactively—no `-y`. Expect that services may restart. Stop if the proposed changes differ unexpectedly.
5. **Verify and reboot:** Check `systemctl --failed --no-pager`, the critical service states, and `sudo dpkg --audit`. Reboot during the window if required, then verify the kernel, services, and application after reconnecting.
6. **Follow up:** Confirm production journal retention and monitor the first scheduled MongoDB rotation/compression. Verify Meteor’s MongoDB version requirement before changing the production holds. Review ESM and a 24.04 release upgrade as separate work.

For production, preserve logs according to its retention requirements; don’t apply the test server’s journal cleanup command blindly.

## New-server setup: log retention

Choose retention limits that fit the server’s disk size and operational/audit needs. The test-server values below are examples, not production defaults.

For journald, create `/etc/systemd/journald.conf.d/90-local-size-limit.conf`:

```ini
[Journal]
SystemMaxUse=500M
```

Restart `systemd-journald`, then verify with `journalctl --disk-usage`. Use `journalctl --rotate --vacuum-size=500M` only when deleting older archived history is acceptable.

For MongoDB file logging, keep `logAppend: true` and set `logRotate: reopen` under `systemLog` in `/etc/mongod.conf`. Add `/etc/logrotate.d/mongodb`:

```text
/var/log/mongodb/mongod.log {
    daily
    maxsize 100M
    rotate 7
    compress
    delaycompress
    missingok
    notifempty
    create 0600 mongodb mongodb
    sharedscripts
    postrotate
        systemctl kill --signal=SIGUSR1 mongod.service
    endscript
}
```

Back up the config, validate the rule with `sudo logrotate -d /etc/logrotate.conf`, then restart MongoDB during a maintenance window to apply `logRotate: reopen`. Force one test rotation with `sudo logrotate -f /etc/logrotate.d/mongodb`, verify the new log and service health, and confirm the daily `logrotate.timer` or cron job is enabled. `delaycompress` leaves the first archive uncompressed until a subsequent rotation.

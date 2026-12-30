# Email throttling review

**Scope.** Twisted Threads password-reset email bursts and the verification
resend rule. The per-recipient throttle is implemented in the checkout.

## What the sample shows

The CSV shows three password-reset messages to the same address accepted at
10:02:06.552, 10:02:10.967, and 10:02:15.990 UTC, plus one verification email
accepted at 10:02:03.693 UTC. Counting accepted events once per message gives
four emails in about 12 seconds, including three resets in about nine seconds.

The Mailgun events establish that the messages were sent, but do not identify
the source IP or prove whether the requests came from repeated user actions,
automation, multiple IPs, or multiple app processes. Correlate those timestamps
with the app and reverse-proxy logs before attributing the cause.

## Implemented changes

- Password resets and verification emails each allow one send per recipient
  every two minutes. The server wraps Meteor's send methods before token
  generation. Signup and verification resends share one verification window.
  Password resets have a separate window. MongoDB records the next allowed
  send time using the normalized address with a `password-reset:` or
  `email-verification:` prefix. App processes sharing the database share the
  throttle, and a TTL index removes expired entries. A suppressed request
  leaves the earlier token usable.
  [Email throttling implementation](server/modules/accountEmailThrottling.js)
- The form uses the same conditional confirmation for every submitted address
  and repeats the address the user entered. It tells the user to allow a few
  minutes and check their inbox and spam folder.
  [Reset form](imports/client/containers/ForgotPassword.js)
- The reset request uses Meteor's original handler directly, so account lookup
  happens before the method responds. The per-recipient throttle runs when
  Meteor attempts to send a reset email; repeat requests for that address do
  not send another email during the two-minute window.
- The DDP rules register before asynchronous startup work. The email rule
  keeps the allowance of three `forgotPassword` requests per
  client IP per hour. Its verification resend matcher now uses the actual
  method name, `auth.sendVerificationEmail`, with a separate per-method bucket.
  Verification token submissions (`verifyEmail`) have a separate rule that
  retains the previous limit of three attempts per client IP per hour.
  Signup email still comes from `createUser`. Verification resends retain
  their pre-send `ActionsLog` check. A resend blocked by the throttle shows a
  wait message and skips the action log that can lock the account.
  The action log writes timestamps as Dates, as its schema requires.
  [Server rules](server/main.js) · [Verification resend](server/methods/auth.js)
- Signup requires a password on the server before account creation. Missing
  or empty passwords are rejected before any enrollment email can be sent.
  [Account creation hook](server/main.js)

### Mail delivery failures

The throttle window starts when the server reserves the send. A transport
error can occur after the provider accepted the message, so the server
keeps the throttle window to avoid an immediate duplicate or a new token. A failed
delivery attempt therefore still requires waiting for the window to expire.

- Password-reset requests keep the same generic confirmation for known and
  unknown addresses, including when preparation or delivery fails. Logs
  distinguish known database or mail transport errors and unclassified
  failures. They omit addresses, tokens, and raw errors.
- Email verification happens after account creation. The welcome page tells
  the user how to request a new email if the initial one does not arrive.
- An explicit verification resend still returns an error if sending fails.
  If the resend's action-log check refuses the request before the mail function
  runs, the server releases that claim.

[Email throttling implementation](server/modules/accountEmailThrottling.js)

## Production error-log correlation

The production Nginx/Passenger error log at `/home/shelagh/logs/error.log`
contains three failed-login entries from client IP `xxx` at
10:01:46, 10:01:51, and 10:01:56 server-log time, followed by
`[action]: Meteor create user` from the same IP at 10:02:02. Mailgun accepted
a verification email at 10:02:03.693 UTC. If the server log uses UTC and its
clock is synchronized, the close timing suggests this IP may have initiated
the registration and verification email. The server log does not include the
recipient, so that association is not confirmed.

The three reset-password messages accepted at 10:02:06.552, 10:02:10.967, and
10:02:15.990 UTC have no corresponding reset-request entries with a client IP
in this log. The client calls `Accounts.forgotPassword` directly, and this
codebase does not add a per-request server log for that method. The reset
requests therefore cannot be attributed to `xxx` from this file
alone. The relevant log lines are 3017–3030 in the local production log.

Separately, Passenger reports reaching the process-pool limit and failing to
find `/var/www/twistedthreads/bundle/programs/main.js` repeatedly around
09:57–10:10 server-log time (for example, lines 3006–3025). This indicates production
process/deployment instability during the same period and should be
investigated separately; the log does not establish that it caused the email
burst.

## Fail2Ban findings

The production Fail2Ban log matched the three login failures in
`twistedthreads-login-failure` and the signup in `twistedthreads-create-user`.
The search for this IP returned no ban. The inspected login jail requires
five failures in 600 seconds, so the three recorded failures were below that
threshold. Each jail counts its own matches.

The `twistedthreads-send-verification-email` filter matches the
`Meteor send verification email` action. Password-reset requests produce no
matching action line. The three reset sends were within the existing DDP
allowance, so the Mailgun export does not establish that the limiter failed.

## Staging verification

Deploy the checkout containing the fix to the Eagle test server using the
[existing test deploy script](eagle2025_test_deploy.sh). Confirm the staging
build is active and uses the staging database and the expected mail route.
Use disposable staging accounts and inboxes you control. Record the test
window and count accepted messages by recipient, subject, and message ID in
Mailgun, or check the equivalent events in the configured staging mail sink.

1. **Recipient throttle and first link.** Submit the reset form once, then
   submit the same address again within two minutes using different letter
   case if possible. Expect the same conditional wording with the address
   entered on each submission and exactly
   one accepted reset email. Open the first message after the repeat and
   complete a reset on staging to verify that the first link still works.
2. **Throttle expiry and IP limit.** At least 120 seconds after the first
   email arrives, submit the same address a third time from the same IP.
   Expect a second reset email. Submit a fourth time from that IP within
   the same hourly window and expect “Too many email requests. Please try
   again later.” and no additional email. Use a fresh IP allowance for
   this sequence. The hourly limiter keeps state per app process, so
   requests must share that state to verify its threshold.
3. **Concurrent requests.** With a fresh staging account and available IP
   allowance, submit the same address near-simultaneously from separate
   sessions. Use two client IPs if available. Expect one accepted reset
   email across both submissions. If staging runs multiple app processes,
   record whether both requests reached different processes before claiming
   cross-process verification.
4. **Unknown address.** Submit an unregistered address under your control
   with IP allowance available. Expect the same conditional wording with
   that address and no email.
5. **Signup and verification resends.** Create a disposable staging account
   with a fresh resend allowance. Expect one signup verification email.
   Immediately request a resend. Expect a message asking you to wait a little
   while and no second email. After at least two minutes, request another resend
   and expect one additional email. Immediately repeat the request to check
   that the resend starts a new throttle window. Make a fourth resend request
   from the same IP within the hour and expect the DDP “Too many email
   requests” error. To test that the signup code remains usable, run the
   signup and immediate resend with a separate account and redeem the first
   code after the suppressed resend. The local DDP test also checks that a
   signup without a password creates no account and sends no email.

### Local regression test

```bash
env TEST_WATCH=1 MOCHA_GREP='email throttling' \
  meteor test --once --full-app --driver-package meteortesting:mocha
```

The [server tests](server/test/accountEmailThrottling.app-test.js) use a stubbed
mail sender. They cover concurrent reset submissions with case variants,
verify that the first token stays valid, that a transport failure gets a
generic response and keeps the throttle in place, and that a new send is
allowed after two minutes. The
verification tests use DDP to cover signup with and without successful mail
delivery, suppressed resends and their action-log effects, the separate reset
window, and both hourly verification limits. The staging checklist covers
actual delivery, link redemption, and the deployed DDP rules.

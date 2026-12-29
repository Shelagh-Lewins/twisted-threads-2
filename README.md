# Twisted Threads 2

An app for tablet weaving built using Meteor, React, and Redux. It is the
replacement for Twisted Threads.

See [the architecture guide](docs/architecture.md) for the current code
structure, data flow, and starting points for search and filtering.

This is built on top of the
[Meteor/React/Redux/Auth demo app](https://github.com/Shelagh-Lewins/meteor-react-redux-auth).

# Quick start

Install the Meteor release listed in [`.meteor/release`](.meteor/release).

In a terminal window, cd into your Meteor directory. Then run the following:

```
git clone https://github.com/Shelagh-Lewins/twisted-threads-2.git
cd twisted-threads-2
meteor npm ci
meteor run
```

# Run with environment variables

To send emails, you'll need to provide a valid MAIL_URL.

Pattern images upload directly to S3 using short-lived presigned POSTs. The
server uses AWS SDK for JavaScript v3 to create those forms, upload previews,
verify uploaded images, and delete S3 objects.

Required S3 configuration:

- `AWS_BUCKET`
- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (unless the AWS credential
  provider chain supplies credentials, such as an instance role)
- `AWSRegion` (optional; falls back to `AWS_REGION` or
  `AWS_DEFAULT_REGION`, then `us-east-1`)

1. If you do not already have a local `.env-test`, copy `.env.template` to `.env-test`.
2. Enter your mail and any other credentials in `.env-test`. NEVER commit `.env-test` to GitHub.
3. Start the app by executing `./run_meteor.sh`.

Note: The application creates MongoDB indexes at server startup. If the
database user does not have privileges to create indexes, creation will fail
and an error will be logged; ensure the DB user has index-creation privileges
in environments where automatic creation is desired.

The helper scripts source `.env-test` before running Meteor. The file is
gitignored; do not add credentials to tracked files.

# Deploy to the Eagle test server

Run `meteor npm ci` in the checkout before running
[`./eagle2025_test_deploy.sh`](eagle2025_test_deploy.sh). Rspack and Sass need
the build dependencies installed on the machine that runs `meteor build`.
The server installs the packaged runtime dependencies and Passenger starts
the bundle through `main.js`.

On Eagle, check that the Node binary used for the server dependency install
and the one configured for Passenger match the deployed bundle's
`.node_version.txt`. After deployment, open All Patterns, follow a pattern
card to the detail page and interactive chart, and check that the generated
`/build-chunks/` stylesheet loads through Nginx.

See [the Eagle trial instructions](docs/issue-136-migration-review.md#trial-the-updated-script-on-eagle)
for how to verify the manually configured Node runtime before a deployment.
See [Eagle and production configuration](docs/issue-136-migration-review.md#eagle-and-production-configuration)
for the runtime and Nginx settings on each host.

# Tests

Run server-side tests by executing the script `test_meteor.sh`

# Release notes

## Release 2.2.0

2 January 2023

- Meteor upgraded to v2.9, and other upgrades
- Minor tweaks
- Pattern previews are now stored in AWS, not the database

## Release 2.0

March - April 2020
This is the initial release of Twisted Threads 2 and includes:

- Data migration from the existing Twisted Threads database
- Colour Books (major new feature)
- Improved user interface for designing patterns

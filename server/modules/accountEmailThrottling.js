/*
Limits password-reset and verification emails to one send per recipient every
two minutes. The accountEmailThrottles collection tracks the next allowed send
time by recipient. This is an additional guard, required because Meteor's DDPRateLimiter
rules use request metadata such as
client IP and method. See https://docs.meteor.com/api/ddpratelimiter.

sendThrottledEmail uses the trimmed, lowercase address with a password-reset:
or email-verification: prefix as the record key. The initial verification email
and manual resends share the verification limit.

When an email is requested, MongoDB sets nextSendAt to two minutes from now
if there is no record or the current time has reached nextSendAt. If the
stored time is still in the future, the send is skipped. A manual verification
resend shows a wait message. Password-reset requests keep the same conditional
confirmation.
*/
import { Accounts } from 'meteor/accounts-base';
import { Meteor } from 'meteor/meteor';
import { Mongo } from 'meteor/mongo';

export const AccountEmailThrottles = new Mongo.Collection(
  'accountEmailThrottles',
  { defineMutationMethods: false },
);
export const accountEmailThrottleWindowMs = 2 * 60 * 1000;

export function normalizeEmailAddress(email) {
  return email.trim().toLowerCase();
}

Meteor.startup(async () => {
  await AccountEmailThrottles.rawCollection().createIndex(
    { nextSendAt: 1 },
    { expireAfterSeconds: 0 },
  );
});

async function sendThrottledEmail({
  userId,
  email,
  selectDefaultAddress,
  sendEmail,
  meteorArguments = [],
  keyPrefix,
  beforeSend,
}) {
  // Use the supplied email address or look up the account's default for this email type.
  let address = email;
  if (!address) {
    const user = await Meteor.users.findOneAsync(userId, {
      fields: { emails: 1 },
    });
    address = selectDefaultAddress(user?.emails ?? []);
  }

  const trimmedAddress = typeof address === 'string' ? address.trim() : '';
  if (!trimmedAddress || trimmedAddress.length > 254) {
    throw new Meteor.Error(
      'invalid-email-address',
      'Unable to send email without a valid address',
    );
  }
  address = trimmedAddress;

  const now = new Date();
  const nextSendAt = new Date(now.getTime() + accountEmailThrottleWindowMs);
  const key = keyPrefix + normalizeEmailAddress(address);
  const throttles = AccountEmailThrottles.rawCollection();

  /*
  Reserve the send window atomically before Meteor generates a token or sends mail.
  if we read nextSendAt, then check if 'now' is later, there could be race conditions:
  multiple requests could send.
  The $lte: now filter ensures that nextSendAt is only updated if the throttling window has expired.

  `upsert: true` means update a matching document, or insert one if no document matches. Here, the prefix + address is the document’s `_id`, so there can only be one throttle record for that address and type of email.

  For this update:

  - No record yet → no match, so MongoDB inserts the first record.
  - Record’s `nextSendAt` is now or in the past → it matches, so MongoDB updates that record.
   - Record’s `nextSendAt` is still in the future → it doesn’t match, so upsert attempts an insert. The `_id` is already taken, producing a duplicate-key error. The code catches that as “throttled.”
  */
  try {
    await throttles.updateOne(
      { _id: key, nextSendAt: { $lte: now } },
      { $set: { nextSendAt } },
      { upsert: true },
    );
  } catch (error) {
    // An active throttle window prevents the update and the insert conflicts on _id.
    if (error.code === 11000) return;
    throw error;
  }

  // Run the resend action-log check after reserving the send.
  if (beforeSend) {
    try {
      await beforeSend();
    } catch (error) {
      // No delivery was attempted. Release the window that was reserved above.
      await throttles.deleteOne({ _id: key, nextSendAt });
      throw error;
    }
  }

  return sendEmail.call(Accounts, userId, address, ...meteorArguments);
}

const meteorSendResetPasswordEmail = Accounts.sendResetPasswordEmail;
const meteorSendVerificationEmail = Accounts.sendVerificationEmail;

function sendThrottledVerificationEmail({
  userId,
  email,
  meteorArguments,
  beforeSend,
}) {
  return sendThrottledEmail({
    userId,
    email,
    meteorArguments,
    beforeSend,
    sendEmail: meteorSendVerificationEmail,
    selectDefaultAddress: (emails) =>
      emails.find((record) => !record.verified)?.address,
    keyPrefix: 'email-verification:',
  });
}

const mailTransportCodes = new Set([
  'EAUTH',
  'ECONNECTION',
  'EDNS',
  'EENVELOPE',
  'EMESSAGE',
  'ESOCKET',
  'ESTREAM',
  'ETIMEDOUT',
  'ETLS',
]);

function logEmailFailure(error, purpose) {
  // Only emit fixed categories. Raw errors can contain addresses or tokens.
  let category = 'message preparation or unclassified error';
  if (typeof error?.name === 'string' && error.name.startsWith('Mongo')) {
    category = 'storage error';
  } else if (mailTransportCodes.has(error?.code)) {
    category = 'mail transport error';
  }
  console.error(`[account-email] ${purpose}: ${category}`);
}

async function sendEmailOrLogFailure(purpose, send) {
  try {
    return await send();
  } catch (error) {
    logEmailFailure(error, purpose);
  }
}

// Log failures for reset emails and initial verification emails on the server.
Accounts.sendResetPasswordEmail = (userId, email, ...meteorArguments) =>
  sendEmailOrLogFailure('password reset', () =>
    sendThrottledEmail({
      userId,
      email,
      meteorArguments,
      sendEmail: meteorSendResetPasswordEmail,
      selectDefaultAddress: (emails) => emails[0]?.address,
      keyPrefix: 'password-reset:',
    }),
  );

Accounts.sendVerificationEmail = (userId, email, ...meteorArguments) =>
  sendEmailOrLogFailure('signup verification', () =>
    sendThrottledVerificationEmail({ userId, email, meteorArguments }),
  );

export async function resendVerificationEmail(userId, beforeSend) {
  try {
    // A manual resend uses the account's first unverified address.
    return await sendThrottledVerificationEmail({ userId, beforeSend });
  } catch (error) {
    if (error instanceof Meteor.Error) throw error;
    logEmailFailure(error, 'verification resend');
    throw new Meteor.Error(
      'verification-email-failed',
      'Could not send a verification email. Please try again in a few minutes.',
    );
  }
}

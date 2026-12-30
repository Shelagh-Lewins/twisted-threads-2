import { createHash } from 'node:crypto';
import { Accounts } from 'meteor/accounts-base';
import { Meteor } from 'meteor/meteor';
import { Mongo } from 'meteor/mongo';

// Keep the existing collection and reset keys if an earlier build is deployed.
export const AccountEmailCooldowns = new Mongo.Collection('passwordResetCooldowns');
export const accountEmailCooldownMs = 2 * 60 * 1000;

export function accountEmailKey(email) {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

Meteor.startup(async () => {
  await AccountEmailCooldowns
    .rawCollection()
    .createIndex({ nextSendAt: 1 }, { expireAfterSeconds: 0 });
});

function withCooldown(sendEmail, selectDefaultEmail, keyPrefix = '') {
  return async (userId, email, args, beforeSend) => {
    let recipient = email;
    if (!recipient) {
      const user = await Meteor.users.findOneAsync(userId, {
        fields: { emails: 1 },
      });
      recipient = selectDefaultEmail(user?.emails ?? [])?.address;
    }

    if (typeof recipient !== 'string' || !recipient) {
      await beforeSend?.();
      return sendEmail.call(Accounts, userId, email, ...args);
    }

    const now = new Date();
    const nextSendAt = new Date(now.getTime() + accountEmailCooldownMs);
    const key = keyPrefix + accountEmailKey(recipient);
    const cooldowns = AccountEmailCooldowns.rawCollection();
    try {
      await cooldowns.updateOne(
        { _id: key, nextSendAt: { $lte: now } },
        { $set: { nextSendAt } },
        { upsert: true },
      );
    } catch (error) {
      // An active cooldown prevents the update and the insert conflicts on _id.
      if (error.code === 11000) return;
      throw error;
    }

    if (beforeSend) {
      try {
        await beforeSend();
      } catch (error) {
        // No delivery was attempted. Release only the claim made above.
        await cooldowns.deleteOne({ _id: key, nextSendAt });
        throw error;
      }
    }

    return sendEmail.call(Accounts, userId, recipient, ...args);
  };
}

// Meteor calls these methods before generating a token, including during signup.
const sendResetPasswordEmail = withCooldown(
  Accounts.sendResetPasswordEmail,
  (emails) => emails[0],
);

const sendVerificationEmail = withCooldown(
  Accounts.sendVerificationEmail,
  (emails) => emails.find((record) => !record.verified),
  'verification:',
);

const mailTransportCodes = new Set([
  'EAUTH', 'ECONNECTION', 'EDNS', 'EENVELOPE', 'EMESSAGE', 'ESOCKET',
  'ESTREAM', 'ETIMEDOUT', 'ETLS',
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

function reportEmailFailure(sendEmail, purpose) {
  return async (userId, email, ...args) => {
    try {
      return await sendEmail(userId, email, args);
    } catch (error) {
      logEmailFailure(error, purpose);
    }
  };
}

// The public reset request uses a generic response. Signup has already saved
// the user when Meteor calls the verification sender.
Accounts.sendResetPasswordEmail = reportEmailFailure(
  sendResetPasswordEmail,
  'password reset',
);

Accounts.sendVerificationEmail = reportEmailFailure(
  sendVerificationEmail,
  'signup verification',
);

export async function resendVerificationEmail(userId, beforeSend) {
  try {
    return await sendVerificationEmail(userId, undefined, [], beforeSend);
  } catch (error) {
    if (error instanceof Meteor.Error) throw error;
    logEmailFailure(error, 'verification resend');
    throw new Meteor.Error(
      'verification-email-failed',
      'Could not send a verification email. Please try again in a few minutes.',
    );
  }
}

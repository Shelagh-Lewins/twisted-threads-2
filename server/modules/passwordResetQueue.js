import { randomUUID } from 'node:crypto';
import { check } from 'meteor/check';
import { Meteor } from 'meteor/meteor';
import { Mongo } from 'meteor/mongo';
import { accountEmailThrottleWindowMs, normalizeEmailAddress } from './accountEmailThrottling';

const jobs = new Mongo.Collection('passwordResetJobs', {
  defineMutationMethods: false,
});
const jobLifetimeMs = 5 * 60 * 1000;
const processingLifetimeMs = 15 * 60 * 1000;
const renewClaimEveryMs = 60 * 1000;
const maxActiveJobs = 3;

// Keep Meteor's public method name and DDP limit. The original handler runs
// in the worker, so the request finishes before checking account existence.
const forgotPassword = Meteor.server.method_handlers.forgotPassword;
Meteor.server.method_handlers.forgotPassword = async (options) => {
  check(options, { email: String });
  const email = options.email.trim();
  if (!email || email.length > 254) return;

  const now = new Date();
  const key = normalizeEmailAddress(email);
  try {
    await jobs.rawCollection().updateOne(
      { _id: key, expiresAt: { $lte: now } },
      {
        $set: {
          email,
          state: 'pending',
          expiresAt: new Date(now.getTime() + jobLifetimeMs),
        },
        $unset: { claimId: '' },
      },
      { upsert: true },
    );
  } catch (error) {
    // A pending job, an active claim, or a throttle window already covers this request.
    if (error.code === 11000) return;
    console.error('[account-email] password reset queue: storage error');
  }
};

async function processNextPasswordReset() {
  const now = new Date();
  const claimId = randomUUID();
  const collection = jobs.rawCollection();
  const job = await collection.findOneAndUpdate(
    { state: 'pending', expiresAt: { $gt: now } },
    {
      $set: {
        state: 'processing',
        claimId,
        expiresAt: new Date(now.getTime() + processingLifetimeMs),
      },
      $unset: { email: '' },
    },
    { sort: { expiresAt: 1 }, returnDocument: 'before' },
  );
  if (!job) return;

  // Keep the claim through delivery and retain the queue key for the throttle window.
  const claim = { _id: job._id, claimId, state: 'processing' };
  let renewal;
  const renewTimer = Meteor.setInterval(() => {
    if (renewal) return renewal;

    const renewedAt = new Date();
    renewal = collection.updateOne(
      { ...claim, expiresAt: { $gt: renewedAt } },
      { $max: { expiresAt: new Date(renewedAt.getTime() + processingLifetimeMs) } },
    ).then(({ matchedCount }) => {
      if (!matchedCount) {
        Meteor.clearInterval(renewTimer);
        console.error('[account-email] password reset worker: processing claim expired');
      }
    }).catch(() => {
      console.error('[account-email] password reset worker: claim renewal failed');
    }).finally(() => {
      renewal = undefined;
    });
    return renewal;
  }, renewClaimEveryMs);

  try {
    await forgotPassword({ email: job.email });
  } catch {
    console.error('[account-email] password reset queue: account lookup failed');
  } finally {
    Meteor.clearInterval(renewTimer);
    await renewal;
    await collection.updateOne(
      claim,
      {
        $set: {
          state: 'throttled',
          expiresAt: new Date(Date.now() + accountEmailThrottleWindowMs),
        },
        $unset: { claimId: '' },
      },
    );
  }
}

let activeJobs = 0;

export async function pollPasswordResetQueue() {
  if (activeJobs >= maxActiveJobs) return;

  activeJobs += 1;
  try {
    await processNextPasswordReset();
  } catch {
    console.error('[account-email] password reset worker: storage error');
  } finally {
    activeJobs -= 1;
  }
}

Meteor.startup(async () => {
  const collection = jobs.rawCollection();
  await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await collection.createIndex({ state: 1, expiresAt: 1 });
  if (Meteor.isTest || Meteor.isAppTest || process.env.TEST_WATCH === '1') return;

  Meteor.setInterval(pollPasswordResetQueue, 1000);
});

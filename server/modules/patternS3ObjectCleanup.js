import { Mongo } from 'meteor/mongo';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { randomBytes } from 'crypto';
import {
  PatternImages,
  PatternPreviews,
} from '../../imports/modules/collection';
import s3Client from './s3Client';

const CLEANUP_INTERVAL_MS = 60 * 1000;
const BASE_RETRY_DELAY_MS = 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
const UPLOAD_LEASE_MS = 60 * 60 * 1000;
const LEASE_RENEW_INTERVAL_MS = 5 * 60 * 1000;
const PatternS3ObjectCleanup = new Mongo.Collection(
  'patternS3ObjectCleanup',
  { defineMutationMethods: false },
);

let indexesReady;

function ensureIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all([
      PatternS3ObjectCleanup.rawCollection().createIndex(
        { bucket: 1, key: 1 },
        { name: 'bucket_key_unique', unique: true },
      ),
      PatternS3ObjectCleanup.rawCollection().createIndex(
        { nextAttemptAt: 1 },
        { name: 'nextAttemptAt' },
      ),
    ]).catch((error) => {
      indexesReady = undefined;
      throw error;
    });
  }

  return indexesReady;
}

async function enqueueCleanup(bucket, key, error) {
  await ensureIndexes();
  await PatternS3ObjectCleanup.rawCollection().updateOne(
    { bucket, key },
    {
      $setOnInsert: {
        attempts: 0,
        createdAt: new Date(),
      },
      $set: {
        lastError: error.message || String(error),
        nextAttemptAt: new Date(Date.now() + BASE_RETRY_DELAY_MS),
        state: 'cleanup',
      },
      $unset: { claimToken: '', claimedAt: '' },
    },
    { upsert: true },
  );
}

export async function registerPermanentS3Object(bucket, key) {
  await ensureIndexes();
  await PatternS3ObjectCleanup.rawCollection().updateOne(
    { bucket, key, state: { $ne: 'processing' } },
    {
      $setOnInsert: {
        attempts: 0,
        createdAt: new Date(),
      },
      $set: {
        nextAttemptAt: new Date(Date.now() + UPLOAD_LEASE_MS),
        state: 'uploading',
      },
      $unset: { claimToken: '', claimedAt: '' },
    },
    { upsert: true },
  ).catch((error) => {
    if (error.code === 11000) {
      throw new Error(`S3 object cleanup is already processing ${key}`);
    }
    throw error;
  });
}

export async function renewPermanentS3ObjectLease(bucket, key) {
  const result = await PatternS3ObjectCleanup.rawCollection().updateOne(
    { bucket, key, state: 'uploading' },
    { $set: { nextAttemptAt: new Date(Date.now() + UPLOAD_LEASE_MS) } },
  );
  if (result.matchedCount !== 1) {
    throw new Error(`S3 object upload lease was lost for ${key}`);
  }
}

export function keepPermanentS3ObjectLeaseAlive(bucket, key) {
  let renewalPromise;
  const renew = () => {
    if (!renewalPromise) {
      renewalPromise = renewPermanentS3ObjectLease(bucket, key).finally(() => {
        renewalPromise = undefined;
      });
    }
    return renewalPromise;
  };
  const intervalId = Meteor.setInterval(() => {
    void renew().catch((error) => {
      console.error(`Unable to renew S3 object lease for ${key}:`, error);
    });
  }, LEASE_RENEW_INTERVAL_MS);

  return {
    renew,
    stop: () => Meteor.clearInterval(intervalId),
  };
}

export async function completePermanentS3ObjectUpload(bucket, key) {
  try {
    await PatternS3ObjectCleanup.removeAsync({
      bucket,
      key,
      state: { $ne: 'processing' },
    });
  } catch (error) {
    console.error(
      `Unable to clear cleanup task for uploaded object ${key}:`,
      error,
    );
  }
}

export async function deletePermanentS3Object(
  bucket,
  key,
  { alreadyUnreferenced = false } = {},
) {
  if (!alreadyUnreferenced) {
    try {
      const image = await PatternImages.findOneAsync(
        { key },
        { fields: { _id: 1 } },
      );
      const preview = image
        ? null
        : await PatternPreviews.findOneAsync(
            { key },
            { fields: { _id: 1 } },
          );
      if (image || preview) {
        await completePermanentS3ObjectUpload(bucket, key);
        return;
      }
    } catch (error) {
      try {
        await enqueueCleanup(bucket, key, error);
      } catch (queueError) {
        console.error(
          `Unable to schedule cleanup for S3 object ${key}:`,
          queueError,
        );
        throw queueError;
      }
      console.error(
        `Unable to verify S3 object ${key}; cleanup was queued:`,
        error,
      );
      return;
    }
  }

  try {
    await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    try {
      await enqueueCleanup(bucket, key, error);
    } catch (queueError) {
      console.error(
        `Unable to schedule cleanup for S3 object ${key}:`,
        queueError,
      );
      throw queueError;
    }
    console.error(`Unable to remove S3 object ${key}; cleanup was queued:`, error);
    return;
  }

  try {
    await PatternS3ObjectCleanup.removeAsync({ bucket, key });
  } catch (error) {
    console.error(
      `Unable to clear cleanup task for S3 object ${key}:`,
      error,
    );
  }
}

export async function processPatternS3ObjectCleanupQueue() {
  try {
    await ensureIndexes();
    const tasks = await PatternS3ObjectCleanup.find(
      {
        nextAttemptAt: { $lte: new Date() },
        state: { $in: ['uploading', 'cleanup', 'processing'] },
      },
      { sort: { nextAttemptAt: 1 }, limit: 20 },
    ).fetchAsync();

    for (const task of tasks) {
      const claimToken = randomBytes(16).toString('hex');
      const claimTime = new Date();
      const claimResult =
        await PatternS3ObjectCleanup.rawCollection().updateOne(
          {
            bucket: task.bucket,
            key: task.key,
            state: task.state,
            nextAttemptAt: { $lte: claimTime },
          },
          {
            $set: {
              state: 'processing',
              claimToken,
              claimedAt: new Date(),
              nextAttemptAt: new Date(
                claimTime.getTime() + UPLOAD_LEASE_MS,
              ),
            },
          },
        );
      if (claimResult.modifiedCount !== 1) {
        continue;
      }
      const claim = {
        bucket: task.bucket,
        key: task.key,
        state: 'processing',
        claimToken,
      };

      try {
        const image = await PatternImages.findOneAsync(
          { key: task.key },
          { fields: { _id: 1 } },
        );
        const preview = image
          ? null
          : await PatternPreviews.findOneAsync(
              { key: task.key },
              { fields: { _id: 1 } },
            );
        if (!image && !preview) {
          await s3Client.send(
            new DeleteObjectCommand({
              Bucket: task.bucket,
              Key: task.key,
            }),
          );
        }
        await PatternS3ObjectCleanup.rawCollection().deleteOne(claim);
      } catch (error) {
        const attempts = task.attempts + 1;
        const delay = Math.min(
          BASE_RETRY_DELAY_MS * 2 ** Math.min(attempts, 16),
          MAX_RETRY_DELAY_MS,
        );
        try {
          await PatternS3ObjectCleanup.rawCollection().updateOne(claim, {
            $set: {
              attempts,
              lastError: error.message || String(error),
              nextAttemptAt: new Date(Date.now() + delay),
              state: 'cleanup',
            },
            $unset: { claimToken: '', claimedAt: '' },
          });
        } catch (updateError) {
          console.error(
            `Unable to reschedule S3 object cleanup for ${task.key}:`,
            updateError,
          );
        }
        console.error(`S3 object cleanup failed for ${task.key}:`, error);
      }
    }
  } catch (error) {
    console.error('Unable to process pattern S3 object cleanup queue:', error);
  }
}

export function startPatternS3ObjectCleanupWorker() {
  void processPatternS3ObjectCleanupQueue();
  Meteor.setInterval(() => {
    void processPatternS3ObjectCleanupQueue();
  }, CLEANUP_INTERVAL_MS);
}

export default PatternS3ObjectCleanup;

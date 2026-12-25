import { Mongo } from 'meteor/mongo';
import { PatternImages } from '../../imports/modules/collection';
import { randomBytes } from 'crypto';

const RESERVATION_TTL_MS = 15 * 60 * 1000;
const PatternImageUploadReservations = new Mongo.Collection(
  'patternImageUploadReservations',
  { defineMutationMethods: false },
);

let indexesReady;

function ensureIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all([
      PatternImages.rawCollection().createIndex(
        { patternId: 1, quotaSlot: 1 },
        {
          name: 'patternId_quotaSlot_unique',
          unique: true,
          partialFilterExpression: { quotaSlot: { $exists: true } },
        },
      ),
      PatternImageUploadReservations.rawCollection().createIndex(
        { patternId: 1, slot: 1 },
        { name: 'patternId_slot_unique', unique: true },
      ),
      PatternImageUploadReservations.rawCollection().createIndex(
        { expiresAt: 1 },
        { name: 'expiresAt_ttl', expireAfterSeconds: 0 },
      ),
    ]).catch((error) => {
      indexesReady = undefined;
      throw error;
    });
  }

  return indexesReady;
}

function tooManyImagesError() {
  return new Meteor.Error(
    'add-image-too-many-images',
    'Unable to add image because the user has reached the image limit for the pattern',
  );
}

function isDuplicateQuotaSlotError(error) {
  return (
    error.code === 11000 &&
    (error.keyPattern?.quotaSlot ||
      error.message?.includes('patternId_quotaSlot_unique'))
  );
}

async function reservePatternImageSlot(patternId, limit) {
  const reservations = PatternImageUploadReservations.rawCollection();
  const maxAttempts = limit + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const now = new Date();
    await reservations.deleteMany({
      patternId,
      expiresAt: { $lte: now },
    });

    const [legacyImageCount, slottedImages, existingReservations] =
      await Promise.all([
        PatternImages.find({
          patternId,
          quotaSlot: { $exists: false },
        }).countAsync(),
        PatternImages.find(
          { patternId, quotaSlot: { $exists: true } },
          { fields: { quotaSlot: 1 } },
        ).fetchAsync(),
        PatternImageUploadReservations.find(
          { patternId },
          { fields: { slot: 1 } },
        ).fetchAsync(),
      ]);

    const occupiedSlots = new Set(
      Array.from({ length: legacyImageCount }, (_, index) => index),
    );
    slottedImages.forEach(({ quotaSlot }) => occupiedSlots.add(quotaSlot));
    existingReservations.forEach(({ slot }) => occupiedSlots.add(slot));

    let slot;
    for (let candidate = 0; candidate < limit; candidate += 1) {
      if (!occupiedSlots.has(candidate)) {
        slot = candidate;
        break;
      }
    }

    if (slot === undefined) {
      throw tooManyImagesError();
    }

    try {
      const _id = await PatternImageUploadReservations.insertAsync({
        patternId,
        slot,
        token: randomBytes(16).toString('hex'),
        expiresAt: new Date(Date.now() + RESERVATION_TTL_MS),
      });
      return { _id, patternId, slot };
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
    }
  }

  throw tooManyImagesError();
}

async function releasePatternImageSlot(reservation) {
  try {
    await PatternImageUploadReservations.removeAsync({
      _id: reservation._id,
    });
  } catch (error) {
    console.error(
      'Unable to release pattern image slot reservation:',
      error,
    );
  }
}

export async function releasePatternImageSlotForImage(patternId, slot) {
  await PatternImageUploadReservations.removeAsync({ patternId, slot });
}

export async function insertPatternImageWithReservedSlot(
  patternId,
  limit,
  insertImage,
) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw tooManyImagesError();
  }

  await ensureIndexes();

  for (let attempt = 0; attempt <= limit; attempt += 1) {
    const reservation = await reservePatternImageSlot(patternId, limit);

    try {
      const imageId = await insertImage(reservation.slot);
      await releasePatternImageSlot(reservation);
      return imageId;
    } catch (error) {
      await releasePatternImageSlot(reservation);
      if (!isDuplicateQuotaSlotError(error)) {
        throw error;
      }
    }
  }

  throw tooManyImagesError();
}

export default PatternImageUploadReservations;

load('imports/modules/threadColorCounts.js');

if (typeof migrationOptions === 'undefined') {
  throw new Error('Backfill options were not provided');
}

if (
  migrationOptions.target !== 'local' &&
  migrationOptions.target !== 'live'
) {
  throw new Error('Backfill target must be local or live');
}

if (
  migrationOptions.apply &&
  migrationOptions.target === 'live' &&
  !migrationOptions.confirmLive
) {
  throw new Error('Live writes require --confirm-live');
}

const BATCH_SIZE = 100;
const missingCountQuery = { threadColorCount: { $exists: false } };
const patterns = db.getSiblingDB(migrationOptions.database).collection('patterns');

console.log(
  `${migrationOptions.apply ? 'Applying' : 'Dry run'} for ${migrationOptions.target} database ${migrationOptions.database}.`,
);

const missingCount = await patterns.countDocuments(missingCountQuery);
console.log(`${missingCount} pattern(s) need a thread color count.`);

const cursor = patterns
  .find(missingCountQuery, {
    projection: {
      _id: 1,
      leftBorder: 1,
      palette: 1,
      rightBorder: 1,
      threading: 1,
    },
  })
  .batchSize(BATCH_SIZE);
const updates = [];
let processed = 0;
let modified = 0;

const flushUpdates = async () => {
  if (updates.length === 0) {
    return;
  }

  const result = await patterns.bulkWrite(updates, { ordered: false });
  modified += result.modifiedCount;
  updates.length = 0;
};

try {
  while (await cursor.hasNext()) {
    const pattern = await cursor.next();
    let threadColorCount;

    try {
      threadColorCount =
        ThreadColorCounts.getPatternThreadColorCount(pattern);
    } catch (error) {
      throw new Error(
        `Could not count colours for pattern ${pattern._id}: ${error.message}`,
      );
    }

    processed += 1;
    if (migrationOptions.apply) {
      updates.push({
        updateOne: {
          filter: {
            _id: pattern._id,
            ...missingCountQuery,
          },
          update: { $set: { threadColorCount } },
        },
      });
    }

    if (updates.length >= BATCH_SIZE) {
      await flushUpdates();
    }

    if (processed % BATCH_SIZE === 0) {
      console.log(`Processed ${processed} pattern(s).`);
    }
  }

  await flushUpdates();
} finally {
  await cursor.close();
}

if (!migrationOptions.apply) {
  console.log(`Dry run complete; ${processed} pattern(s) would be updated.`);
} else {
  const remaining = await patterns.countDocuments(missingCountQuery);
  if (remaining > 0) {
    throw new Error(
      `Backfill left ${remaining} pattern(s) without threadColorCount; rerun after investigating.`,
    );
  }

  console.log(`Backfill complete; updated ${modified} pattern(s).`);
}

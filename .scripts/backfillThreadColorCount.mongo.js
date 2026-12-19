load('imports/modules/threadColorCounts.js');
load('imports/modules/patternSearchFeatures.js');

const runBackfill = async () => {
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
  const projection = {
    _id: 1,
    hasIdlePicks: 1,
    hasMissedHole: 1,
    leftBorder: 1,
    palette: 1,
    patternDesign: 1,
    rightBorder: 1,
    threadColorCount: 1,
    threading: 1,
  };
  const patterns = db
    .getSiblingDB(migrationOptions.database)
    .getCollection('patterns');
  const totalPatterns = await patterns.countDocuments({});

  console.log(
    `${migrationOptions.apply ? 'Applying' : 'Dry run'} for ${migrationOptions.target} database ${migrationOptions.database}.`,
  );
  console.log(`Checking ${totalPatterns} pattern(s).`);

  const cursor = patterns
    .find({}, projection)
    .batchSize(BATCH_SIZE);
  const updates = [];
  let processed = 0;
  let wouldUpdate = 0;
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
      let derivedFields;

      try {
        derivedFields = {
          threadColorCount:
            ThreadColorCounts.getPatternThreadColorCount(pattern),
          ...PatternSearchFeatures.getPatternSearchFeatures(pattern),
        };
      } catch (error) {
        throw new Error(
          `Could not calculate derived fields for pattern ${pattern._id}: ${error.message}`,
        );
      }

      processed += 1;
      const needsUpdate = Object.keys(derivedFields).some(
        (field) => pattern[field] !== derivedFields[field],
      );
      if (needsUpdate) {
        wouldUpdate += 1;
      }

      if (migrationOptions.apply && needsUpdate) {
        const filter = { _id: pattern._id };
        Object.keys(derivedFields).forEach((field) => {
          filter[field] = Object.prototype.hasOwnProperty.call(pattern, field)
            ? pattern[field]
            : { $exists: false };
        });

        updates.push({
          updateOne: {
            filter,
            update: { $set: derivedFields },
          },
        });
      }

      if (updates.length >= BATCH_SIZE) {
        await flushUpdates();
      }

      if (processed % BATCH_SIZE === 0) {
        console.log(
          `Checked ${processed}/${totalPatterns}; ${wouldUpdate} pattern(s) need correction.`,
        );
      }
    }

    await flushUpdates();
  } finally {
    await cursor.close();
  }

  if (!migrationOptions.apply) {
    console.log(
      `Dry run complete; ${wouldUpdate} of ${processed} pattern(s) would be updated.`,
    );
  } else {
    const verificationCursor = patterns
      .find({}, projection)
      .batchSize(BATCH_SIZE);
    let remainingMismatches = 0;

    try {
      while (await verificationCursor.hasNext()) {
        const pattern = await verificationCursor.next();
        const expectedFields = {
          threadColorCount:
            ThreadColorCounts.getPatternThreadColorCount(pattern),
          ...PatternSearchFeatures.getPatternSearchFeatures(pattern),
        };
        if (
          Object.keys(expectedFields).some(
            (field) => pattern[field] !== expectedFields[field],
          )
        ) {
          remainingMismatches += 1;
        }
      }
    } finally {
      await verificationCursor.close();
    }

    if (remainingMismatches > 0) {
      throw new Error(
        `Backfill left ${remainingMismatches} pattern(s) with incorrect derived fields; rerun after investigating.`,
      );
    }

    console.log(
      `Backfill complete; updated ${modified} pattern(s) and verified ${totalPatterns}.`,
    );
  }
};

runBackfill().catch((error) => {
  console.error(error);
  quit(1);
});

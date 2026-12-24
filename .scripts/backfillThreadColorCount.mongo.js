load('imports/modules/threadColorCounts.js');
load('imports/modules/patternSearchFeatures.js');
load('imports/modules/patternDerivedFields.js');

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
  const MAX_UPDATE_ATTEMPTS = 5;
  const DERIVED_FIELDS = ['threadColorCount', 'hasIdlePicks', 'hasMissedHole'];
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
    modifiedAt: 1,
  };
  const patterns = db
    .getSiblingDB(migrationOptions.database)
    .getCollection('patterns');
  const totalPatterns = await patterns.countDocuments({});
  const SNAPSHOT_FIELDS = ['modifiedAt', ...DERIVED_FIELDS];
  const buildSnapshotFilter = (pattern) => {
    const filter = { _id: pattern._id };

    // modifiedAt tracks app writes; avoid embedded equality because JS reorders numeric keys.
    SNAPSHOT_FIELDS.forEach((field) => {
      filter[field] = Object.prototype.hasOwnProperty.call(pattern, field)
        ? pattern[field]
        : { $exists: false };
    });

    return filter;
  };
  const calculateDerivedFields = (pattern) => {
    try {
      return PatternDerivedFields.getPatternDerivedFields(pattern);
    } catch (error) {
      throw new Error(
        `Could not calculate derived fields for pattern ${pattern._id}: ${error.message}`,
      );
    }
  };
  const needsUpdate = (pattern, derivedFields) =>
    Object.keys(derivedFields).some(
      (field) => pattern[field] !== derivedFields[field],
    );

  console.log(
    `${migrationOptions.apply ? 'Applying' : 'Dry run'} for ${migrationOptions.target} database ${migrationOptions.database}.`,
  );
  console.log(`Checking ${totalPatterns} pattern(s).`);

  const cursor = patterns.find({}, projection).batchSize(BATCH_SIZE);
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
  const refreshAfterConflict = async (initialPattern) => {
    let pattern = initialPattern;

    for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt += 1) {
      const derivedFields = calculateDerivedFields(pattern);
      if (!needsUpdate(pattern, derivedFields)) {
        return;
      }

      const result = await patterns.updateOne(buildSnapshotFilter(pattern), {
        $set: derivedFields,
      });
      modified += result.modifiedCount;

      if (result.matchedCount > 0) {
        return;
      }

      pattern = await patterns.findOne({ _id: initialPattern._id }, projection);
      if (!pattern) {
        return;
      }
    }

    throw new Error(
      `Pattern ${initialPattern._id} changed repeatedly while backfilling derived fields.`,
    );
  };

  try {
    while (await cursor.hasNext()) {
      const pattern = await cursor.next();
      const derivedFields = calculateDerivedFields(pattern);

      processed += 1;
      const patternNeedsUpdate = needsUpdate(pattern, derivedFields);
      if (patternNeedsUpdate) {
        wouldUpdate += 1;
      }

      if (migrationOptions.apply && patternNeedsUpdate) {
        updates.push({
          updateOne: {
            filter: buildSnapshotFilter(pattern),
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
    let verifiedPatterns = 0;

    try {
      while (await verificationCursor.hasNext()) {
        const pattern = await verificationCursor.next();
        verifiedPatterns += 1;
        if (needsUpdate(pattern, calculateDerivedFields(pattern))) {
          await refreshAfterConflict(pattern);
        }
      }
    } finally {
      await verificationCursor.close();
    }

    console.log(
      `Backfill complete; updated ${modified} pattern(s) and verified ${verifiedPatterns}.`,
    );
  }
};

runBackfill().catch((error) => {
  console.error(error);
  quit(1);
});

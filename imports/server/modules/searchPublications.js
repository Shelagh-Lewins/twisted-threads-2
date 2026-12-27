import { Meteor } from 'meteor/meteor';
import { check } from 'meteor/check';
import {
  Patterns,
  Sets,
  Tags,
  ColorBooks,
  FAQ,
  ActionsLog,
  PatternPreviews,
  PatternImages,
} from '/imports/modules/collection';
import { escapeRegExp, getPatternSearchFilter } from './utils';
import {
  getPatternPermissionQuery,
  getSetPermissionQuery,
  getUserPermissionQuery,
  getVisiblePatternIds,
} from '/imports/modules/permissionQueries';
import { NUMBER_OF_THUMBNAILS_IN_SET } from '../../modules/parameters';

const hasSameIndexKey = (existingKey, requestedKey) => {
  const existingEntries = Object.entries(existingKey);
  const requestedEntries = Object.entries(requestedKey);

  return (
    existingEntries.length === requestedEntries.length &&
    requestedEntries.every(
      ([field, direction], index) =>
        existingEntries[index][0] === field &&
        existingEntries[index][1] === direction,
    )
  );
};

export const createIndexIfEquivalentExists = async (
  collection,
  key,
  options = {},
) => {
  try {
    return await collection.createIndex(key, options);
  } catch (error) {
    if (!error || error.code !== 85) {
      throw error;
    }

    const indexes = await collection.listIndexes().toArray();
    const equivalentIndex = indexes.find(
      (index) =>
        hasSameIndexKey(index.key, key) &&
        !index.unique &&
        !index.sparse &&
        index.expireAfterSeconds === undefined &&
        !index.partialFilterExpression &&
        !index.collation &&
        !index.hidden,
    );

    if (!equivalentIndex) {
      throw error;
    }

    return equivalentIndex.name;
  }
};

Meteor.startup(async () => {
  try {
    // create text indexes to support $text searches; safe to call multiple times
    await Patterns.rawCollection().createIndex({
      nameSort: 'text',
      name: 'text',
      tags: 'text',
    });
    await Sets.rawCollection().createIndex({
      nameSort: 'text',
      name: 'text',
      tags: 'text',
    });
    await Meteor.users.rawCollection().createIndex({ username: 'text' });
    await Tags.rawCollection().createIndex({ name: 'text' });

    // create single-field btree indexes for fields that previously used `index: 1` in SimpleSchema
    // Patterns
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { createdAt: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { createdBy: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { modifiedAt: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { numberOfTablets: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { threadColorCount: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { hasMissedHole: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { hasIdlePicks: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { sets: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { tags: 1 },
      { background: true },
    );

    // Compound indexes for common Patterns query patterns
    // These optimize queries that filter by isPublic + numberOfTablets and sort by nameSort or createdAt
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, numberOfTablets: 1, nameSort: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, numberOfTablets: 1, createdAt: -1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, isTwistNeutral: 1, numberOfTablets: 1, nameSort: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, isTwistNeutral: 1, numberOfTablets: 1, createdAt: -1 },
      { background: true },
    );

    // Keep the public listing sort ahead of the tablet range so MongoDB can
    // stop scanning once it has a page. The _id field breaks sort ties.
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, nameSort: 1, _id: 1, numberOfTablets: 1 },
      { name: 'public_pattern_name_page', background: true },
    );
    await createIndexIfEquivalentExists(
      Patterns.rawCollection(),
      { isPublic: 1, createdAt: -1, _id: 1, numberOfTablets: 1 },
      { name: 'public_pattern_date_page', background: true },
    );

    // ColorBooks
    await createIndexIfEquivalentExists(
      ColorBooks.rawCollection(),
      { createdAt: 1 },
      { name: 'c2_createdAt', background: true },
    );
    await createIndexIfEquivalentExists(
      ColorBooks.rawCollection(),
      { createdBy: 1 },
      { name: 'c2_createdBy', background: true },
    );
    await createIndexIfEquivalentExists(
      ColorBooks.rawCollection(),
      { isPublic: 1 },
      { name: 'c2_isPublic', background: true },
    );
    await createIndexIfEquivalentExists(
      ColorBooks.rawCollection(),
      { nameSort: 1 },
      { name: 'c2_nameSort', background: true },
    );

    // FAQ
    await createIndexIfEquivalentExists(
      FAQ.rawCollection(),
      { question: 1 },
      { background: true },
    );

    // ActionsLog
    await createIndexIfEquivalentExists(
      ActionsLog.rawCollection(),
      { userId: 1 },
      { background: true },
    );

    // PatternPreviews
    await createIndexIfEquivalentExists(
      PatternPreviews.rawCollection(),
      { patternId: 1 },
      { background: true },
    );

    // Sets
    await createIndexIfEquivalentExists(
      Sets.rawCollection(),
      { createdAt: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Sets.rawCollection(),
      { createdBy: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Sets.rawCollection(),
      { nameSort: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Sets.rawCollection(),
      { publicPatternsCount: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      Sets.rawCollection(),
      { tags: 1 },
      { background: true },
    );

    // PatternImages
    await createIndexIfEquivalentExists(
      PatternImages.rawCollection(),
      { createdAt: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      PatternImages.rawCollection(),
      { createdBy: 1 },
      { background: true },
    );
    await createIndexIfEquivalentExists(
      PatternImages.rawCollection(),
      { patternId: 1 },
      { background: true },
    );

    // Tags
    await createIndexIfEquivalentExists(
      Tags.rawCollection(),
      { name: 1 },
      { background: true },
    );
    console.info('Search indexes created (or already existed).');
  } catch (err) {
    console.error(
      'Could not create search indexes (check DB privileges):',
      err,
    );
  }
});

// publish matching patterns
Meteor.publish(
  'search.patterns',
  async function searchPatterns(searchTerm, limit = 20) {
  check(searchTerm, String);
  check(limit, Number);

  const trimmed = searchTerm.trim();

  // Return nothing if no search term provided
  if (!trimmed) {
    this.ready();
    return;
  }

  const permission = getPatternPermissionQuery(this.userId);
  const patternSearchFilter = getPatternSearchFilter(trimmed);

  const selector = {
    $and: [permission, patternSearchFilter],
  };

  const fields = {
    _id: 1,
    createdBy: 1,
    name: 1,
    numberOfTablets: 1,
    nameSort: 1,
    tags: 1,
  };

  const sort = { nameSort: 1 };

  const patterns = await Patterns.find(selector, {
    fields,
    sort,
    limit,
  }).fetchAsync();

  // fetch usernames for pattern owners
  const userIds = Array.from(
    new Set(patterns.map((p) => p.createdBy).filter(Boolean)),
  );
  const users = await Meteor.users
    .find(
      { _id: { $in: userIds.length ? userIds : [] } },
      { fields: { username: 1 } },
    )
    .fetchAsync();
  const usernameMap = Object.fromEntries(users.map((u) => [u._id, u.username]));

  // publish to dedicated searchPatterns collection with username included
  patterns.forEach((pattern) => {
    this.added('searchPatterns', pattern._id, {
      ...pattern,
      username: usernameMap[pattern.createdBy] || '',
      },
    );
  });

  this.ready();
});

// publish matching users
Meteor.publish('search.users', async function searchUsers(searchTerm, limit = 20) {
  check(searchTerm, String);
  check(limit, Number);

  const trimmed = searchTerm.trim();

  // Return nothing if no search term provided
  if (!trimmed) {
    this.ready();
    return;
  }

  const permission = getUserPermissionQuery(this.userId);

  const regex = new RegExp(escapeRegExp(trimmed), 'i');
  const selector = {
    $and: [permission, { username: { $regex: regex } }],
  };

  const fields = { _id: 1, username: 1 };
  const sort = { username: 1 };

  const users = await Meteor.users
    .find(selector, { fields, sort, limit })
    .fetchAsync();

  // publish to dedicated searchUsers collection
  users.forEach((user) => {
    this.added('searchUsers', user._id, user);
  });

  this.ready();
});

// publish matching sets
Meteor.publish('search.sets', async function searchSets(searchTerm, limit = 20) {
  check(searchTerm, String);
  check(limit, Number);

  const trimmed = searchTerm.trim();

  // Return nothing if no search term provided
  if (!trimmed) {
    this.ready();
    return;
  }

  const permission = getSetPermissionQuery(this.userId);

  const regex = new RegExp(escapeRegExp(trimmed), 'i');
  const matchingTags = await Tags.find({
    name: { $regex: regex },
  }).fetchAsync();
  const matchingTagNames = matchingTags.map((t) => t.name);

  const searchConditions = [
    { name: { $regex: regex } },
    { nameSort: { $regex: regex } },
  ];

  if (matchingTagNames.length) {
    searchConditions.push({ tags: { $in: matchingTagNames } });
  }

  const selector = {
    $and: [permission, { $or: searchConditions }],
  };

  const fields = {
    _id: 1,
    createdBy: 1,
    name: 1,
    nameSort: 1,
    patterns: 1,
    publicPatternsCount: 1,
  };

  const sort = { nameSort: 1 };

  const sets = await Sets.find(selector, { fields, sort, limit }).fetchAsync();

  // fetch usernames for set owners
  const userIds = Array.from(
    new Set(sets.map((s) => s.createdBy).filter(Boolean)),
  );
  const users = await Meteor.users
    .find(
      { _id: { $in: userIds.length ? userIds : [] } },
      { fields: { username: 1 } },
    )
    .fetchAsync();
  const usernameMap = Object.fromEntries(users.map((u) => [u._id, u.username]));

  // publish to dedicated searchSets collection with username and preview patterns included

  // use a simple loop, not forEach with async calls inside
  // to make sure awaits complete before publication is marked ready
  for (const set of sets) {
    // First filter to only visible patterns
    const visiblePatternIds = await getVisiblePatternIds(
      set.patterns,
      this.userId,
    );

    let previewPatterns = [];
    if (visiblePatternIds.length > 0) {
      const patternIds = visiblePatternIds.slice(
        0,
        NUMBER_OF_THUMBNAILS_IN_SET,
      );
      previewPatterns = await Patterns.find(
        { _id: { $in: patternIds } },
        { fields: { _id: 1, name: 1, createdBy: 1 } },
      ).fetchAsync();
    }

    this.added('searchSets', set._id, {
      ...set,
      patterns: previewPatterns,
      username: usernameMap[set.createdBy] || '',
    });
  }

  this.ready();
});

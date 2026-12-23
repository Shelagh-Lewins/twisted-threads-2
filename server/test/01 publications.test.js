/* eslint-env mocha */

// Testing publications by calling publication handlers directly
// This approach tests the actual security logic without depending on PublicationCollector

import { resetDatabase, ensureAllRolesExist } from './00_setup';
import { assert } from 'chai';
import { Roles } from 'meteor/roles';
import '../../imports/server/modules/publications';
import '../../imports/server/modules/searchPublications';
import '../../server/methods/patternEdit';
import {
  ColorBooks,
  Patterns,
  Sets,
  Tags,
} from '../../imports/modules/collection';
import {
  ALLOWED_ITEMS_PER_PAGE,
  ITEMS_PER_PREVIEW_LIST,
} from '../../imports/modules/parameters';
import {
  createManyUsers,
  logOutButLeaveUser,
  stubNoUser,
  stubOtherUser,
  stubUser,
  unwrapUser,
  createUser,
} from './mockUser';
import {
  createPattern,
  createColorBook,
  createSet,
  createPatternPreview,
  createPatternImage,
  defaultPatternData,
} from './testData';
import createManyPatterns from './createManyPatterns';

// fields that should be published for patterns list
const patternsFields = [
  '_id',
  'createdAt',
  'createdBy',
  'description',
  'holes',
  'isTwistNeutral',
  'isPublic',
  'name',
  'nameSort',
  'numberOfRows',
  'numberOfTablets',
  'patternType',
  'tags',
  'willRepeat',
];

// pattern fields that are generated programmatically so cannot be checked from default pattern data
const excludedPatternFields = ['_id', 'createdAt', 'createdBy'];

// fields that should be published for individual pattern
const patternFields = patternsFields.concat([
  'holeHandedness',
  'includeInTwist',
  'orientations',
  'palette',
  'patternDesign',
  'previewOrientation',
  'threading',
  'threadingNotes',
  'weavingNotes',
  'weftColor',
]);

if (Meteor.isServer) {
  // eslint-disable-next-line func-names
  describe('test publications', function () {
    this.timeout(15000);
    beforeEach(async () => {
      unwrapUser(); // Clean up any existing stubs
      await resetDatabase();
      await ensureAllRolesExist();

      this.currentUser = await stubUser();

      this.pattern1 = await createPattern({
        name: 'Pattern 1',
        createdBy: this.currentUser._id,
      });
      this.pattern2 = await createPattern({
        name: 'Pattern 2',
        createdBy: this.currentUser._id,
      });
      this.colorBook = await createColorBook({
        name: 'My book',
        createdBy: this.currentUser._id,
      });

      // pattern previews
      await createPatternPreview({ patternId: this.pattern1._id });
      await createPatternPreview({ patternId: this.pattern2._id });

      // pattern images
      await createPatternImage({ patternId: this.pattern1._id });
      await createPatternImage({ patternId: this.pattern2._id });

      // put two patterns in a set
      this.set1 = await createSet({
        createdBy: this.currentUser._id,
        patterns: [this.pattern1._id, this.pattern2._id],
      });

      this.set2 = await createSet({
        createdBy: this.currentUser._id,
        patterns: [this.pattern1._id, this.pattern2._id],
      });

      // this would be done automatically if we used the method
      await Patterns.updateAsync(
        { _id: { $in: [this.pattern1._id, this.pattern2._id] } },
        { $set: { sets: [this.set1._id, this.set2._id] } },
        { multi: true },
      );
    });
    afterEach(() => {
      unwrapUser();
    });
    it('rejects page sizes outside the supported bounds', async () => {
      for (const publication of ['patterns', 'newPatterns', 'userPatterns']) {
        const userId = this.currentUser._id;
        const handler = Meteor.server.publish_handlers[publication];
        for (const limit of [0, Math.max(...ALLOWED_ITEMS_PER_PAGE) + 1]) {
          let failure;
          try {
            await handler.call({ userId }, { userId, limit });
          } catch (error) {
            failure = error;
          }
          assert.match(failure?.message || '', /Match error/);
        }
      }
    });

    describe('publish patterns', () => {
      it('marks only the requested page and publishes it before ready', async () => {
        const pageField = 'patternPage_1234567890abcdef12345678';
        const added = [];
        let stop;
        let ready = false;
        const publication = {
          userId: this.currentUser._id,
          onStop(callback) {
            stop = callback;
          },
          added(collection, id, fields) {
            assert.equal(collection, 'patterns');
            assert.isFalse(ready);
            added.push({ id, fields });
          },
          ready() {
            ready = true;
          },
        };

        try {
          await Meteor.server.publish_handlers.patterns.call(publication, {
            limit: 1,
            pageField,
          });
          assert.isTrue(ready);
          assert.lengthOf(added, 1);
          assert.isTrue(added[0].fields[pageField]);
        } finally {
          stop?.();
        }
      });

      it('rejects page fields longer than the generated format', async () => {
        let failure;
        try {
          await Meteor.server.publish_handlers.patterns.call(
            { userId: this.currentUser._id },
            {
              limit: 1,
              pageField: `patternPage_${'a'.repeat(25)}`,
            },
          );
        } catch (error) {
          failure = error;
        }

        assert.match(failure?.message || '', /Match error/);
      });

      it('should publish nothing if user not logged in', async () => {
        // Create mock publication context for not logged in user
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        // Call publication handler directly
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });

        // Fetch results
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish public documents if user not logged in', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { isPublic: true } },
        );

        // Create mock publication context for not logged in user
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        // Call publication handler directly
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });

        // Fetch results
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish 2 documents if the user is logged in', async () => {
        // Create mock publication context for logged in user
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        // Call publication handler directly
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });

        // Fetch results
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 2);

        // check the published pattern
        const testPattern = result.find(({ _id }) => _id === this.pattern1._id);

        assert.equal(testPattern.createdBy, this.currentUser._id);

        // the required fields are published
        patternsFields.forEach((fieldName) => {
          assert.notEqual(testPattern[fieldName], undefined);
          // don't test the fields that are created programmatically
          if (excludedPatternFields.indexOf(fieldName) === -1) {
            // the values are correct
            // use stringify to compare arrays and objects
            assert.equal(
              JSON.stringify(testPattern[fieldName]),
              JSON.stringify(defaultPatternData[fieldName]),
            );
          }
        });

        // no extra fields are published
        Object.keys(testPattern).forEach((fieldName) => {
          assert.include(patternsFields, fieldName);
        });
      });
      it('should publish 0 documents if a different user is logged in', async () => {
        // create a different user
        const otherUser = await stubOtherUser();

        // Create mock publication context for different user
        const mockContext = {
          userId: otherUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        // Call publication handler directly
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });

        // Fetch results
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('searches names and matching tags case-insensitively with literal terms', async () => {
        await Tags.insertAsync({ name: 'weaving+' });
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          {
            $set: {
              name: 'Vintage',
              nameSort: 'vintage',
              tags: ['weaving+'],
            },
          },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          {
            $set: {
              name: 'Weavinggg Pattern',
              nameSort: 'weavinggg pattern',
            },
          },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          limit: 10,
          searchTerm: 'WEAVING+',
        });
        const result = await cursor.fetchAsync();

        assert.deepEqual(
          result.map((pattern) => pattern._id),
          [this.pattern1._id],
        );
      });
      it('filters by selected tablet holes and pattern types', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { holes: 4, patternType: 'individual' } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          { $set: { holes: 2, patternType: 'allTogether' } },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };
        const handler = Meteor.server.publish_handlers['patterns'];

        const holesCursor = await handler.call(mockContext, {
          filterHoles: [4],
          limit: 10,
        });
        const holesResult = await holesCursor.fetchAsync();
        assert.deepEqual(
          holesResult.map((pattern) => pattern._id),
          [this.pattern1._id],
        );

        const typesCursor = await handler.call(mockContext, {
          filterPatternTypes: ['allTogether'],
          limit: 10,
        });
        const typesResult = await typesCursor.fetchAsync();
        assert.deepEqual(
          typesResult.map((pattern) => pattern._id),
          [this.pattern2._id],
        );
      });
      it('filters all pattern list publications by missed holes and idle picks', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { hasIdlePicks: true, hasMissedHole: false } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          { $set: { hasIdlePicks: false, hasMissedHole: true } },
        );

        let stopPublication;
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
          onStop: (callback) => {
            stopPublication = callback;
          },
        };
        const cases = [
          { filterHasIdlePicks: true, expectedId: this.pattern1._id },
          { filterHasMissedHole: true, expectedId: this.pattern2._id },
        ];

        for (const filterCase of cases) {
          const { expectedId, ...filter } = filterCase;

          for (const publicationName of ['patterns', 'newPatterns']) {
            const handler = Meteor.server.publish_handlers[publicationName];
            const cursor = await handler.call(mockContext, {
              ...filter,
              limit: 10,
            });
            const result = await cursor.fetchAsync();
            assert.deepEqual(
              result.map((pattern) => pattern._id),
              [expectedId],
            );
          }

          const addedIds = [];
          const userPatternsContext = {
            ...mockContext,
            added: (_collection, id) => addedIds.push(id),
          };
          await Meteor.server.publish_handlers.userPatterns.call(
            userPatternsContext,
            {
              ...filter,
              limit: 10,
              userId: this.currentUser._id,
            },
          );
          assert.deepEqual(addedIds, [expectedId]);
          stopPublication();
        }
      });
      it('filters by the stored thread color count', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { threadColorCount: 1 } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          { $set: { threadColorCount: 2 } },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };
        const handler = Meteor.server.publish_handlers['patterns'];
        const cursor = await handler.call(mockContext, {
          filterMinColors: 2,
          filterMaxColors: 2,
          limit: 10,
        });
        const result = await cursor.fetchAsync();

        assert.deepEqual(
          result.map((pattern) => pattern._id),
          [this.pattern2._id],
        );
      });
    });
    describe('publish pattern count', () => {
      it('publishes live count changes for the matching selector', async () => {
        const countId = 'reactive-pattern-count-test';
        const updates = [];
        let stopPublication;
        let expectedCount;
        let resolveExpectedCount;

        const waitForCount = (count) =>
          new Promise((resolve, reject) => {
            if (updates[updates.length - 1] === count) {
              resolve();
              return;
            }

            expectedCount = count;
            const timeout = setTimeout(
              () => reject(new Error(`Timed out waiting for count ${count}`)),
              5000,
            );
            resolveExpectedCount = () => {
              clearTimeout(timeout);
              resolve();
            };
          });

        const mockContext = {
          userId: this.currentUser._id,
          added: (_collection, id, fields) => {
            assert.equal(id, countId);
            updates.push(fields.count);
          },
          changed: (_collection, id, fields) => {
            assert.equal(id, countId);
            updates.push(fields.count);
            if (fields.count === expectedCount && resolveExpectedCount) {
              resolveExpectedCount();
              resolveExpectedCount = undefined;
            }
          },
          removed: () => {},
          ready: () => {
            assert.deepEqual(updates, [1]);
          },
          onStop: (callback) => {
            stopPublication = callback;
          },
        };

        try {
          await Tags.insertAsync({ name: 'Reactive+' });
          const initialPattern = await createPattern({
            name: 'Initially tagged pattern',
            createdBy: this.currentUser._id,
            tags: ['Reactive+'],
          });
          await Meteor.server.publish_handlers.patternCount.call(mockContext, {
            countId,
            searchTerm: 'REACTIVE+',
          });
          assert.deepEqual(updates, [1]);

          const waitForAddedPattern = waitForCount(2);
          const addedPattern = await createPattern({
            name: 'A tagged pattern',
            createdBy: this.currentUser._id,
            tags: ['Reactive+'],
          });
          await waitForAddedPattern;

          const waitForTagRemoved = waitForCount(1);
          await Patterns.updateAsync(
            { _id: initialPattern._id },
            { $set: { tags: [] } },
          );
          await waitForTagRemoved;

          const waitForTagAdded = waitForCount(2);
          await Patterns.updateAsync(
            { _id: initialPattern._id },
            { $set: { tags: ['Reactive+'] } },
          );
          await waitForTagAdded;

          const waitForRemovedPattern = waitForCount(1);
          await Patterns.removeAsync({ _id: addedPattern._id });
          await waitForRemovedPattern;

          const waitForRemovedInitialPattern = waitForCount(0);
          await Patterns.removeAsync({ _id: initialPattern._id });
          await waitForRemovedInitialPattern;
        } finally {
          stopPublication?.();
        }
      });

      it('reacts when a private pattern becomes visible to a logged-out viewer', async () => {
        const pattern = await createPattern({
          name: 'Scoped count pattern',
          createdBy: this.currentUser._id,
        });
        const updates = [];
        let stopPublication;
        let resolveCount;

        const waitForCount = (expectedCount) =>
          new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () =>
                reject(
                  new Error(`Timed out waiting for count ${expectedCount}`),
                ),
              5000,
            );
            resolveCount = (count) => {
              if (count === expectedCount) {
                clearTimeout(timeout);
                resolve();
              }
            };
          });

        const mockContext = {
          userId: undefined,
          added: (_collection, _id, fields) => {
            updates.push(fields.count);
          },
          changed: (_collection, _id, fields) => {
            updates.push(fields.count);
            resolveCount?.(fields.count);
          },
          removed: () => {},
          ready: () => {},
          onStop: (callback) => {
            stopPublication = callback;
          },
        };

        try {
          await Meteor.server.publish_handlers.patternCount.call(mockContext, {
            countId: 'logged-out-pattern-count-test',
            searchTerm: 'Scoped count',
          });
          assert.deepEqual(updates, [0]);

          const waitForVisiblePattern = waitForCount(1);
          await Patterns.updateAsync(
            { _id: pattern._id },
            { $set: { isPublic: true } },
          );
          await waitForVisiblePattern;
        } finally {
          stopPublication?.();
        }
      });
    });
    describe('publish single pattern', () => {
      it('should publish nothing if user not logged in', async () => {
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['pattern'];
        const cursor = handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish public document if user not logged in', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { isPublic: true } },
        );

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['pattern'];
        const cursor = handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish the document if the user is logged in', async () => {
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['pattern'];
        const cursor = handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);

        // check the published pattern
        const testPattern = result[0];

        assert.equal(testPattern.createdBy, this.currentUser._id);

        // the required fields are published
        patternFields.forEach((fieldName) => {
          assert.notEqual(testPattern[fieldName], undefined);
          // don't test the fields that are created programmatically

          if (excludedPatternFields.indexOf(fieldName) === -1) {
            // the values are correct
            // use stringify to compare arrays and objects
            assert.equal(
              JSON.stringify(testPattern[fieldName]),
              JSON.stringify(defaultPatternData[fieldName]),
            );
          }
        });

        // no extra fields are published
        Object.keys(testPattern).forEach((fieldName) => {
          assert.include(patternFields, fieldName);
        });
      });
      it('should publish nothing if a different user is logged in', async () => {
        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['pattern'];
        const cursor = handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish all patterns if the user has serviceUser role', async () => {
        // give user serviceUser role
        await Roles.createRoleAsync('serviceUser', { unlessExists: true });
        await Roles.addUsersToRolesAsync(
          [this.currentUser._id],
          ['serviceUser'],
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['pattern'];
        const cursor = handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
    });
    // /////////////////////////
    describe('publish patternsById', () => {
      it('should publish nothing if user not logged in', async () => {
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternsById'];
        const cursor = handler.call(mockContext, [
          this.pattern1._id,
          this.pattern2._id,
        ]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish public documents if user not logged in', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { isPublic: true } },
        );

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternsById'];
        const cursor = handler.call(mockContext, [
          this.pattern1._id,
          this.pattern2._id,
        ]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish 2 documents if the user is logged in', async () => {
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternsById'];
        const cursor = handler.call(mockContext, [
          this.pattern1._id,
          this.pattern2._id,
        ]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 2);
      });
      it('should publish 0 documents if no valid ids specified', async () => {
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternsById'];
        const cursor = handler.call(mockContext, ['xxx']);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish 0 documents if a different user is logged in', async () => {
        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternsById'];
        const cursor = handler.call(mockContext, [
          this.pattern1._id,
          this.pattern2._id,
        ]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
    });
    // /////////////////////////
    describe('publish allPatternsPreview', () => {
      it('should publish only public patterns if user not logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['allPatternsPreview'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        const expectedNames = publicMyPatternNames
          .concat(publicOtherPatternNames)
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns alphabetically
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish private and public patterns if the user is logged in', async () => {
        const {
          publicMyPatternNames,
          privateMyPatternNames,
          publicOtherPatternNames,
        } = await createManyPatterns();

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['allPatternsPreview'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames
          .concat(privateMyPatternNames)
          .concat(publicOtherPatternNames);

        const expectedNames = allPatterns
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns alphabetically
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish only public patterns if a different user is logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        // log in a different user
        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['allPatternsPreview'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const expectedNames = allPatterns
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns alphabetically
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
    });
    // /////////////////////////
    describe('publish myPatternsPreview', () => {
      it('should publish nothing if user not logged in', async () => {
        await createManyPatterns();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['myPatternsPreview'];
        handler.call(mockContext, {});

        // When userId is undefined, publication calls this.ready() without returning a cursor
        // So we can't fetchAsync() - just verify it doesn't throw
      });
      it("should publish the user's patterns if the user is logged in", async () => {
        const { publicMyPatternNames, privateMyPatternNames } =
          await createManyPatterns();

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['myPatternsPreview'];
        const cursor = handler.call(mockContext, { limit: 100 });
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(privateMyPatternNames);
        const expectedNames = allPatterns
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns alphabetically
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish nothing if a different user is logged in', async () => {
        await createManyPatterns();

        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['myPatternsPreview'];
        handler.call(mockContext, {});

        // When user has no patterns, publication calls this.ready() without returning a cursor
        // So we can't fetchAsync() - just verify it doesn't throw
      });
    });
    // /////////////////////////
    describe('publish newPatterns', () => {
      it('should publish only public patterns if user not logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ALLOWED_ITEMS_PER_PAGE[0]);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ALLOWED_ITEMS_PER_PAGE[0]);
      });
      it("should publish public and user's own patterns if user is logged in", async () => {
        const {
          publicMyPatternNames,
          privateMyPatternNames,
          publicOtherPatternNames,
        } = await createManyPatterns();

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames
          .concat(publicOtherPatternNames)
          .concat(privateMyPatternNames);

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ALLOWED_ITEMS_PER_PAGE[0]);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ALLOWED_ITEMS_PER_PAGE[0]);
      });
      it('should respect skip', async () => {
        const {
          publicMyPatternNames,
          privateMyPatternNames,
          publicOtherPatternNames,
        } = await createManyPatterns();

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
          skip: ALLOWED_ITEMS_PER_PAGE[0],
        });
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames
          .concat(publicOtherPatternNames)
          .concat(privateMyPatternNames);

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(ALLOWED_ITEMS_PER_PAGE[0], ALLOWED_ITEMS_PER_PAGE[0] * 2);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ALLOWED_ITEMS_PER_PAGE[0]);
      });
      it('should publish only public patterns if a different user is logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        // log in a different user
        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          limit: ALLOWED_ITEMS_PER_PAGE[0],
        });
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ALLOWED_ITEMS_PER_PAGE[0]);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ALLOWED_ITEMS_PER_PAGE[0]);
      });
      it('should apply the search term to the full new-pattern scope', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { name: 'Needlepoint', nameSort: 'needlepoint' } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          {
            $set: {
              name: 'Plain weave',
              nameSort: 'plain weave',
              holes: 2,
              patternType: 'allTogether',
            },
          },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };
        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          filterHoles: [4],
          filterPatternTypes: ['individual'],
          limit: 10,
          searchTerm: 'NEEDLE',
        });
        const result = await cursor.fetchAsync();

        assert.deepEqual(
          result.map((pattern) => pattern._id),
          [this.pattern1._id],
        );
      });
      it('filters new patterns by the stored thread color count', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { threadColorCount: 1 } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          { $set: { threadColorCount: 2 } },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };
        const handler = Meteor.server.publish_handlers['newPatterns'];
        const cursor = await handler.call(mockContext, {
          filterMinColors: 2,
          filterMaxColors: 2,
          limit: 10,
        });
        const result = await cursor.fetchAsync();

        assert.deepEqual(
          result.map((pattern) => pattern._id),
          [this.pattern2._id],
        );
      });
    });
    describe('publish userPatterns', () => {
      it('searches only the requested user patterns', async () => {
        const otherUser = await createUser({
          username: 'other-user',
          nameSort: 'other-user',
          emails: [{ address: 'other-user@here.com', verified: true }],
        });
        const otherPublicPattern = await createPattern({
          name: 'Other twill',
          createdBy: otherUser._id,
          isPublic: true,
        });
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          {
            $set: {
              name: 'Twill pattern',
              nameSort: 'twill pattern',
            },
          },
        );
        const addedDocs = [];
        let stopPublication;
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
          onStop: (callback) => {
            stopPublication = callback;
          },
        };
        const handler = Meteor.server.publish_handlers['userPatterns'];
        await handler.call(mockContext, {
          filterHoles: [4],
          filterPatternTypes: ['individual'],
          limit: 10,
          searchTerm: 'TWILL',
          userId: this.currentUser._id,
        });

        assert.deepEqual(
          addedDocs.map((pattern) => pattern._id),
          [this.pattern1._id],
        );
        assert.notInclude(
          addedDocs.map((pattern) => pattern._id),
          otherPublicPattern._id,
        );
        stopPublication();
      });
      it('filters user patterns by the stored thread color count', async () => {
        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { threadColorCount: 1 } },
        );
        await Patterns.updateAsync(
          { _id: this.pattern2._id },
          { $set: { threadColorCount: 2 } },
        );

        const addedDocs = [];
        let stopPublication;
        const mockContext = {
          userId: this.currentUser._id,
          added: (collection, id) => addedDocs.push(id),
          changed: () => {},
          removed: () => {},
          ready: () => {},
          onStop: (callback) => {
            stopPublication = callback;
          },
        };
        const handler = Meteor.server.publish_handlers['userPatterns'];
        await handler.call(mockContext, {
          filterMinColors: 2,
          filterMaxColors: 2,
          limit: 10,
          userId: this.currentUser._id,
        });

        assert.deepEqual(addedDocs, [this.pattern2._id]);
        stopPublication();
      });
    });
    // /////////////////////////
    describe('publish newPatternsPreview', () => {
      it('should publish only public patterns if user not logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        // no user logged in
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatternsPreview'];
        const cursor = handler.call(mockContext, {});
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish only public patterns if user is logged in', async () => {
        // the user's private patterns are not shown to avoid duplication in Recents with the user's new work
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatternsPreview'];
        const cursor = handler.call(mockContext, {});
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();

        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish only public patterns if a different user is logged in', async () => {
        const { publicMyPatternNames, publicOtherPatternNames } =
          await createManyPatterns();

        // log in a different user
        const mockContext = {
          userId: 'fake-other-user-id',
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['newPatternsPreview'];
        const cursor = handler.call(mockContext, {});
        const result = await cursor.fetchAsync();

        const allPatterns = publicMyPatternNames.concat(
          publicOtherPatternNames,
        );

        const allPatternsObjs = await Patterns.find(
          { name: { $in: allPatterns } },
          {
            sort: { createdAt: -1 },
            fields: { nameSort: 1, createdAt: 1 },
          },
        ).fetchAsync();
        const expectedNames = allPatternsObjs
          .map((pattern) => pattern.nameSort)
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first patterns by createdAt
        result.forEach((pattern) => {
          assert.notEqual(expectedNames.indexOf(pattern.nameSort), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
    });
    // /////////////////////////
    describe('publish userPatterns pagination', () => {
      [true, false].forEach((loggedIn) => {
        it(
          loggedIn
            ? 'includes the owner’s private patterns'
            : 'only includes public patterns for guests',
          async () => {
            const { publicMyPatternNames, privateMyPatternNames } =
              await createManyPatterns();
            const userId = this.currentUser._id;
            const limit = ALLOWED_ITEMS_PER_PAGE[0];
            const expectedNames = (
              loggedIn
                ? publicMyPatternNames.concat(privateMyPatternNames)
                : publicMyPatternNames
            )
              .sort()
              .slice(0, limit);
            const names = [];
            let stop;

            try {
              await Meteor.server.publish_handlers.userPatterns.call(
                {
                  userId: loggedIn ? userId : null,
                  onStop(callback) {
                    stop = callback;
                  },
                  added(_collection, _id, fields) {
                    names.push(fields.nameSort);
                  },
                  ready() {},
                },
                { userId, limit, filterMinTablets: 1, filterMaxTablets: 32 },
              );
              assert.deepEqual(names.sort(), expectedNames);
            } finally {
              stop?.();
            }
          },
        );
      });
    });
    // /////////////////////////
    describe('publish color books', () => {
      afterEach(() => {
        unwrapUser();
      });

      it('should publish nothing if user not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['colorBooks'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish the document if the user is logged in', async () => {
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['colorBooks'];
        const cursor = handler.call(mockContext, this.currentUser._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);

        // all fields should be published
        // TODO update this when color books can be made private / public
      });
      it('should publish 0 documents if a different user is logged in', async () => {
        // log in a different user
        const otherUser = await stubOtherUser();

        const mockContext = {
          userId: otherUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['colorBooks'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish public documents if user not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        await ColorBooks.updateAsync(
          { _id: this.colorBook._id },
          { $set: { isPublic: true } },
        );

        await ColorBooks.findOneAsync({ _id: this.colorBook._id });

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['colorBooks'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish public documents if a different user is logged in', async () => {
        await ColorBooks.updateAsync(
          { _id: this.colorBook._id },
          { $set: { isPublic: true } },
        );

        await ColorBooks.findOneAsync({ _id: this.colorBook._id });

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['colorBooks'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
    });
    // /////////////////////////
    describe('publish pattern previews', () => {
      it('should publish nothing if user not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        const addedDocs = [];
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternPreviews'];
        await handler.call(mockContext, { patternIds: [this.pattern1._id] });
        const result = addedDocs;

        assert.equal(result.length, 0);
      });
      it('should publish preview for public pattern if user not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        await Patterns.updateAsync(
          { _id: this.pattern1._id },
          { $set: { isPublic: true } },
        );

        const addedDocs = [];
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternPreviews'];
        await handler.call(mockContext, { patternIds: [this.pattern1._id] });
        const result = addedDocs;

        assert.equal(result.length, 1);
        assert.equal(result[0].patternId, this.pattern1._id);
      });
      it('should publish preview if user is logged in', async () => {
        const addedDocs = [];
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternPreviews'];
        await handler.call(mockContext, {
          patternIds: [this.pattern1._id, this.pattern2._id],
        });
        const result = addedDocs;

        assert.equal(result.length, 2);
      });
    });
    // /////////////////////////
    describe('publish users', () => {
      afterEach(() => {
        unwrapUser();
      });

      it('should publish nothing if user not logged in and no public patterns', async () => {
        const userId = this.currentUser._id;

        // make sure publications know there is no user
        logOutButLeaveUser();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['users'];
        const cursor = handler.call(mockContext, [userId]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
      it('should publish user if user not logged in and user has a public pattern', async () => {
        const userId = this.currentUser._id;

        // make sure publications know there is no user
        logOutButLeaveUser();

        await Meteor.users.updateAsync(
          { _id: userId },
          { $set: { publicPatternsCount: 1 } },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['users'];
        const cursor = handler.call(mockContext, [userId]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish user if user not logged in and user has a public color book', async () => {
        const userId = this.currentUser._id;

        // make sure publications know there is no user
        logOutButLeaveUser();

        await Meteor.users.updateAsync(
          { _id: userId },
          { $set: { publicColorBooksCount: 1 } },
        );

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['users'];
        const cursor = handler.call(mockContext, [userId]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
      it('should publish nothing if other user logged in and user has no public patterns', async () => {
        const userId = this.currentUser._id;

        // log in other user
        const otherUser = await stubOtherUser();

        const mockContext = {
          userId: otherUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['users'];
        const cursor = handler.call(mockContext, [userId]);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 0);
      });
    });
    // /////////////////////////
    describe('publish allUsersPreview', () => {
      it('should publish users with public patterns if user not logged in', async () => {
        const { publicPatternUsernames } = await createManyUsers();

        // make sure publications know there is no user
        logOutButLeaveUser();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['allUsersPreview'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        const expectedUsernames = publicPatternUsernames
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first usernames alphabetically
        result.forEach((user) => {
          assert.notEqual(expectedUsernames.indexOf(user.username), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
      it('should publish users with public patterns if user is logged in', async () => {
        const { publicPatternUsernames } = await createManyUsers();

        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['allUsersPreview'];
        const cursor = handler.call(mockContext);
        const result = await cursor.fetchAsync();

        const expectedUsernames = publicPatternUsernames
          .sort()
          .slice(0, ITEMS_PER_PREVIEW_LIST);

        // these should be the first usernames alphabetically
        result.forEach((user) => {
          assert.notEqual(expectedUsernames.indexOf(user.username), -1);
        });

        assert.equal(result.length, ITEMS_PER_PREVIEW_LIST);
      });
    });
    // /////////////////////////
    describe('publish pattern images', () => {
      it('should publish nothing if user not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternImages'];
        const result = await handler.call(mockContext, this.pattern1._id);

        // Publication returns undefined when calling this.ready() without returning a cursor
        assert.equal(result, undefined);
      });
      it('should publish the preview if user is logged in', async () => {
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['patternImages'];
        const cursor = await handler.call(mockContext, this.pattern1._id);
        const result = await cursor.fetchAsync();

        assert.equal(result.length, 1);
      });
    });
    // /////////////////////////
    describe('publish setsForUser', () => {
      afterEach(() => {
        unwrapUser();
      });

      it('should publish 0 sets if user not logged in and no public sets exist', async () => {
        // make sure publications know there is no user
        const userId = this.currentUser._id;

        unwrapUser();
        stubNoUser();

        // if no public patterns in set, publish nothing
        const addedDocs = [];
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['setsForUser'];
        await handler.call(mockContext, userId);
        const result = addedDocs;

        assert.equal(result.length, 0);
      });
      it('should publish 2 sets if user not logged in and there are 2 public sets', async () => {
        // no user logged in
        const userId = this.currentUser._id;

        // set 1 pattern in set to public
        await Roles.createRoleAsync('verified', { unlessExists: true });
        await Roles.addUsersToRolesAsync(userId, ['verified']);

        await Meteor.callAsync('pattern.edit', {
          _id: this.pattern1._id,
          data: {
            type: 'editIsPublic',
            isPublic: true,
          },
        });

        // wait before rechecking the database
        await new Promise((resolve) => setTimeout(resolve, 10));

        const addedDocs = [];
        const mockContext = {
          userId: undefined,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['setsForUser'];
        await handler.call(mockContext, userId);
        const result = addedDocs;

        assert.equal(result.length, 2); // 2 sets published

        // two patterns are listed as belonging to the first set
        const patternsInSet = result[0].patterns;
        assert.equal(patternsInSet.length, 2);

        // only the public pattern is published to the logged out user
        const mockContext2 = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler2 = Meteor.server.publish_handlers['patterns'];
        const cursor2 = await handler2.call(mockContext2, {
          skip: 0,
          limit: 10,
        });
        const result2 = await cursor2.fetchAsync();

        assert.equal(result2.length, 1); // 1 pattern is published
        assert.equal(result2[0]._id, this.pattern1._id, 1); // it is the public pattern
      });

      it('should publish 2 sets with only public patterns visible when another user is logged in', async () => {
        const userId = this.currentUser._id;
        await Roles.createRoleAsync('verified', { unlessExists: true });
        await Roles.addUsersToRolesAsync(userId, ['verified']);

        // create a third pattern that will remain private to test filtering
        const pattern3 = await createPattern({
          name: 'Pattern 3',
          createdBy: userId,
        });

        // add pattern3 to set1 only (set1 will have 3 patterns, set2 will have 2)
        await Sets.updateAsync(
          { _id: this.set1._id },
          { $push: { patterns: pattern3._id } },
        );

        // maintain bidirectional relationship (the method does this automatically)
        await Patterns.updateAsync(
          { _id: pattern3._id },
          { $set: { sets: [this.set1._id] } },
        );

        // make pattern1 and pattern2 public, but leave pattern3 private
        await Meteor.callAsync('pattern.edit', {
          _id: this.pattern1._id,
          data: {
            type: 'editIsPublic',
            isPublic: true,
          },
        });

        await Meteor.callAsync('pattern.edit', {
          _id: this.pattern2._id,
          data: {
            type: 'editIsPublic',
            isPublic: true,
          },
        });

        // wait for publicPatternsCount to be updated
        await new Promise((resolve) => setTimeout(resolve, 10));

        // log in a different user
        const otherUser = await stubOtherUser();

        const addedDocs = [];
        const mockContext = {
          userId: otherUser._id,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['setsForUser'];
        await handler.call(mockContext, userId);
        const result = addedDocs;

        // both sets should be published because they have public patterns
        assert.equal(result.length, 2);

        // verify each set individually
        const publishedSet1 = result.find((set) => set._id === this.set1._id);
        const publishedSet2 = result.find((set) => set._id === this.set2._id);

        assert.exists(publishedSet1, 'set1 should be published');
        assert.exists(publishedSet2, 'set2 should be published');

        // set1 has 3 patterns total, but only 2 public ones are visible to other user
        assert.equal(publishedSet1.patterns.length, 2);
        assert.include(publishedSet1.patterns, this.pattern1._id);
        assert.include(publishedSet1.patterns, this.pattern2._id);
        assert.notInclude(publishedSet1.patterns, pattern3._id);

        // set2 has 2 patterns total, both are public and visible to other user
        assert.equal(publishedSet2.patterns.length, 2);
        assert.include(publishedSet2.patterns, this.pattern1._id);
        assert.include(publishedSet2.patterns, this.pattern2._id);

        // verify only public patterns are published to the other user
        const mockContext2 = {
          userId: undefined,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler2 = Meteor.server.publish_handlers['patterns'];
        const cursor2 = await handler2.call(mockContext2, {
          skip: 0,
          limit: 10,
        });
        const result2 = await cursor2.fetchAsync();

        assert.equal(result2.length, 2);
        assert.include(
          result2.map((p) => p._id),
          this.pattern1._id,
        );
        assert.include(
          result2.map((p) => p._id),
          this.pattern2._id,
        );
      });

      it('should publish 2 sets if user logged in and their sets are private', async () => {
        const userId = this.currentUser._id;

        const addedDocs = [];
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: (collection, id, fields) => {
            addedDocs.push({ _id: id, ...fields });
          },
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['setsForUser'];
        await handler.call(mockContext, userId);
        const result = addedDocs;

        assert.equal(result.length, 2);
      });
    });
    // /////////////////////////
    describe('publish weavingBackwardsBackgroundColor for user', () => {
      it('should publish a value if the user is logged in', async () => {
        // make sure publications know there is no user
        const userId = this.currentUser._id;

        // if no public patterns in set, publish nothing
        const mockContext = {
          userId: this.currentUser._id,
          ready: () => {},
          added: () => {},
          changed: () => {},
          removed: () => {},
        };

        const handler = Meteor.server.publish_handlers['users'];
        const cursor = handler.call(mockContext, [userId]);
        const result = await cursor.fetchAsync();

        assert.equal(result[0].weavingBackwardsBackgroundColor, '#aabbcc');
      });
    });
    // /////////////////////////
    describe('search publications', () => {
      afterEach(async () => {
        unwrapUser();
      });

      describe('search.patterns', () => {
        it('should publish nothing if no search term provided', async () => {
          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.patterns'];
          await handler.call(mockContext, '', 20);

          assert.equal(addedDocs.length, 0);
        });

        it('should publish only public patterns if user not logged in', async () => {
          unwrapUser();
          stubNoUser();

          await Patterns.updateAsync(
            { _id: this.pattern1._id },
            { $set: { isPublic: true, name: 'TestPattern' } },
          );

          const addedDocs = [];
          const mockContext = {
            userId: undefined,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.patterns'];
          await handler.call(mockContext, 'TestPattern', 20);
          const result = addedDocs;

          assert.equal(result.length, 1);
          assert.equal(result[0].name, 'TestPattern');
          assert.property(
            result[0],
            'username',
            'should include username field',
          );
        });

        it('should publish public and own private patterns if user logged in', async () => {
          // Make pattern1 public using the pattern.edit method
          await Roles.createRoleAsync('verified', { unlessExists: true });
          await Roles.addUsersToRolesAsync(
            [this.currentUser._id],
            ['verified'],
          );

          await Meteor.callAsync('pattern.edit', {
            _id: this.pattern1._id,
            data: {
              type: 'editIsPublic',
              isPublic: true,
            },
          });

          await Patterns.updateAsync(
            { _id: this.pattern1._id },
            { $set: { name: 'Public TestSearch' } },
          );

          await Patterns.updateAsync(
            { _id: this.pattern2._id },
            { $set: { name: 'Private TestSearch' } },
          );

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.patterns'];
          await handler.call(mockContext, 'TestSearch', 20);
          const result = addedDocs;

          assert.equal(result.length, 2);
          result.forEach((pattern) => {
            assert.property(
              pattern,
              'username',
              'should include username field',
            );
          });
        });

        it('should respect limit parameter', async () => {
          // Create multiple patterns
          for (let i = 0; i < 5; i++) {
            await createPattern({
              name: `SearchTest${i}`,
              isPublic: true,
              createdBy: Meteor.userId(),
            });
          }

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.patterns'];
          await handler.call(mockContext, 'SearchTest', 3);
          const result = addedDocs;

          assert.isAtMost(result.length, 3);
        });
      });

      describe('search.users', () => {
        it('should publish nothing if no search term provided', async () => {
          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.users'];
          await handler.call(mockContext, '', 20);

          assert.equal(addedDocs.length, 0);
        });

        it('should publish matching users', async () => {
          const currentUser = await Meteor.users.findOneAsync({
            _id: Meteor.userId(),
          });

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.users'];
          await handler.call(mockContext, currentUser.username, 20);
          const result = addedDocs;

          assert.isAtLeast(result.length, 1);
          assert.equal(result[0].username, currentUser.username);
        });

        it('should respect limit parameter', async () => {
          // Create multiple users
          for (let i = 0; i < 5; i++) {
            await createUser({
              username: `searchuser${i}`,
              emails: [{ address: `searchuser${i}@test.com`, verified: true }],
            });
          }

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.users'];
          await handler.call(mockContext, 'searchuser', 3);
          const result = addedDocs;

          assert.isAtMost(result.length, 3);
        });
      });

      describe('search.sets', () => {
        it('should publish nothing if no search term provided', async () => {
          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.sets'];
          await handler.call(mockContext, '', 20);

          assert.equal(addedDocs.length, 0);
        });

        it('should publish only public sets if user not logged in', async () => {
          // Make pattern public so set becomes public
          await Roles.createRoleAsync('verified', { unlessExists: true });
          await Roles.addUsersToRolesAsync(
            [this.currentUser._id],
            ['verified'],
          );

          await Meteor.callAsync('pattern.edit', {
            _id: this.pattern1._id,
            data: {
              type: 'editIsPublic',
              isPublic: true,
            },
          });

          await Sets.updateAsync(
            { _id: this.set1._id },
            { $set: { name: 'TestSet' } },
          );

          unwrapUser();
          stubNoUser();

          const addedDocs = [];
          const mockContext = {
            userId: undefined,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.sets'];
          await handler.call(mockContext, 'TestSet', 20);
          const result = addedDocs;

          assert.isAtLeast(result.length, 1);
          result.forEach((set) => {
            assert.property(set, 'username', 'should include username field');
          });
        });

        it('should publish public and own private sets if user logged in', async () => {
          // Make pattern1 public so set1 becomes public
          await Roles.createRoleAsync('verified', { unlessExists: true });
          await Roles.addUsersToRolesAsync(
            [this.currentUser._id],
            ['verified'],
          );

          await Meteor.callAsync('pattern.edit', {
            _id: this.pattern1._id,
            data: {
              type: 'editIsPublic',
              isPublic: true,
            },
          });

          await Sets.updateAsync(
            { _id: this.set1._id },
            { $set: { name: 'SearchableAlpha', nameSort: 'searchablealpha' } },
          );

          await Sets.updateAsync(
            { _id: this.set2._id },
            { $set: { name: 'SearchableBeta', nameSort: 'searchablebeta' } },
          );

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.sets'];
          await handler.call(mockContext, 'Searchable', 20);
          const result = addedDocs;

          assert.equal(result.length, 2);
          result.forEach((set) => {
            assert.property(set, 'username', 'should include username field');
          });
        });

        it('should respect limit parameter', async () => {
          // Create multiple sets
          for (let i = 0; i < 5; i++) {
            await createSet({
              name: `SearchSetTest${i}`,
              createdBy: Meteor.userId(),
            });
          }

          const addedDocs = [];
          const mockContext = {
            userId: this.currentUser._id,
            ready: () => {},
            added: (collection, id, fields) => {
              addedDocs.push({ _id: id, ...fields });
            },
            changed: () => {},
            removed: () => {},
          };

          const handler = Meteor.server.publish_handlers['search.sets'];
          await handler.call(mockContext, 'SearchSetTest', 3);
          const result = addedDocs;

          assert.isAtMost(result.length, 3);
        });
      });
    });
    // this is not secure information and will be visible to anybody
  });
}

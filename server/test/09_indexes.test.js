/* eslint-env mocha */

import { assert } from 'chai';
import {
  Patterns,
  Sets,
  Tags,
  ColorBooks,
  FAQ,
  ActionsLog,
  PatternPreviews,
  PatternImages,
} from '../../imports/modules/collection';
import {
  defaultPatternData,
  defaultSetData,
  defaultColorBookData,
  defaultPatternPreviewData,
  defaultPatternImageData,
} from './testData';
import { createIndexIfEquivalentExists } from '../../imports/server/modules/searchPublications';

if (Meteor.isServer) {
  describe('database indexes', function () {
    this.timeout(10000);

    it('does not treat a zero-second TTL index as equivalent to a regular index', async function () {
      const conflict = Object.assign(new Error('Index options conflict'), {
        code: 85,
      });
      const collection = {
        createIndex: async () => {
          throw conflict;
        },
        listIndexes: () => ({
          toArray: async () => [
            {
              name: 'createdAt_ttl',
              key: { createdAt: 1 },
              expireAfterSeconds: 0,
            },
          ],
        }),
      };

      let thrownError;
      try {
        await createIndexIfEquivalentExists(collection, { createdAt: 1 });
      } catch (error) {
        thrownError = error;
      }

      assert.strictEqual(thrownError, conflict);
    });

    it('should include expected btree indexes for key collections', async function () {
      // Wait for MongoDB to build indexes (Meteor 3 async index creation)
      await new Promise((r) => setTimeout(r, 3000));

      const patternsInfo = await Patterns.rawCollection().indexInformation();
      const setsInfo = await Sets.rawCollection().indexInformation();
      const tagsInfo = await Tags.rawCollection().indexInformation();
      const faqInfo = await FAQ.rawCollection().indexInformation();
      const colorBooksInfo =
        await ColorBooks.rawCollection().indexInformation();
      const actionsInfo = await ActionsLog.rawCollection().indexInformation();
      const previewsInfo =
        await PatternPreviews.rawCollection().indexInformation();
      const imagesInfo = await PatternImages.rawCollection().indexInformation();

      assert.deepEqual(patternsInfo.public_pattern_name_page, [
        ['isPublic', 1],
        ['nameSort', 1],
        ['_id', 1],
        ['numberOfTablets', 1],
      ]);
      assert.deepEqual(patternsInfo.public_pattern_date_page, [
        ['isPublic', 1],
        ['createdAt', -1],
        ['_id', 1],
        ['numberOfTablets', 1],
      ]);

      // check keys exist by index name containing the field name
      const hasIndex = (info, fieldName) =>
        Object.keys(info).some((k) => k.indexOf(fieldName) !== -1);

      // check compound indexes exist by field names in order
      const hasCompoundIndex = (info, ...fieldNames) => {
        const pattern = fieldNames.join('.*');
        const regex = new RegExp(pattern);
        return Object.keys(info).some((k) => regex.test(k));
      };

      assert.isTrue(
        hasIndex(patternsInfo, 'createdAt'),
        'Patterns should have createdAt index',
      );
      assert.isTrue(
        hasIndex(patternsInfo, 'createdBy'),
        'Patterns should have createdBy index',
      );
      assert.isTrue(
        hasIndex(patternsInfo, 'tags') || hasIndex(patternsInfo, 'tags_'),
        'Patterns should have tags index',
      );
      assert.isTrue(
        hasIndex(patternsInfo, 'threadColorCount'),
        'Patterns should have threadColorCount index',
      );
      assert.isTrue(
        hasIndex(patternsInfo, 'hasMissedHole'),
        'Patterns should have hasMissedHole index',
      );
      assert.isTrue(
        hasIndex(patternsInfo, 'hasIdlePicks'),
        'Patterns should have hasIdlePicks index',
      );

      // Verify critical compound indexes for query performance
      assert.isTrue(
        hasCompoundIndex(
          patternsInfo,
          'isPublic',
          'numberOfTablets',
          'nameSort',
        ),
        'Patterns should have isPublic+numberOfTablets+nameSort compound index',
      );
      assert.isTrue(
        hasCompoundIndex(
          patternsInfo,
          'isPublic',
          'numberOfTablets',
          'createdAt',
        ),
        'Patterns should have isPublic+numberOfTablets+createdAt compound index',
      );
      assert.isTrue(
        hasCompoundIndex(
          patternsInfo,
          'isPublic',
          'isTwistNeutral',
          'numberOfTablets',
          'nameSort',
        ),
        'Patterns should have isPublic+isTwistNeutral+numberOfTablets+nameSort compound index',
      );
      assert.isTrue(
        hasCompoundIndex(
          patternsInfo,
          'isPublic',
          'isTwistNeutral',
          'numberOfTablets',
          'createdAt',
        ),
        'Patterns should have isPublic+isTwistNeutral+numberOfTablets+createdAt compound index',
      );

      assert.isTrue(
        hasIndex(setsInfo, 'nameSort'),
        'Sets should have nameSort index',
      );
      assert.isTrue(
        hasIndex(setsInfo, 'createdBy') || hasIndex(setsInfo, 'createdAt'),
        'Sets should have createdBy/createdAt index',
      );

      assert.isTrue(hasIndex(tagsInfo, 'name'), 'Tags should have name index');
      assert.isTrue(
        hasIndex(faqInfo, 'question'),
        'FAQ should have question index',
      );
      assert.isTrue(
        hasIndex(colorBooksInfo, 'nameSort'),
        'ColorBooks should have nameSort index',
      );
      assert.isTrue(
        hasIndex(actionsInfo, 'userId'),
        'ActionsLog should have userId index',
      );
      assert.isTrue(
        hasIndex(previewsInfo, 'patternId'),
        'PatternPreviews should have patternId index',
      );
      assert.isTrue(
        hasIndex(imagesInfo, 'patternId') || hasIndex(imagesInfo, 'createdAt'),
        'PatternImages should have patternId/createdAt index',
      );
    });
  });
}

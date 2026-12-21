/* eslint-env mocha */
// test for edit pattern method, which is a large beast
// we are testing permissions, which apply to all edit operations
// and checking that one edit operation succeeds
// ideally, all edit operations would be fully tested
// but that is currently out of scope

import { resetDatabase, ensureAllRolesExist } from './00_setup';
import { assert, expect } from 'chai';
import sinon from 'sinon';
import { Patterns } from '../../imports/modules/collection';
import '../../imports/server/modules/publications';
// import all the methods we'll need
import '../methods/patternEdit';
import {
  stubNoUser,
  stubOtherUser,
  stubUser,
  unwrapUser,
  callMethodWithUser,
} from './mockUser';
import {
  addPatternDataIndividual,
  createPattern,
  createBrokenTwillPattern,
} from './testData';
const {
  getPatternDerivedFields,
} = require('../../imports/modules/patternDerivedFields');

if (Meteor.isServer) {
  describe('test edit method for patterns', function testEditMethod() {
    // eslint-disable-line func-names
    // We use callMethodWithUser to test methods that require a logged-in user
    // This helper directly invokes the method handler with proper context including userId
    // For testing "not logged in" scenarios, we use Meteor.callAsync with no user stub
    this.timeout(15000);
    beforeEach(async () => {
      unwrapUser(); // Clean up any existing stubs
      await resetDatabase();
      await ensureAllRolesExist();
      this.currentUser = await stubUser();
      this.patternId = await callMethodWithUser(
        this.currentUser._id,
        'pattern.add',
        addPatternDataIndividual,
      );
    });
    afterEach(() => {
      unwrapUser();
    });

    describe('pattern.edit method', () => {
      it('cannot edit pattern if not logged in', async () => {
        // make sure publications know there is no user
        unwrapUser();
        stubNoUser();

        await expect(
          Meteor.callAsync('pattern.edit', {
            _id: this.patternId,
            data: {
              type: 'editThreadingCell',
              holesToSet: [0],
              tablet: 0,
              colorIndex: 3,
            },
          }),
        ).to.be.rejectedWith('edit-pattern-not-logged-in');
      });

      it('cannot edit pattern if pattern not found', async () => {
        const otherUser = await stubOtherUser();

        await expect(
          callMethodWithUser(otherUser._id, 'pattern.edit', {
            _id: 'xxx',
            data: {
              type: 'editThreadingCell',
              holesToSet: [0],
              tablet: 0,
              colorIndex: 3,
            },
          }),
        ).to.be.rejectedWith('edit-pattern-not-found');
      });

      it('cannot edit pattern if pattern owned by another user', async () => {
        const otherUser = await stubOtherUser();
        const { patternId } = this;

        await expect(
          callMethodWithUser(otherUser._id, 'pattern.edit', {
            _id: patternId,
            data: {
              type: 'editThreadingCell',
              holesToSet: [0],
              tablet: 0,
              colorIndex: 3,
            },
          }),
        ).to.be.rejectedWith('edit-pattern-not-created-by-user');
      });

      it('cannot edit pattern if invalid values', async () => {
        const { patternId } = this;

        await expect(
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: patternId,
            data: {
              type: 'editThreadingCell',
              holesToSet: [-4],
              tablet: 0,
              colorIndex: 3,
            },
          }),
        ).to.be.rejectedWith('Match');
      });

      it('cannot edit pattern if unknown edit type', async () => {
        const { patternId } = this;

        await expect(
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: patternId,
            data: {
              type: 'abc',
              holesToSet: [0],
              tablet: 0,
              colorIndex: 3,
            },
          }),
        ).to.be.rejectedWith('edit-pattern-unknown-type');
      });

      it('can edit pattern if all good', async () => {
        const { patternId } = this;

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editThreadingCell',
            holesToSet: [0, 1],
            tablet: 0,
            colorIndex: 3,
          },
        });

        const updated = await Patterns.findOneAsync({ _id: patternId });

        assert.equal(updated.threading[0][0], 3);
      });

      it('refreshes the count after threading and palette color changes', async () => {
        const { patternId } = this;

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editThreadingCell',
            holesToSet: [0],
            tablet: 0,
            colorIndex: 1,
          },
        });
        let updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.threadColorCount, 2);

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'paletteColor',
            colorHexValue: '#fbe158',
            colorIndex: 1,
          },
        });
        updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.threadColorCount, 1);
      });

      it('recomputes an edit after a concurrent source change without duplicating it', async () => {
        const { patternId } = this;
        const pattern = await Patterns.findOneAsync({ _id: patternId });
        const usedColorIndexes = new Set(pattern.threading.flat());
        const usedColors = new Set(
          [...usedColorIndexes].map((index) =>
            pattern.palette[index]?.toLowerCase(),
          ),
        );
        const newColorIndex = pattern.palette.findIndex(
          (color, index) =>
            !usedColorIndexes.has(index) &&
            !usedColors.has(color.toLowerCase()),
        );
        assert.isAtLeast(newColorIndex, 0);
        const initialNumberOfTablets = pattern.numberOfTablets;
        const initialThreadColorCount = pattern.threadColorCount;
        const concurrentDirection =
          pattern.patternDesign.weavingInstructions[0][0].direction === 'F'
            ? 'B'
            : 'F';
        const updateAsync = Patterns.updateAsync.bind(Patterns);
        let concurrentEditApplied = false;
        let successfulTabletCountWrites = 0;

        const updateStub = sinon
          .stub(Patterns, 'updateAsync')
          .callsFake(async (selector, modifier, options) => {
            if (
              !concurrentEditApplied &&
              Object.prototype.hasOwnProperty.call(
                modifier.$set || {},
                'hasIdlePicks',
              )
            ) {
              concurrentEditApplied = true;
              await updateAsync(
                { _id: patternId },
                {
                  $set: {
                    'patternDesign.weavingInstructions.0.0.direction':
                      concurrentDirection,
                  },
                },
                { bypassCollection2: true },
              );
            }

            const result = await updateAsync(selector, modifier, options);
            if (
              modifier.$set?.numberOfTablets === initialNumberOfTablets + 1 &&
              result > 0
            ) {
              successfulTabletCountWrites += 1;
            }
            return result;
          });

        try {
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: patternId,
            data: {
              type: 'addTablets',
              colorIndex: newColorIndex,
              insertNTablets: 1,
              insertTabletsAt: initialNumberOfTablets,
            },
          });
        } finally {
          updateStub.restore();
        }

        assert.isTrue(concurrentEditApplied);
        assert.equal(successfulTabletCountWrites, 1);
        const updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(
          updated.patternDesign.weavingInstructions[0][0].direction,
          concurrentDirection,
        );
        assert.equal(updated.numberOfTablets, initialNumberOfTablets + 1);
        assert.equal(updated.threadColorCount, initialThreadColorCount + 1);
      });

      it('refreshes missed-hole and idle-pick flags after chart edits', async () => {
        const { patternId } = this;

        let updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasMissedHole, false);
        assert.equal(updated.hasIdlePicks, false);

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editThreadingCell',
            holesToSet: [0],
            tablet: 0,
            colorIndex: -1,
          },
        });
        updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasMissedHole, true);

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editWeavingCellNumberOfTurns',
            row: 0,
            tablet: 0,
            numberOfTurns: 0,
          },
        });
        updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasIdlePicks, true);

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editWeavingCellNumberOfTurns',
            row: 0,
            tablet: 0,
            numberOfTurns: 1,
          },
        });
        updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasIdlePicks, false);
      });

      it('clears the idle-pick flag when removing its last main-chart row', async () => {
        const { patternId } = this;

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editWeavingCellNumberOfTurns',
            row: 0,
            tablet: 0,
            numberOfTurns: 0,
          },
        });

        let updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasIdlePicks, true);

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'removeWeavingRows',
            removeNRows: 1,
            removeRowsAt: 0,
          },
        });

        updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.hasIdlePicks, false);
      });

      it('updates derived fields atomically when removing a tablet', async () => {
        const { patternId } = this;
        const pattern = await Patterns.findOneAsync({ _id: patternId });
        const initialNumberOfTablets = pattern.numberOfTablets;

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editWeavingCellNumberOfTurns',
            row: 0,
            tablet: 0,
            numberOfTurns: 0,
          },
        });
        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'removeTablet',
            tablet: 0,
          },
        });

        const updated = await Patterns.findOneAsync({ _id: patternId });
        assert.equal(updated.numberOfTablets, initialNumberOfTablets - 1);
        assert.equal(updated.hasIdlePicks, false);
        assert.isTrue(
          updated.patternDesign.weavingInstructions.every(
            (row) => row.length === initialNumberOfTablets - 1,
          ),
        );
        assert.deepEqual(
          {
            threadColorCount: updated.threadColorCount,
            hasIdlePicks: updated.hasIdlePicks,
            hasMissedHole: updated.hasMissedHole,
          },
          getPatternDerivedFields(updated),
        );
      });

      it('replaceColorInThreading updates main pattern threading', async () => {
        const { patternId } = this;

        // First set a known colour so we can remap it
        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editThreadingCell',
            holesToSet: [0],
            tablet: 0,
            colorIndex: 3,
          },
        });

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'replaceColorInThreading',
            fromColorIndex: 3,
            toColorIndex: 5,
          },
        });

        const updated = await Patterns.findOneAsync({ _id: patternId });

        assert.equal(updated.threading[0][0], 5);
      });

      describe('border operations', () => {
        beforeEach(async () => {
          const pattern = await createBrokenTwillPattern({
            createdBy: this.currentUser._id,
          });
          this.brokenTwillPatternId = pattern._id;
        });

        it('can add a new left border', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.numberOfTablets, 2);
          // 4 holes, each with 2 tablets filled with colorIndex 0
          assert.equal(updated.leftBorder.threading.length, 4);
          assert.deepEqual(updated.leftBorder.threading[0], [0, 0]);
          assert.equal(updated.leftBorder.orientations.length, 2);
        });

        it('refreshes the count when border tablets are added and removed', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });
          let updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });
          assert.equal(updated.threadColorCount, 2);

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'removeLeftBorderTablet',
              tablet: 0,
            },
          });
          updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });
          assert.equal(updated.threadColorCount, 1);
        });

        it('can extend an existing left border', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 1,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.numberOfTablets, 3);
          assert.equal(updated.leftBorder.threading[0].length, 3);
        });

        it('cannot add border tablets to an individual pattern', async () => {
          const { patternId } = this;

          await expect(
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id: patternId,
              data: {
                type: 'addLeftBorderTablets',
                colorIndex: 0,
                insertNTablets: 1,
                insertTabletsAt: 0,
              },
            }),
          ).to.be.rejectedWith('add-border-tablets-invalid-pattern-type');
        });

        it('can remove the only border tablet, clearing the border', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'removeLeftBorderTablet',
              tablet: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.isUndefined(updated.leftBorder);
        });

        it('can remove one of two border tablets, reducing count to 1', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'removeLeftBorderTablet',
              tablet: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.numberOfTablets, 1);
          assert.equal(updated.leftBorder.threading[0].length, 1);
        });

        it('can edit a border threading cell', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderThreadingCell',
              side: 'left',
              holesToSet: [0],
              tablet: 0,
              colorIndex: 2,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.threading[0][0], 2);
        });

        it('can edit a border orientation', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderOrientation',
              side: 'left',
              tablet: 0,
              tabletOrientation: '\\',
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.orientations[0], '\\');
        });

        it('can edit a border weaving cell direction', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderWeavingCell',
              side: 'left',
              row: 0,
              tablet: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          // toggling direction from default 'F' should give 'B' for row 0 onwards
          assert.equal(
            updated.leftBorder.weavingInstructions[0][0].direction,
            'B',
          );
        });

        it('can edit a border weaving cell number of turns', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderWeavingCellTurns',
              side: 'left',
              row: 0,
              tablet: 0,
              numberOfTurns: 3,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(
            updated.leftBorder.weavingInstructions[0][0].numberOfTurns,
            3,
          );
        });

        it('can edit border includeInTwist', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderIncludeInTwist',
              side: 'left',
              tablet: 0,
              tabletIncludeInTwist: false,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.leftBorder.includeInTwist[0], false);
        });

        it('can add a new right border', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addRightBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.rightBorder.numberOfTablets, 2);
          assert.equal(updated.rightBorder.threading.length, 4);
          assert.deepEqual(updated.rightBorder.threading[0], [0, 0]);
        });

        it('cannot add border tablets that would exceed MAX_TABLETS', async () => {
          const { brokenTwillPatternId } = this;

          // Pattern has 8 main tablets; adding 93 would give 101 > MAX_TABLETS (100)
          await expect(
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id: brokenTwillPatternId,
              data: {
                type: 'addLeftBorderTablets',
                colorIndex: 0,
                insertNTablets: 93,
                insertTabletsAt: 0,
              },
            }),
          ).to.be.rejectedWith('add-border-tablets-too-many');
        });

        it('can set a tablet guide for a main-pattern tablet', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'tabletGuides',
              tablet: 0,
              tabletGuide: true,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          assert.equal(updated.tabletGuides[0], true);
        });

        it('addWeavingRows also updates border weavingInstructions', async () => {
          const { brokenTwillPatternId } = this;

          // Add a left border with 2 tablets
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          // Add 2 weaving rows (must be even for brokenTwill)
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addWeavingRows',
              insertNRows: 2,
              insertRowsAt: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          // Pattern had 6 rows; should now have 8
          assert.equal(updated.numberOfRows, 8);
          // Border weavingInstructions should match new numberOfRows
          assert.equal(updated.leftBorder.weavingInstructions.length, 8);
          // Each row should still have one entry per border tablet
          assert.equal(updated.leftBorder.weavingInstructions[0].length, 2);
        });

        it('removeWeavingRows also updates border weavingInstructions', async () => {
          const { brokenTwillPatternId } = this;

          // Add a left border with 2 tablets
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          // Remove 2 weaving rows (must be even for brokenTwill)
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'removeWeavingRows',
              removeNRows: 2,
              removeRowsAt: 0,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          // Pattern had 6 rows; should now have 4
          assert.equal(updated.numberOfRows, 4);
          // Border weavingInstructions should match new numberOfRows
          assert.equal(updated.leftBorder.weavingInstructions.length, 4);
          // Each row should still have one entry per border tablet
          assert.equal(updated.leftBorder.weavingInstructions[0].length, 2);
        });

        it('clears the idle-pick flag when removing its last border row', async () => {
          const { brokenTwillPatternId } = this;

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'editBorderWeavingCellTurns',
              side: 'left',
              row: 0,
              tablet: 0,
              numberOfTurns: 0,
            },
          });

          let updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });
          assert.equal(updated.hasIdlePicks, true);

          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'removeWeavingRows',
              removeNRows: 2,
              removeRowsAt: 0,
            },
          });

          updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });
          assert.equal(updated.hasIdlePicks, false);
        });

        it('replaceColorInThreading also updates left and right border threading', async () => {
          const { brokenTwillPatternId } = this;

          // Add a left border with colorIndex 0
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 2,
              insertTabletsAt: 0,
            },
          });

          // Add a right border with colorIndex 0
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'addRightBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            },
          });

          // Remap colorIndex 0 → 1 (affects both borders; main threading has [[1]] so no changes there)
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id: brokenTwillPatternId,
            data: {
              type: 'replaceColorInThreading',
              fromColorIndex: 0,
              toColorIndex: 1,
            },
          });

          const updated = await Patterns.findOneAsync({
            _id: brokenTwillPatternId,
          });

          // Left border threading should be updated: all 0s → all 1s
          assert.deepEqual(updated.leftBorder.threading[0], [1, 1]);
          assert.deepEqual(updated.leftBorder.threading[1], [1, 1]);

          // Right border threading should be updated: 0 → 1
          assert.deepEqual(updated.rightBorder.threading[0], [1]);

          // Main pattern threading should be unchanged (it had [[1]], no 0s)
          assert.equal(updated.threading[0][0], 1);
        });
      });
    });
  });
}

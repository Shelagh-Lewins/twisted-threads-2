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

      it('requires three- or six-digit hex colours when updating the palette', async () => {
        const _id = this.patternId;
        const editPalette = (colorHexValue) =>
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id,
            data: { type: 'paletteColor', colorIndex: 0, colorHexValue },
          });

        await editPalette('#ABC');
        await editPalette('#00aBcD');

        for (const invalid of [
          'red',
          'transparent',
          'rgb(1,2,3)',
          'aabbcc',
          '#ffff',
          '#12345678',
          '#ggg',
        ]) {
          await expect(editPalette(invalid)).to.be.rejectedWith(
            'edit-pattern-palette-color-invalid',
          );
        }

        const pattern = await Patterns.findOneAsync(_id);
        assert.equal(pattern.palette[0], '#00aBcD');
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

      it('rejects a row removal when another edit already removed that row', async () => {
        const _id = this.patternId;
        const original = await Patterns.findOneAsync(_id);
        const write = Patterns.updateAsync.bind(Patterns);
        const update = sinon
          .stub(Patterns, 'updateAsync')
          .callsFake(async (selector, modifier, options) => {
            update.restore();
            await write(_id, {
              $set: {
                numberOfRows: original.numberOfRows - 1,
                'patternDesign.weavingInstructions':
                  original.patternDesign.weavingInstructions.slice(0, -1),
              },
            });
            return write(selector, modifier, options);
          });

        try {
          await expect(
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id,
              data: {
                type: 'removeWeavingRows',
                removeNRows: 1,
                removeRowsAt: original.numberOfRows - 1,
              },
            }),
          ).to.be.rejectedWith('pattern-edit-conflict');
        } finally {
          if (Patterns.updateAsync === update) update.restore();
        }

        const saved = await Patterns.findOneAsync(_id);
        assert.equal(saved.numberOfRows, original.numberOfRows - 1);
        assert.lengthOf(
          saved.patternDesign.weavingInstructions,
          saved.numberOfRows,
        );
      });

      it('rejects a stale cell edit after rows are replaced and the dimensions match again', async () => {
        const _id = this.patternId;
        const edit = (data, layoutRevision) =>
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id,
            data,
            layoutRevision,
          });
        const original = await Patterns.findOneAsync(_id);

        await edit(
          { type: 'removeWeavingRows', removeNRows: 1, removeRowsAt: 0 },
          0,
        );
        await edit(
          { type: 'addWeavingRows', insertNRows: 1, insertRowsAt: 0 },
          1,
        );
        const saved = await Patterns.findOneAsync(_id);
        assert.equal(saved.layoutRevision, 2);
        assert.equal(saved.numberOfRows, original.numberOfRows);

        await expect(
          edit(
            {
              type: 'editWeavingCellNumberOfTurns',
              row: 1,
              tablet: 0,
              numberOfTurns: 0,
            },
            0,
          ),
        ).to.be.rejectedWith('pattern-edit-conflict');
        const unchanged = await Patterns.findOneAsync(_id);
        assert.deepEqual(unchanged.patternDesign, saved.patternDesign);
        assert.isFalse(unchanged.hasIdlePicks);
      });

      it('does not leak the empty freehand cell into later tablet additions', async () => {
        const _id = this.patternId;
        await Patterns.updateAsync(_id, {
          $set: {
            patternType: 'freehand',
            patternDesign: {
              freehandChart: Array.from({ length: 6 }, () =>
                Array.from({ length: 8 }, () => ({
                  direction: 'F',
                  threadColor: 0,
                  threadShape: 'forwardWarp',
                })),
              ),
            },
          },
        });
        const edit = (colorIndex, insertTabletsAt) =>
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id,
            data: {
              type: 'addTablets',
              colorIndex,
              insertTabletsAt,
              insertNTablets: 1,
            },
          });
        await edit(-1, 8);
        await edit(2, 9);
        const saved = await Patterns.findOneAsync(_id);
        assert.equal(
          saved.patternDesign.freehandChart[0][8].threadShape,
          'forwardEmpty',
        );
        assert.equal(
          saved.patternDesign.freehandChart[0][9].threadShape,
          'forwardWarp',
        );
        assert.equal(saved.patternDesign.freehandChart[0][9].threadColor, 2);
      });

      it('preserves concurrent metadata changes to a retained tablet', async () => {
        const _id = this.patternId;
        const initial = await Patterns.findOneAsync(_id);
        await Patterns.updateAsync(_id, {
          $set: { tabletGuides: Array(initial.numberOfTablets).fill(false) },
        });
        const write = Patterns.updateAsync.bind(Patterns);
        const update = sinon
          .stub(Patterns, 'updateAsync')
          .callsFake(async (selector, modifier, options) => {
            update.restore();
            await write(_id, {
              $set: {
                'orientations.1': 'Z',
                'includeInTwist.1': false,
                'tabletGuides.1': true,
              },
            });
            return write(selector, modifier, options);
          });

        try {
          await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id,
            data: { type: 'removeTablet', tablet: 0 },
          });
        } finally {
          if (Patterns.updateAsync === update) update.restore();
        }

        const saved = await Patterns.findOneAsync(_id);
        assert.equal(saved.orientations[0], 'Z');
        assert.isFalse(saved.includeInTwist[0]);
        assert.isTrue(saved.tabletGuides[0]);
      });

      for (const withBorder of [false, true]) {
        it(`preserves a concurrent idle pick when toggling a ${withBorder ? 'border' : 'main'} chart direction`, async () => {
          const userId = this.currentUser._id;
          const _id = withBorder
            ? (await createBrokenTwillPattern({ createdBy: userId }))._id
            : this.patternId;
          const edit = (data) =>
            callMethodWithUser(userId, 'pattern.edit', { _id, data });

          if (withBorder) {
            await edit({
              type: 'addLeftBorderTablets',
              colorIndex: 0,
              insertNTablets: 1,
              insertTabletsAt: 0,
            });
          }
          const chartPath = withBorder
            ? 'leftBorder.weavingInstructions'
            : 'patternDesign.weavingInstructions';
          const write = Patterns.updateAsync.bind(Patterns);
          const update = sinon
            .stub(Patterns, 'updateAsync')
            .callsFake(async (selector, modifier, options) => {
              update.restore();
              await write(_id, {
                $set: {
                  [`${chartPath}.0.0.numberOfTurns`]: 0,
                  hasIdlePicks: true,
                },
              });
              return write(selector, modifier, options);
            });

          try {
            await edit({
              type: withBorder
                ? 'editBorderWeavingCell'
                : 'editWeavingCellDirection',
              side: 'left',
              row: 0,
              tablet: 0,
            });
          } finally {
            if (Patterns.updateAsync === update) update.restore();
          }

          const saved = await Patterns.findOneAsync(_id);
          const { weavingInstructions } = withBorder
            ? saved.leftBorder
            : saved.patternDesign;
          assert.deepEqual(weavingInstructions[0][0], {
            direction: 'B',
            numberOfTurns: 0,
          });
          assert.isTrue(saved.hasIdlePicks);
        });
      }

      it('preserves valid extra weaving rows and removes malformed trailing rows when toggling direction', async () => {
        const { patternId } = this;
        const userId = this.currentUser._id;
        const original = await Patterns.findOneAsync(patternId);
        const { numberOfRows } = original;
        const weavingInstructions = original.patternDesign.weavingInstructions;
        const extraRows = [
          weavingInstructions[numberOfRows - 1].map((instruction) => ({
            ...instruction,
          })),
          ...Array.from({ length: 7 }, () => ({ 0: { toBeRemoved: true } })),
        ];
        await Patterns.updateAsync(patternId, {
          $set: {
            'patternDesign.weavingInstructions': [
              ...weavingInstructions,
              ...extraRows,
            ],
          },
        });

        const repairLog = sinon.stub(console, 'warn');
        try {
          await callMethodWithUser(userId, 'pattern.edit', {
            _id: patternId,
            data: { type: 'editWeavingCellDirection', row: 0, tablet: 0 },
            expectedChartValues: weavingInstructions.map(
              (row) => row[0].direction,
            ),
          });
        } finally {
          repairLog.restore();
        }
        assert.isTrue(repairLog.calledOnce);
        assert.deepEqual(repairLog.firstCall.args[1], {
          patternId,
          declaredRows: numberOfRows,
          storedRows: numberOfRows + extraRows.length,
          repairedRows: numberOfRows + 1,
          removedTrailingRows: extraRows.length - 1,
          preservedExtraRows: 1,
        });

        const saved = await Patterns.findOneAsync(patternId);
        assert.deepEqual(
          saved.patternDesign.weavingInstructions.map(
            (row) => row[0].direction,
          ),
          [
            ...weavingInstructions.map((row) =>
              row[0].direction === 'F' ? 'B' : 'F',
            ),
            extraRows[0][0].direction === 'F' ? 'B' : 'F',
          ],
        );
        assert.lengthOf(
          saved.patternDesign.weavingInstructions,
          numberOfRows + 1,
        );
        assert.equal(saved.numberOfRows, numberOfRows + 1);
      });

      it('preserves all-valid extra rows and updates the row count', async () => {
        const { patternId } = this;
        const userId = this.currentUser._id;
        const original = await Patterns.findOneAsync(patternId);
        const { numberOfRows } = original;
        const weavingInstructions = original.patternDesign.weavingInstructions;
        const extraRows = Array.from({ length: 3 }, () =>
          weavingInstructions[numberOfRows - 1].map((instruction) => ({
            ...instruction,
          })),
        );
        await Patterns.updateAsync(patternId, {
          $set: {
            'patternDesign.weavingInstructions': [
              ...weavingInstructions,
              ...extraRows,
            ],
          },
        });

        await callMethodWithUser(userId, 'pattern.edit', {
          _id: patternId,
          data: { type: 'editWeavingCellDirection', row: 0, tablet: 0 },
          expectedChartValues: weavingInstructions.map(
            (row) => row[0].direction,
          ),
        });

        const saved = await Patterns.findOneAsync(patternId);
        assert.deepEqual(
          saved.patternDesign.weavingInstructions.map(
            (row) => row[0].direction,
          ),
          [...weavingInstructions, ...extraRows].map((row) =>
            row[0].direction === 'F' ? 'B' : 'F',
          ),
        );
        assert.lengthOf(
          saved.patternDesign.weavingInstructions,
          numberOfRows + extraRows.length,
        );
        assert.equal(saved.numberOfRows, numberOfRows + extraRows.length);
      });

      it('rejects a malformed affected row when the chart row count matches', async () => {
        const { patternId } = this;
        const userId = this.currentUser._id;
        const original = await Patterns.findOneAsync(patternId);
        const { numberOfRows } = original;
        const weavingInstructions = original.patternDesign.weavingInstructions;
        const malformedRowIndex = 1;
        const malformedChart = [...weavingInstructions];
        malformedChart[malformedRowIndex] = null;
        await Patterns.updateAsync(patternId, {
          $set: {
            'patternDesign.weavingInstructions': malformedChart,
          },
        });

        const expectedChartValues = malformedChart.map(
          (row) => row?.[0]?.direction,
        );
        await expect(
          callMethodWithUser(userId, 'pattern.edit', {
            _id: patternId,
            data: { type: 'editWeavingCellDirection', row: 0, tablet: 0 },
            expectedChartValues,
          }),
        ).to.be.rejectedWith('pattern-edit-invalid-chart');

        const saved = await Patterns.findOneAsync(patternId);
        assert.equal(saved.numberOfRows, numberOfRows);
        assert.deepEqual(
          saved.patternDesign.weavingInstructions,
          malformedChart,
        );
      });

      it('preserves extra border rows when toggling a border direction', async () => {
        const userId = this.currentUser._id;
        const patternId = (
          await createBrokenTwillPattern({ createdBy: userId })
        )._id;
        await callMethodWithUser(userId, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'addLeftBorderTablets',
            colorIndex: 0,
            insertNTablets: 1,
            insertTabletsAt: 0,
          },
        });

        const pattern = await Patterns.findOneAsync(patternId);
        const borderRows = pattern.leftBorder.weavingInstructions;
        const extraRow = borderRows[0].map((instruction) => ({
          ...instruction,
        }));
        await Patterns.updateAsync(patternId, {
          $set: {
            'leftBorder.weavingInstructions': [...borderRows, extraRow],
          },
        });

        await callMethodWithUser(userId, 'pattern.edit', {
          _id: patternId,
          data: {
            type: 'editBorderWeavingCell',
            side: 'left',
            row: 0,
            tablet: 0,
          },
        });

        const saved = await Patterns.findOneAsync(patternId);
        assert.lengthOf(
          saved.leftBorder.weavingInstructions,
          pattern.numberOfRows + 1,
        );
        assert.equal(
          saved.leftBorder.weavingInstructions[
            saved.leftBorder.weavingInstructions.length - 1
          ][0].direction,
          'B',
        );
      });

      it('rejects a stale direction toggle when a later row has changed', async () => {
        const _id = this.patternId;
        const userId = this.currentUser._id;
        const toggle = (row, expectedChartValues) =>
          callMethodWithUser(userId, 'pattern.edit', {
            _id,
            data: { type: 'editWeavingCellDirection', row, tablet: 0 },
            expectedChartValues,
          });
        const original = await Patterns.findOneAsync(_id);
        const before = original.patternDesign.weavingInstructions.map(
          (row) => row[0].direction,
        );

        await toggle(1, before.slice(1));
        await expect(toggle(0, before)).to.be.rejectedWith(
          'pattern-edit-conflict',
        );

        const updated = await Patterns.findOneAsync(_id);
        assert.deepEqual(
          updated.patternDesign.weavingInstructions.map(
            (row) => row[0].direction,
          ),
          [
            before[0],
            ...before
              .slice(1)
              .map((direction) => (direction === 'F' ? 'B' : 'F')),
          ],
        );
      });

      it('accepts a consecutive direction toggle based on the previous optimistic values', async () => {
        const _id = this.patternId;
        const userId = this.currentUser._id;
        const toggle = (expectedChartValues) =>
          callMethodWithUser(userId, 'pattern.edit', {
            _id,
            data: { type: 'editWeavingCellDirection', row: 0, tablet: 0 },
            expectedChartValues,
          });
        const original = await Patterns.findOneAsync(_id);
        const before = original.patternDesign.weavingInstructions.map(
          (row) => row[0].direction,
        );
        const after = before.map((direction) =>
          direction === 'F' ? 'B' : 'F',
        );

        await toggle(before);
        await toggle(after);

        const saved = await Patterns.findOneAsync(_id);
        assert.deepEqual(saved.patternDesign, original.patternDesign);
      });

      it('reports a conflict when the expected value is missing', async () => {
        const _id = this.patternId;
        const { numberOfRows } = await Patterns.findOneAsync(_id);

        await expect(
          callMethodWithUser(this.currentUser._id, 'pattern.edit', {
            _id,
            data: { type: 'editWeavingCellDirection', row: 0, tablet: 0 },
            expectedChartValues: Array(numberOfRows).fill(null),
          }),
        ).to.be.rejectedWith('pattern-edit-conflict');
      });

      it('guards a single-row toggle against a change between the read and write', async () => {
        const _id = this.patternId;
        const { numberOfRows } = await Patterns.findOneAsync(_id);
        await Patterns.updateAsync(_id, {
          $set: {
            patternType: 'allTogether',
            'patternDesign.weavingInstructions': Array(numberOfRows).fill('F'),
          },
        });

        const write = Patterns.updateAsync.bind(Patterns);
        const field = 'patternDesign.weavingInstructions.0';
        const update = sinon
          .stub(Patterns, 'updateAsync')
          .callsFake(async (selector, modifier) => {
            update.restore();
            await write(_id, { $set: { [field]: 'B' } });
            return write(selector, modifier);
          });

        try {
          await expect(
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id,
              data: { type: 'editWeavingRowDirection', row: 0 },
              expectedChartValues: ['F'],
            }),
          ).to.be.rejectedWith('pattern-edit-conflict');
        } finally {
          if (Patterns.updateAsync === update) update.restore();
        }

        const saved = await Patterns.findOneAsync(_id);
        assert.equal(saved.patternDesign.weavingInstructions[0], 'B');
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

      it('removes the same final rows from an All Together chart and a stored border', async () => {
        const _id = this.patternId;
        await Patterns.updateAsync(_id, {
          $set: {
            patternType: 'allTogether',
            'patternDesign.weavingInstructions': Array(6).fill('F'),
            leftBorder: {
              holes: 4,
              includeInTwist: [true],
              numberOfTablets: 1,
              orientations: ['S'],
              threading: [[0], [0], [0], [0]],
              weavingInstructions: Array.from({ length: 6 }, (_, row) => [
                { direction: 'F', numberOfTurns: row === 4 ? 0 : 1 },
              ]),
            },
            hasIdlePicks: true,
          },
        });

        await callMethodWithUser(this.currentUser._id, 'pattern.edit', {
          _id,
          data: {
            type: 'removeWeavingRows',
            removeNRows: 2,
            removeRowsAt: 5,
          },
        });

        const pattern = await Patterns.findOneAsync({ _id });
        assert.equal(pattern.numberOfRows, 4);
        assert.lengthOf(pattern.patternDesign.weavingInstructions, 4);
        assert.lengthOf(pattern.leftBorder.weavingInstructions, 4);
        assert.isFalse(pattern.hasIdlePicks);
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

        it('rejects a border removal outside the remaining tablets', async () => {
          const _id = this.brokenTwillPatternId;
          const edit = (data) =>
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id,
              data,
            });

          await edit({
            type: 'addLeftBorderTablets',
            insertTabletsAt: 0,
            insertNTablets: 1,
            colorIndex: 0,
          });
          await expect(
            edit({ type: 'removeLeftBorderTablet', tablet: 1 }),
          ).to.be.rejectedWith('remove-border-tablet-invalid-tablet');
          await expect(
            edit({
              type: 'addLeftBorderTablets',
              insertTabletsAt: 0,
              insertNTablets: -1,
              colorIndex: 0,
            }),
          ).to.be.rejectedWith('add-border-tablets-invalid-position');
          assert.equal(
            (await Patterns.findOneAsync(_id)).leftBorder.numberOfTablets,
            1,
          );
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

        it('keeps both guides when the first guide toggles overlap', async () => {
          const _id = this.brokenTwillPatternId;
          await Patterns.updateAsync(_id, { $unset: { tabletGuides: 1 } });
          const toggle = (tablet) =>
            callMethodWithUser(this.currentUser._id, 'pattern.edit', {
              _id,
              data: { type: 'tabletGuides', tablet, tabletGuide: true },
            });

          await Promise.all([toggle(0), toggle(1)]);

          const { tabletGuides } = await Patterns.findOneAsync(_id);
          assert.equal(tabletGuides[0], true);
          assert.equal(tabletGuides[1], true);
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

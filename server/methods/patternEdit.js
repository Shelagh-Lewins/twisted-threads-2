// the pattern.edit method is so large it warrants its own file

import { check } from 'meteor/check';
import {
  asyncForEach,
  getTotalPatternTablets,
  nonEmptyStringCheck,
  positiveIntegerCheck,
  updateMultiplePublicSetsCount,
  updatePatternWithDerivedFields,
  updatePublicPatternsCountForSet,
  updatePublicPatternsCountForUser,
  validRowsCheck,
  validPaletteIndexCheck,
  validTabletsCheck,
  validTwillChartCheck,
} from '../../imports/server/modules/utils';
import { Patterns, Sets } from '../../imports/modules/collection';
import {
  ALLOWED_DIRECTIONS,
  ALLOWED_PREVIEW_ORIENTATIONS,
  BROKEN_TWILL_BACKGROUND,
  BROKEN_TWILL_FOREGROUND,
  BROKEN_TWILL_THREADING,
  DEFAULT_DIRECTION,
  DEFAULT_FREEHAND_CELL,
  DEFAULT_NUMBER_OF_TURNS,
  DEFAULT_ORIENTATION,
  DOUBLE_FACED_FOREGROUND,
  DOUBLE_FACED_BACKGROUND,
  DOUBLE_FACED_THREADING,
  MAX_ROWS,
  MAX_TABLETS,
} from '../../imports/modules/parameters';

import {
  changesPatternLayout,
  getPatternLayoutRevision,
  usesPatternLayout,
} from '../../imports/modules/patternLayout';
import {
  insertBorderRows,
  removeBorderRows,
} from '../../imports/modules/borderRows';
import getColorsForRolesByTablet from '../../imports/modules/getColorsForRolesByTablet';
import getDoubleFacedOrientation from '../../imports/modules/getDoubleFacedOrientation';

import { getChartToggleValues } from '../../imports/modules/patternChartToggle';

const { isValidHexColor } = require('../../imports/modules/threadColorCounts');

// the switch block in editPattern would be very messy otherwise
/* eslint-disable no-case-declarations */

// Toggle weaving direction for a tablet from a given row onwards (each row independently)
// This is the shared logic for Individual pattern and border weaving cell direction edits
function toggleWeavingDirectionFromRow(
  weavingInstructions,
  row,
  tablet,
  numberOfRows,
) {
  return weavingInstructions.slice(0, numberOfRows).map((rowData, rowIdx) => {
    if (rowIdx < row) return rowData;
    const r = [...rowData];
    r[tablet] = {
      ...r[tablet],
      direction: r[tablet].direction === 'F' ? 'B' : 'F',
    };
    return r;
  });
}

function isValidWeavingInstruction(instruction, holes) {
  return (
    instruction &&
    typeof instruction === 'object' &&
    !Array.isArray(instruction) &&
    ALLOWED_DIRECTIONS.some(
      (direction) => direction.value === instruction.direction,
    ) &&
    Number.isInteger(instruction.numberOfTurns) &&
    instruction.numberOfTurns >= 0 &&
    instruction.numberOfTurns < holes
  );
}

function isValidWeavingRow(row, numberOfTablets, holes) {
  if (!Array.isArray(row) || row.length !== numberOfTablets) return false;

  for (let tablet = 0; tablet < numberOfTablets; tablet += 1) {
    if (!isValidWeavingInstruction(row[tablet], holes)) return false;
  }

  return true;
}

function areValidWeavingRows(
  weavingInstructions,
  startRow,
  endRow,
  numberOfTablets,
  holes,
) {
  if (!Array.isArray(weavingInstructions)) return false;

  for (let row = startRow; row < endRow; row += 1) {
    if (!isValidWeavingRow(weavingInstructions[row], numberOfTablets, holes)) {
      return false;
    }
  }

  return true;
}

function isValidDirectionToggleRange(
  weavingInstructions,
  row,
  tablet,
  numberOfRows,
  numberOfTablets,
  holes,
) {
  for (let rowIdx = row; rowIdx < numberOfRows; rowIdx += 1) {
    const rowData = weavingInstructions[rowIdx];
    if (
      !Array.isArray(rowData) ||
      rowData.length !== numberOfTablets ||
      !isValidWeavingInstruction(rowData[tablet], holes)
    ) {
      return false;
    }
  }

  return true;
}

function getRepairableWeavingInstructions(
  weavingInstructions,
  numberOfRows,
  numberOfTablets,
  holes,
) {
  if (
    !Array.isArray(weavingInstructions) ||
    weavingInstructions.length < numberOfRows ||
    !areValidWeavingRows(
      weavingInstructions,
      0,
      numberOfRows,
      numberOfTablets,
      holes,
    )
  ) {
    throw new Meteor.Error(
      'pattern-edit-invalid-chart',
      'The weaving chart contains invalid rows and could not be repaired automatically.',
    );
  }

  let repairedRowCount = weavingInstructions.length;
  while (
    repairedRowCount > numberOfRows &&
    !isValidWeavingRow(
      weavingInstructions[repairedRowCount - 1],
      numberOfTablets,
      holes,
    )
  ) {
    repairedRowCount -= 1;
  }

  // Only a malformed suffix is safe to discard; don't shift rows around gaps.
  if (
    !areValidWeavingRows(
      weavingInstructions,
      numberOfRows,
      repairedRowCount,
      numberOfTablets,
      holes,
    ) ||
    repairedRowCount > MAX_ROWS
  ) {
    throw new Meteor.Error(
      'pattern-edit-invalid-chart',
      'The weaving chart contains invalid rows and could not be repaired automatically.',
    );
  }

  return weavingInstructions.slice(0, repairedRowCount);
}

// Apply a dotted $set path immutably so derived fields use the updated pattern.
/* “Dotted” means the path uses periods to separate nested keys. 
For example, `patternDesign.weavingInstructions.2.0.numberOfTurns` refers to
`pattern.patternDesign.weavingInstructions[2][0].numberOfTurns`
—the `numberOfTurns` value at row 2, tablet 0. */
function setNestedPatternValue(pattern, path, value) {
  const [key, ...remainingPath] = path.split('.');
  const clone = Array.isArray(pattern) ? [...pattern] : { ...pattern };

  if (remainingPath.length === 0) {
    clone[key] = value;
    return clone;
  }

  clone[key] = setNestedPatternValue(
    clone[key],
    remainingPath.join('.'),
    value,
  );
  return clone;
}

function applyPatternSetFields(pattern, setFields) {
  return Object.entries(setFields).reduce(
    (updatedPattern, [path, value]) =>
      setNestedPatternValue(updatedPattern, path, value),
    pattern,
  );
}

function removePatternArrayRows(rows, start, count) {
  const removedIndexes = new Set(
    Array.from({ length: count }, (_value, index) => start + index),
  );
  return rows.filter((_row, index) => !removedIndexes.has(index));
}

const MAX_PATTERN_EDIT_ATTEMPTS = 3;

Meteor.methods({
  // /////////////////////
  // multi-purpose edit pattern method to avoid having to repeat the same permissions checks
  'pattern.edit': async function ({
    _id,
    data,
    layoutRevision,
    expectedChartValues,
  }) {
    check(_id, nonEmptyStringCheck);
    check(data, Match.ObjectIncluding({ type: String }));
    check(layoutRevision, Match.Maybe(positiveIntegerCheck));
    check(expectedChartValues, Match.Maybe([Match.Maybe(String)]));
    // type specifies the update operation
    // e.g. orientation, weftColor
    const { type } = data;
    const positional = usesPatternLayout(type);
    const changesLayout = changesPatternLayout(type);
    const layoutConflict = () =>
      new Meteor.Error(
        'pattern-edit-conflict',
        'The chart layout changed. Review the updated chart and try again.',
      );

    const chartConflict = () =>
      new Meteor.Error(
        'pattern-edit-conflict',
        'The chart values changed. Review the updated chart and try again.',
      );

    if (!Meteor.userId()) {
      throw new Meteor.Error(
        'edit-pattern-not-logged-in',
        'Unable to edit pattern because the user is not logged in',
      );
    }

    let firstPattern;
    for (let attempt = 0; attempt < MAX_PATTERN_EDIT_ATTEMPTS; attempt += 1) {
      const pattern = await Patterns.findOneAsync({ _id });

      if (!pattern) {
        throw new Meteor.Error(
          'edit-pattern-not-found',
          'Unable to edit pattern because the pattern was not found',
        );
      }

      if (pattern.createdBy !== Meteor.userId()) {
        throw new Meteor.Error(
          'edit-pattern-not-created-by-user',
          'Unable to edit pattern because pattern was not created by the current logged in user',
        );
      }

      if (
        positional &&
        (layoutRevision ?? 0) !== getPatternLayoutRevision(pattern)
      ) {
        throw layoutConflict();
      }

      if (
        firstPattern &&
        type !== 'paletteColor' &&
        type !== 'replaceColorInThreading' &&
        (['patternType', 'numberOfRows', 'numberOfTablets'].some(
          (field) => firstPattern[field] !== pattern[field],
        ) ||
          ['leftBorder', 'rightBorder'].some(
            (side) =>
              firstPattern[side]?.numberOfTablets !==
              pattern[side]?.numberOfTablets,
          ))
      ) {
        throw new Meteor.Error(
          'pattern-edit-conflict',
          'Unable to save the edit because the chart dimensions changed. Reload the pattern and try again.',
        );
      }
      firstPattern ??= pattern;

      const performEdit = async () => {
        // same for any pattern type
        const {
          holes,
          numberOfRows,
          numberOfTablets,
          patternType,
          patternDesign,
          tabletGuides,
        } = pattern;

        // to be filled in by data depending on case
        let chartCell;
        let colorHexValue;
        let colorIndex;
        let fieldName;
        let fieldValue;
        let holesToSet;
        let isPublic;
        let insertNRows;
        let insertRowsAt;
        let insertNTablets;
        let insertTabletsAt;
        let numberOfTurns;
        let orientation;
        let isTwistNeutral;
        let removeNRows;
        let removeRowsAt;
        let row;
        let rowIndex;
        let tablet;
        let tabletIndex;
        let tabletOrientation;
        let threading;
        let threadColor;
        let threadShape;
        let twillChart;
        let weavingStartRow;
        let willRepeat;
        let tabletIncludeInTwist;
        let tabletGuide;
        let fromColorIndex;
        let toColorIndex;

        const update = {}; // builds the Mongo update
        const editSelector = positional
          ? {
              _id,
              layoutRevision: pattern.layoutRevision ?? { $exists: false },
            }
          : { _id };
        const checkToggleValues = () => {
          const currentValues = getChartToggleValues(pattern, data);
          if (
            !expectedChartValues ||
            expectedChartValues.length !== currentValues.length ||
            currentValues.some(
              (value, index) =>
                (expectedChartValues[index] ?? null) !== (value ?? null),
            )
          ) {
            throw chartConflict();
          }
        };

        const updateCurrentPattern = async (modifier, expectedFields) => {
          const selector = { ...editSelector, ...expectedFields };
          const result = await Patterns.updateAsync(selector, modifier);
          if (result === 0 && expectedFields) throw chartConflict();
          if (
            positional &&
            result === 0 &&
            !(await Patterns.findOneAsync(selector))
          ) {
            throw layoutConflict();
          }
          return result;
        };
        const updatePatternAndDerivedFields = (
          modifier,
          nextPattern,
          options,
          snapshotFields,
        ) =>
          updatePatternWithDerivedFields({
            _id,
            currentPattern: pattern,
            nextPattern,
            modifier: changesLayout
              ? { ...modifier, $inc: { ...modifier.$inc, layoutRevision: 1 } }
              : modifier,
            options,
            snapshotFields: [
              'layoutRevision',
              'numberOfRows',
              'numberOfTablets',
              'patternType',
              ...(snapshotFields || []),
            ],
          });

        switch (type) {
          case 'editIsPublic':
            ({ isPublic } = data);
            check(isPublic, Boolean);

            // only verified users can publish patterns
            if (!(await Roles.userIsInRoleAsync(Meteor.userId(), 'verified'))) {
              throw new Meteor.Error(
                'edit-pattern-not-verified',
                "Unable to make the pattern public or private because the user's email address is not verified",
              );
            }

            // update the pattern
            await updateCurrentPattern({ $set: { isPublic } });

            // find all sets that contain this pattern
            const sets = await Sets.find({
              _id: { $in: pattern.sets },
            }).fetchAsync();

            await asyncForEach(sets, async (set) => {
              // update the set's count of public pattern
              await updatePublicPatternsCountForSet(set._id);
            });

            // update the user's count of public patterns
            await updatePublicPatternsCountForUser(Meteor.userId());

            // for each set to which the pattern belongs, update the owner's count of public sets
            await updateMultiplePublicSetsCount(pattern.sets);

            return;

          case 'editIsTwistNeutral':
            ({ isTwistNeutral } = data);
            check(isTwistNeutral, Boolean);

            // update the pattern
            await updateCurrentPattern({ $set: { isTwistNeutral } });

            return;

          case 'editWillRepeat':
            ({ willRepeat } = data);
            check(willRepeat, Boolean);

            // update the pattern
            await updateCurrentPattern({ $set: { willRepeat } });

            return;

          case 'editWeavingCellDirection':
            ({ row, tablet } = data);
            check(row, Match.Integer);
            check(tablet, validTabletsCheck);

            if (row < 0 || row >= numberOfRows || tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-weaving-cell-invalid-position',
                'The weaving cell is outside the chart',
              );
            }

            switch (patternType) {
              case 'individual':
                checkToggleValues();
                const weavingInstructions = patternDesign.weavingInstructions;
                const chartRowCountMatches =
                  Array.isArray(weavingInstructions) &&
                  weavingInstructions.length === numberOfRows;
                // Avoid validating every cell unless a row-count repair is needed.
                const weavingInstructionsToToggle = chartRowCountMatches
                  ? weavingInstructions
                  : getRepairableWeavingInstructions(
                      weavingInstructions,
                      numberOfRows,
                      numberOfTablets,
                      holes,
                    );
                if (
                  chartRowCountMatches &&
                  !isValidDirectionToggleRange(
                    weavingInstructionsToToggle,
                    row,
                    tablet,
                    numberOfRows,
                    numberOfTablets,
                    holes,
                  )
                ) {
                  throw new Meteor.Error(
                    'pattern-edit-invalid-chart',
                    'The weaving chart contains invalid rows and could not be edited safely.',
                  );
                }
                const resultingNumberOfRows =
                  weavingInstructionsToToggle.length;
                const newWeavingInstructions = toggleWeavingDirectionFromRow(
                  weavingInstructionsToToggle,
                  row,
                  tablet,
                  weavingInstructionsToToggle.length,
                );
                const nextPatternDesign = {
                  ...patternDesign,
                  weavingInstructions: newWeavingInstructions,
                };
                const setFields = {
                  'patternDesign.weavingInstructions': newWeavingInstructions,
                };
                const nextPattern = {
                  patternDesign: nextPatternDesign,
                };
                const modifier = { $set: setFields };

                if (resultingNumberOfRows !== numberOfRows) {
                  setFields.numberOfRows = resultingNumberOfRows;
                  modifier.$inc = { layoutRevision: 1 };
                  nextPattern.numberOfRows = resultingNumberOfRows;

                  for (const borderKey of ['leftBorder', 'rightBorder']) {
                    const border = pattern[borderKey];
                    if (!border || border.numberOfTablets === 0) continue;

                    if (border.weavingInstructions.length === numberOfRows) {
                      if (
                        !areValidWeavingRows(
                          border.weavingInstructions,
                          0,
                          border.weavingInstructions.length,
                          border.numberOfTablets,
                          holes,
                        )
                      ) {
                        throw new Meteor.Error(
                          'pattern-edit-invalid-chart',
                          'The border weaving chart contains invalid rows and could not be repaired automatically.',
                        );
                      }
                      const borderWeavingInstructions = insertBorderRows(
                        border,
                        resultingNumberOfRows - numberOfRows,
                        numberOfRows,
                      );
                      setFields[`${borderKey}.weavingInstructions`] =
                        borderWeavingInstructions;
                      nextPattern[borderKey] = {
                        ...border,
                        weavingInstructions: borderWeavingInstructions,
                      };
                    } else if (
                      border.weavingInstructions.length !==
                        resultingNumberOfRows ||
                      !areValidWeavingRows(
                        border.weavingInstructions,
                        0,
                        border.weavingInstructions.length,
                        border.numberOfTablets,
                        holes,
                      )
                    ) {
                      throw new Meteor.Error(
                        'pattern-edit-invalid-chart',
                        'The border weaving chart does not match the main chart and could not be repaired automatically.',
                      );
                    }
                  }
                }

                const updatedCount = await updatePatternAndDerivedFields(
                  modifier,
                  nextPattern,
                );
                if (!chartRowCountMatches) {
                  console.warn(
                    '[pattern-edit] Repaired individual weaving chart row-count mismatch',
                    {
                      patternId: _id,
                      declaredRows: numberOfRows,
                      storedRows: weavingInstructions.length,
                      repairedRows: resultingNumberOfRows,
                      removedTrailingRows:
                        weavingInstructions.length - resultingNumberOfRows,
                      preservedExtraRows: resultingNumberOfRows - numberOfRows,
                    },
                  );
                }
                return updatedCount;

              default:
                throw new Meteor.Error(
                  'edit-weaving-cell-direction-unknown-pattern-type',
                  `Unable to add weaving cell direction because the pattern type ${patternType} was not recognised`,
                );
            }

          case 'editWeavingCellNumberOfTurns': {
            ({ row, tablet, numberOfTurns } = data);
            check(row, Match.Integer);
            check(tablet, validTabletsCheck);
            check(numberOfTurns, Match.Integer);

            if (row < 0 || row >= numberOfRows || tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-weaving-cell-invalid-position',
                'The weaving cell is outside the chart',
              );
            }

            switch (patternType) {
              case 'individual':
                const setFields = {
                  [`patternDesign.weavingInstructions.${row}.${tablet}.numberOfTurns`]:
                    numberOfTurns,
                };
                return updatePatternAndDerivedFields(
                  { $set: setFields },
                  applyPatternSetFields(pattern, setFields),
                );

              default:
                throw new Meteor.Error(
                  'edit-weaving-cell-turns-unknown-pattern-type',
                  `Unable to edit weaving cell turns because the pattern type ${patternType} was not recognised`,
                );
            }
          }

          case 'editWeavingRowDirection':
            ({ row } = data);
            check(row, Match.Integer);

            if (row < 0 || row >= numberOfRows) {
              throw new Meteor.Error(
                'edit-weaving-cell-invalid-position',
                'The weaving cell is outside the chart',
              );
            }

            switch (patternType) {
              case 'allTogether':
                const { weavingInstructions } = patternDesign;
                const newDirection =
                  weavingInstructions[row] === 'F' ? 'B' : 'F';

                checkToggleValues();
                const field = `patternDesign.weavingInstructions.${row}`;
                return updateCurrentPattern(
                  { $set: { [field]: newDirection } },
                  { [field]: weavingInstructions[row] },
                );

              default:
                throw new Meteor.Error(
                  'edit-weaving-row-direction-unknown-pattern-type',
                  `Unable to edit weaving is not allTogether`,
                );
            }

          case 'editDoubleFacedChart':
            ({ rowIndex, tabletIndex } = data);
            check(rowIndex, Match.Integer);
            check(tabletIndex, validTabletsCheck);

            switch (patternType) {
              case 'doubleFaced':
                const chartToEdit = patternDesign.doubleFacedPatternChart;
                const chartLength = chartToEdit.length;
                if (
                  rowIndex < 0 ||
                  rowIndex >= chartLength ||
                  tabletIndex >= numberOfTablets
                ) {
                  throw new Meteor.Error(
                    'edit-double-faced-pattern-chart-invalid-rowIndex',
                    `Unable to edit double faced pattern chart because the rowIndex was greater than the number of chart rows`,
                  );
                }

                const currentValue = chartToEdit[rowIndex][tabletIndex];
                const newValue = currentValue === '.' ? 'X' : '.';

                checkToggleValues();
                const field = `patternDesign.doubleFacedPatternChart.${rowIndex}.${tabletIndex}`;
                return updateCurrentPattern(
                  { $set: { [field]: newValue } },
                  { [field]: currentValue },
                );

              default:
                throw new Meteor.Error(
                  'edit-double-faced-chart-unknown-pattern-type',
                  `Unable to edit double faced pattern chart because the pattern type ${patternType} is not doubleFaced`,
                );
            }

          case 'editTwillChart':
            ({ rowIndex, tabletIndex, twillChart } = data);
            check(rowIndex, Match.Integer);
            check(tabletIndex, validTabletsCheck);
            check(twillChart, validTwillChartCheck);

            switch (patternType) {
              case 'brokenTwill':
                const chartToEdit = patternDesign[twillChart];
                const chartLength = chartToEdit.length;
                if (
                  rowIndex < 0 ||
                  rowIndex >= chartLength ||
                  tabletIndex >= numberOfTablets
                ) {
                  throw new Meteor.Error(
                    'edit-twill-pattern-chart-invalid-rowIndex',
                    `Unable to edit twill pattern chart because the rowIndex was greater than the number of chart rows`,
                  );
                }

                if (tabletIndex % 2 === 1 && rowIndex === 0) {
                  throw new Meteor.Error(
                    'edit-twill-pattern-chart-invalid-chart-cell',
                    `Unable to edit twill pattern chart because the first row of an even tablet cannot be edited`,
                  );
                }

                const currentValue = chartToEdit[rowIndex][tabletIndex];
                const newValue = currentValue === '.' ? 'X' : '.';

                checkToggleValues();
                const field = `patternDesign.${twillChart}.${rowIndex}.${tabletIndex}`;
                return updateCurrentPattern(
                  { $set: { [field]: newValue } },
                  { [field]: currentValue },
                );

              default:
                throw new Meteor.Error(
                  'edit-twill-pattern-chart-unknown-pattern-type',
                  `Unable to edit twill pattern chart because the pattern type ${patternType} is not brokenTwill`,
                );
            }

          case 'editTwillWeavingStartRow':
            ({ weavingStartRow } = data);
            check(weavingStartRow, validRowsCheck);

            switch (patternType) {
              case 'brokenTwill':
                if (weavingStartRow >= numberOfRows) {
                  throw new Meteor.Error(
                    'edit-twill-weaving-start-row-invalid-rowIndex',
                    `Unable to edit twill pattern chart because the weaving start row must be less than the number of rows`,
                  );
                }

                if (weavingStartRow % 2 !== 1) {
                  throw new Meteor.Error(
                    'edit-twill-weaving-start-row-invalid-rowIndex',
                    `Unable to edit twill pattern chart because the weaving start row must be an odd number`,
                  );
                }

                return updateCurrentPattern({
                  $set: { 'patternDesign.weavingStartRow': weavingStartRow },
                });

              default:
                throw new Meteor.Error(
                  'edit-twill-weaving-start-row-unknown-pattern-type',
                  `Unable to edit twill weaving start row because the pattern type ${patternType} is not brokenTwill`,
                );
            }

          case 'editFreehandCellThread':
            ({ row, tablet, threadColor, threadShape } = data);
            check(row, Match.Integer);
            check(tablet, validTabletsCheck);
            check(threadColor, validPaletteIndexCheck);
            check(threadShape, String);

            switch (patternType) {
              case 'freehand':
                return updateCurrentPattern({
                  $set: {
                    [`patternDesign.freehandChart.${row}.${tablet}.threadColor`]:
                      threadColor,
                    [`patternDesign.freehandChart.${row}.${tablet}.threadShape`]:
                      threadShape,
                  },
                });

              default:
                throw new Meteor.Error(
                  'edit-freehand-cell-thread-unknown-pattern-type',
                  `Unable to edit freehand cell thread because the pattern type ${patternType} is not freehand`,
                );
            }

          case 'editFreehandCellDirection':
            ({ row, tablet } = data);
            check(row, Match.Integer);
            check(tablet, validTabletsCheck);

            if (row < 0 || row >= numberOfRows || tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-weaving-cell-invalid-position',
                'The weaving cell is outside the chart',
              );
            }

            switch (patternType) {
              case 'freehand':
                // toggle cell direction
                const cell = patternDesign.freehandChart[row][tablet];
                const direction = cell.direction === 'F' ? 'B' : 'F';

                checkToggleValues();
                const field = `patternDesign.freehandChart.${row}.${tablet}.direction`;
                return updateCurrentPattern(
                  { $set: { [field]: direction } },
                  { [field]: cell.direction },
                );

              default:
                throw new Meteor.Error(
                  'edit-freehand-cell-direction-unknown-pattern-type',
                  `Unable to edit freehand cell direction because the pattern type ${patternType} is not freehand`,
                );
            }

          case 'addWeavingRows':
            ({ insertNRows, insertRowsAt } = data);
            check(insertNRows, Match.Integer);
            check(insertRowsAt, Match.Integer);

            if (insertNRows + numberOfRows > MAX_ROWS) {
              throw new Meteor.Error(
                'add-rows-too-many-rows',
                'Unable to add rows because the pattern will have too many rows',
              );
            }

            if (
              insertNRows < 1 ||
              insertRowsAt < 0 ||
              insertRowsAt > numberOfRows
            ) {
              throw new Meteor.Error(
                'add-rows-invalid position',
                'Unable to add rows because the position is invalid',
              );
            }

            update.$set = {
              numberOfRows: numberOfRows + insertNRows,
            };

            switch (patternType) {
              case 'individual':
                const newRows = [];

                for (let i = 0; i < insertNRows; i += 1) {
                  const newRow = [];

                  for (let j = 0; j < numberOfTablets; j += 1) {
                    newRow.push({
                      direction: DEFAULT_DIRECTION,
                      numberOfTurns: DEFAULT_NUMBER_OF_TURNS,
                    });
                  }
                  newRows.push(newRow);
                }

                update.$push = {
                  'patternDesign.weavingInstructions': {
                    $each: newRows,
                    $position: insertRowsAt,
                  },
                };
                break;

              case 'allTogether':
                const newRows2 = [];

                for (let i = 0; i < insertNRows; i += 1) {
                  const newRow = DEFAULT_DIRECTION;

                  newRows2.push(newRow);
                }

                update.$push = {
                  'patternDesign.weavingInstructions': {
                    $each: newRows2,
                    $position: insertRowsAt,
                  },
                };
                break;

              case 'doubleFaced':
                if (insertNRows % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to add rows because the number of rows must be even for double faced',
                  );
                }

                if (insertRowsAt % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to add rows because the new rows must be inserted at an odd row for double faced',
                  );
                }
                const newDoubleFacedRow = new Array(numberOfTablets);
                newDoubleFacedRow.fill('.');
                const newDoubleFacedRows = [];

                for (let i = 0; i < insertNRows / 2; i += 1) {
                  newDoubleFacedRows.push(newDoubleFacedRow);
                }

                const doubleFacedChartPosition = insertRowsAt / 2;

                update.$push = {
                  'patternDesign.doubleFacedPatternChart': {
                    $each: newDoubleFacedRows,
                    $position: doubleFacedChartPosition,
                  },
                };

                break;

              case 'brokenTwill':
                if (insertNRows % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to add rows because the number of rows must be even for broken twill',
                  );
                }

                if (insertRowsAt % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to add rows because the new rows must be inserted at an odd row for broken twill',
                  );
                }
                const newDesignRow = new Array(numberOfTablets);
                newDesignRow.fill('.');
                const newDesignRows = [];

                for (let i = 0; i < insertNRows / 2; i += 1) {
                  newDesignRows.push(newDesignRow);
                }

                const chartPosition = insertRowsAt / 2;

                update.$push = {
                  'patternDesign.twillDirectionChangeChart': {
                    $each: newDesignRows,
                    $position: chartPosition,
                  },
                  'patternDesign.twillPatternChart': {
                    $each: newDesignRows,
                    $position: chartPosition,
                  },
                };

                break;

              case 'freehand':
                ({ chartCell } = data);

                check(
                  chartCell,
                  Match.ObjectIncluding({
                    direction: String,
                    threadColor: Number,
                    threadShape: String,
                  }),
                );
                const newChartRow = new Array(numberOfTablets);
                newChartRow.fill(chartCell);
                const newChartRows = [];

                for (let i = 0; i < insertNRows; i += 1) {
                  newChartRows.push(newChartRow);
                }

                update.$push = {
                  'patternDesign.freehandChart': {
                    $each: newChartRows,
                    $position: insertRowsAt,
                  },
                };
                break;

              default:
                throw new Meteor.Error(
                  'add-rows-unknown-pattern-type',
                  `Unable to add rows because the pattern type ${patternType} was not recognised`,
                );
            }

            // Update border weavingInstructions to match the new numberOfRows
            for (const borderKey of ['leftBorder', 'rightBorder']) {
              const border = pattern[borderKey];
              if (border && border.numberOfTablets > 0) {
                if (!update.$set) update.$set = {};
                update.$set[`${borderKey}.weavingInstructions`] =
                  insertBorderRows(border, insertNRows, insertRowsAt);
              }
            }

            return updatePatternAndDerivedFields(update, {});

          case 'removeWeavingRows': {
            ({ removeNRows, removeRowsAt } = data);
            check(removeNRows, Match.Integer);
            check(removeRowsAt, Match.Integer);
            const startRow =
              patternType === 'allTogether'
                ? removeRowsAt - removeNRows + 1
                : removeRowsAt;

            if (pattern.numberOfRows <= removeNRows) {
              throw new Meteor.Error(
                'remove-rows-last-row',
                'Unable to remove rows because the last row would be removed',
              );
            }

            if (
              removeNRows < 1 ||
              startRow < 0 ||
              startRow + removeNRows > numberOfRows
            ) {
              throw new Meteor.Error(
                'remove-rows-invalid-row',
                'Unable to remove row because the row does not exist',
              );
            }

            const nextPatternDesign = { ...patternDesign };
            const setFields = {
              numberOfRows: numberOfRows - removeNRows,
            };

            switch (patternType) {
              case 'individual':
                nextPatternDesign.weavingInstructions = removePatternArrayRows(
                  patternDesign.weavingInstructions,
                  removeRowsAt,
                  removeNRows,
                );
                break;

              case 'allTogether': {
                nextPatternDesign.weavingInstructions = removePatternArrayRows(
                  patternDesign.weavingInstructions,
                  startRow,
                  removeNRows,
                );
                break;
              }

              case 'doubleFaced':
                if (removeNRows % 2 !== 0) {
                  throw new Meteor.Error(
                    'remove-rows-invalid-number',
                    'Unable to remove rows because the number of rows must be even for double faced',
                  );
                }

                if (removeRowsAt % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to remove rows because the rows must be removed at an even row for double faced',
                  );
                }

                nextPatternDesign.doubleFacedPatternChart =
                  removePatternArrayRows(
                    patternDesign.doubleFacedPatternChart,
                    removeRowsAt / 2,
                    removeNRows / 2,
                  );
                break;

              case 'brokenTwill': {
                if (removeNRows % 2 !== 0) {
                  throw new Meteor.Error(
                    'remove-rows-invalid-number',
                    'Unable to remove rows because the number of rows must be even for broken twill',
                  );
                }

                if (removeRowsAt % 2 !== 0) {
                  throw new Meteor.Error(
                    'add-rows-invalid-number',
                    'Unable to remove rows because the rows must be removed at an even row for broken twill',
                  );
                }

                const chartStart = removeRowsAt / 2;
                const chartRowsToRemove = removeNRows / 2;
                const firstRemainingRow =
                  removeRowsAt === 0 ? chartRowsToRemove : 0;
                const directionChangeChart =
                  patternDesign.twillDirectionChangeChart.map((chartRow) => [
                    ...chartRow,
                  ]);
                const twillPatternChart = patternDesign.twillPatternChart.map(
                  (chartRow) => [...chartRow],
                );

                for (
                  let tabletIndex = 1;
                  tabletIndex < numberOfTablets;
                  tabletIndex += 2
                ) {
                  if (
                    directionChangeChart[firstRemainingRow][tabletIndex] === 'X'
                  ) {
                    directionChangeChart[firstRemainingRow][tabletIndex] = '.';
                  }
                  if (
                    twillPatternChart[firstRemainingRow][tabletIndex] === 'X'
                  ) {
                    twillPatternChart[firstRemainingRow][tabletIndex] = '.';
                  }
                }

                nextPatternDesign.twillDirectionChangeChart =
                  removePatternArrayRows(
                    directionChangeChart,
                    chartStart,
                    chartRowsToRemove,
                  );
                nextPatternDesign.twillPatternChart = removePatternArrayRows(
                  twillPatternChart,
                  chartStart,
                  chartRowsToRemove,
                );
                break;
              }

              case 'freehand':
                nextPatternDesign.freehandChart = removePatternArrayRows(
                  patternDesign.freehandChart,
                  removeRowsAt,
                  removeNRows,
                );
                break;

              default:
                throw new Meteor.Error(
                  'remove-row-unknown-pattern-type',
                  `Unable to remove row because the pattern type ${patternType} was not recognised`,
                );
            }

            setFields.patternDesign = nextPatternDesign;
            const nextPattern = {
              patternDesign: nextPatternDesign,
              numberOfRows: numberOfRows - removeNRows,
            };

            for (const borderKey of ['leftBorder', 'rightBorder']) {
              const border = pattern[borderKey];
              if (border && border.numberOfTablets > 0) {
                const weavingInstructions = removeBorderRows(
                  border,
                  removeNRows,
                  startRow,
                );
                setFields[`${borderKey}.weavingInstructions`] =
                  weavingInstructions;
                nextPattern[borderKey] = {
                  ...border,
                  weavingInstructions,
                };
              }
            }

            return updatePatternAndDerivedFields(
              { $set: setFields },
              nextPattern,
            );
          }

          case 'editThreadingCell': {
            // broken twill sets two holes at once
            // other pattern types only set the one the user clicked
            ({ holesToSet, tablet, colorIndex } = data);
            check(holesToSet, [positiveIntegerCheck]);
            check(tablet, validTabletsCheck);
            check(colorIndex, validPaletteIndexCheck);

            if (
              tablet >= numberOfTablets ||
              holesToSet.some((hole) => hole >= holes)
            ) {
              throw new Meteor.Error(
                'edit-threading-cell-invalid-position',
                'The threading cell is outside the chart',
              );
            }

            const setFields = {};
            holesToSet.forEach((holeIndex) => {
              setFields[`threading.${holeIndex}.${tablet}`] = colorIndex;
            });
            return updatePatternAndDerivedFields(
              { $set: setFields },
              applyPatternSetFields(pattern, setFields),
            );
          }

          case 'addTablets': {
            ({ colorIndex, insertNTablets, insertTabletsAt } = data);

            // more logging added after a user report of a pattern not saving
            // 1 May 2023
            // Nginx log showed a check failure but it's not clear how an invalid value was sent
            try {
              check(insertNTablets, Match.Integer);
            } catch (err) {
              throw new Meteor.Error(
                'edit-pattern-add-tablets-check-failed',
                `Unable to add tablets for pattern ${_id} because check insertNTablets failed with error ${err.message}`,
              );
            }

            try {
              check(insertTabletsAt, Match.Integer);
            } catch (err) {
              throw new Meteor.Error(
                'edit-pattern-add-tablets-check-failed',
                `Unable to add tablets for pattern ${_id} because check insertTabletsAt failed with error ${err.message}`,
              );
            }

            try {
              check(colorIndex, validPaletteIndexCheck);
            } catch (err) {
              throw new Meteor.Error(
                'edit-pattern-add-tablets-check-failed',
                `Unable to add tablets for pattern ${_id} because check colorIndex failed with error ${err.message}`,
              );
            }

            update.$push = {};

            if (
              getTotalPatternTablets(pattern) + insertNTablets >
              MAX_TABLETS
            ) {
              throw new Meteor.Error(
                'add-tablets-too-many-rows',
                'Unable to add tablets because the pattern will have too many tablets',
              );
            }

            if (
              insertNTablets < 1 ||
              insertTabletsAt < 0 ||
              insertTabletsAt > numberOfTablets
            ) {
              throw new Meteor.Error(
                'add-tablets-invalid position',
                'Unable to add tablets because the position is invalid',
              );
            }

            // all pattern types have the new number of tablets
            const newNumberOfTablets = numberOfTablets + insertNTablets;

            update.$set = {
              numberOfTablets: newNumberOfTablets,
            };

            // insert new tablet orientations
            const newOrientations = [];
            let orientationPosition = insertTabletsAt;

            for (let j = 0; j < insertNTablets; j += 1) {
              if (patternType === 'doubleFaced') {
                // tablet orientations repeat, so the new ones can be added at the end
                const newOrientation = getDoubleFacedOrientation({
                  doubleFacedOrientations:
                    patternDesign.doubleFacedOrientations,
                  tablet: j + numberOfTablets,
                });
                newOrientations.push(newOrientation);
                orientationPosition = numberOfTablets;
              } else {
                // all other patterns use default orientation
                newOrientations.push(DEFAULT_ORIENTATION);
              }
            }

            update.$push.orientations = {
              $each: newOrientations,
              $position: orientationPosition,
            };

            // insert new includeInTwist for simulation patterns
            if (patternType !== 'freehand') {
              const newIncludeInTwist = new Array(insertNTablets);
              newIncludeInTwist.fill(true);

              update.$push.includeInTwist = {
                $each: newIncludeInTwist,
                $position: insertTabletsAt,
              };
            }

            // insert new tabletGuides
            const newTabletGuides = new Array(insertNTablets);
            newTabletGuides.fill(false);

            update.$push.tabletGuides = {
              $each: newTabletGuides,
              $position: insertTabletsAt,
            };

            switch (patternType) {
              // all these pattern types use the same threading chart
              case 'individual':
              case 'allTogether':
              case 'freehand':
                // new tablets to be added to each threading row
                const newTabletsForThreading = [];

                for (let j = 0; j < insertNTablets; j += 1) {
                  newTabletsForThreading.push(colorIndex);
                }

                update.$push['threading.$[]'] = {
                  $each: newTabletsForThreading,
                  $position: insertTabletsAt,
                };

                break;

              default:
                break;
            }

            // updates for weaving and threading depend on pattern type
            switch (patternType) {
              case 'individual':
                // new picks to be added to each weaving row
                const newWeaving = [];

                for (let j = 0; j < insertNTablets; j += 1) {
                  newWeaving.push({
                    direction: DEFAULT_DIRECTION,
                    numberOfTurns: DEFAULT_NUMBER_OF_TURNS,
                  });
                }

                update.$push['patternDesign.weavingInstructions.$[]'] = {
                  $each: newWeaving,
                  $position: insertTabletsAt,
                };
                break;

              case 'doubleFaced':
                // extend the threading chart
                ({ threading } = pattern);

                const newDoubleFacedThreading = [...threading];

                // insert the new tablets
                for (let i = 0; i < holes; i += 1) {
                  newDoubleFacedThreading[i] = [...newDoubleFacedThreading[i]];

                  for (
                    let j = insertTabletsAt;
                    j < insertTabletsAt + insertNTablets;
                    j += 1
                  ) {
                    const colorRole = DOUBLE_FACED_THREADING[i];

                    newDoubleFacedThreading[i].splice(
                      j,
                      0,
                      colorRole === 'F'
                        ? DOUBLE_FACED_FOREGROUND
                        : DOUBLE_FACED_BACKGROUND,
                    );
                  }
                }

                update.$set.threading = newDoubleFacedThreading;

                // insert new tablets into pattern design charts
                const newDoubleFacedChartCells = [];

                for (let j = 0; j < insertNTablets; j += 1) {
                  newDoubleFacedChartCells.push('.');
                }

                update.$push['patternDesign.doubleFacedPatternChart.$[]'] = {
                  $each: newDoubleFacedChartCells,
                  $position: insertTabletsAt,
                };

                break;

              case 'brokenTwill':
                // extend the threading chart
                // it is probably as quick, and certainly easier, to calculate an entirely new threading chart and set it as one operation
                // because subsequent tablets are affected
                ({ threading } = pattern);

                // find the foreground / background colour for each tablet from the change onwards
                const colorsForRolesByTablet = getColorsForRolesByTablet({
                  holes,
                  numberOfTablets,
                  startAt: insertTabletsAt,
                  threading,
                  threadingStructure: 'byHole',
                });

                const newThreading = [...threading];

                // insert the new tablets
                for (let i = 0; i < holes; i += 1) {
                  newThreading[i] = [...newThreading[i]];

                  for (
                    let j = insertTabletsAt;
                    j < insertTabletsAt + insertNTablets;
                    j += 1
                  ) {
                    const colorRole = BROKEN_TWILL_THREADING[i][j % holes];

                    newThreading[i].splice(
                      j,
                      0,
                      colorRole === 'F'
                        ? BROKEN_TWILL_FOREGROUND
                        : BROKEN_TWILL_BACKGROUND,
                    );
                  }
                }

                // reset the threading of the subsequence tablets
                for (let i = 0; i < holes; i += 1) {
                  for (let j = 0; j < colorsForRolesByTablet.length; j += 1) {
                    const { B, F } = colorsForRolesByTablet[j];
                    const changedTabletIndex =
                      j + insertTabletsAt + insertNTablets;
                    const colorRole =
                      BROKEN_TWILL_THREADING[i][changedTabletIndex % holes];

                    newThreading[i][changedTabletIndex] =
                      colorRole === 'F' ? F : B;
                  }
                }

                update.$set.threading = newThreading;

                // insert new tablets into pattern design charts
                const newChartCells = [];

                for (let j = 0; j < insertNTablets; j += 1) {
                  newChartCells.push('.');
                }

                update.$push['patternDesign.twillDirectionChangeChart.$[]'] = {
                  $each: newChartCells,
                  $position: insertTabletsAt,
                };

                update.$push['patternDesign.twillPatternChart.$[]'] = {
                  $each: newChartCells,
                  $position: insertTabletsAt,
                };

                break;

              case 'freehand':
                // new cells to be added to each chart row
                const newFreehandChartCells = [];
                const newChartCell = {
                  ...DEFAULT_FREEHAND_CELL,
                  threadColor: colorIndex,
                };
                if (colorIndex === -1) {
                  newChartCell.threadShape = 'forwardEmpty';
                }

                for (let j = 0; j < insertNTablets; j += 1) {
                  newFreehandChartCells.push(newChartCell);
                }

                update.$push['patternDesign.freehandChart.$[]'] = {
                  $each: newFreehandChartCells,
                  $position: insertTabletsAt,
                };

                break;

              default:
                break;
            }

            let nextThreading = update.$set.threading;
            if (!nextThreading && pattern.threading) {
              nextThreading = pattern.threading.map((threadingRow) => {
                const row = [...threadingRow];
                for (let j = 0; j < insertNTablets; j += 1) {
                  row.splice(insertTabletsAt, 0, colorIndex);
                }
                return row;
              });
            }

            return updatePatternAndDerivedFields(
              update,
              { threading: nextThreading },
              { bypassCollection2: true },
            ); // schema rejects the operation. This may be a bug in Simple Schema; I have logged in issue
          }

          case 'removeTablet': {
            ({ tablet } = data);
            check(tablet, validTabletsCheck);

            if (tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'remove-tablet-invalid-tablet',
                'Unable to remove a tablet outside the chart',
              );
            }

            if (numberOfTablets === 1) {
              throw new Meteor.Error(
                'edit-pattern-remove-tablet-last-tablet',
                'Unable to remove tablet because there is only one tablet',
              );
            }

            const orientationToRemove =
              patternType === 'doubleFaced' ? numberOfTablets - 1 : tablet;
            const nextOrientations = [...pattern.orientations];
            nextOrientations.splice(orientationToRemove, 1);
            const nextPatternDesign = { ...patternDesign };
            const setFields = {
              numberOfTablets: numberOfTablets - 1,
              orientations: nextOrientations,
            };
            const nextPattern = {
              numberOfTablets: numberOfTablets - 1,
              orientations: nextOrientations,
            };

            if (pattern.includeInTwist) {
              const includeInTwist = [...pattern.includeInTwist];
              includeInTwist.splice(tablet, 1);
              setFields.includeInTwist = includeInTwist;
            }

            if (pattern.tabletGuides) {
              const tabletGuides = [...pattern.tabletGuides];
              tabletGuides.splice(tablet, 1);
              setFields.tabletGuides = tabletGuides;
            }

            switch (patternType) {
              case 'individual':
              case 'allTogether':
              case 'freehand':
                nextPattern.threading = pattern.threading.map(
                  (threadingRow) => {
                    const row = [...threadingRow];
                    row.splice(tablet, 1);
                    return row;
                  },
                );
                if (patternType === 'individual') {
                  nextPatternDesign.weavingInstructions =
                    patternDesign.weavingInstructions.map((instructionRow) => {
                      const row = [...instructionRow];
                      row.splice(tablet, 1);
                      return row;
                    });
                } else if (patternType === 'freehand') {
                  nextPatternDesign.freehandChart =
                    patternDesign.freehandChart.map((chartRow) => {
                      const row = [...chartRow];
                      row.splice(tablet, 1);
                      return row;
                    });
                }
                break;

              case 'doubleFaced':
                nextPattern.threading = pattern.threading.map(
                  (threadingRow) => {
                    const row = [...threadingRow];
                    row.splice(tablet, 1);
                    return row;
                  },
                );
                nextPatternDesign.doubleFacedPatternChart =
                  patternDesign.doubleFacedPatternChart.map((chartRow) => {
                    const row = [...chartRow];
                    row.splice(tablet, 1);
                    return row;
                  });
                break;

              case 'brokenTwill': {
                const colorsForRolesByTablet = getColorsForRolesByTablet({
                  holes,
                  numberOfTablets,
                  startAt: tablet + 1,
                  threading: pattern.threading,
                  threadingStructure: 'byHole',
                });
                const newThreading = pattern.threading.map((threadingRow) => {
                  const row = [...threadingRow];
                  row.pop();
                  return row;
                });

                for (let hole = 0; hole < holes; hole += 1) {
                  for (
                    let index = 0;
                    index < colorsForRolesByTablet.length;
                    index += 1
                  ) {
                    const { B, F } = colorsForRolesByTablet[index];
                    const changedTabletIndex = index + tablet;
                    const colorRole =
                      BROKEN_TWILL_THREADING[hole][changedTabletIndex % holes];
                    newThreading[hole][changedTabletIndex] =
                      colorRole === 'F' ? F : B;
                  }
                }

                nextPattern.threading = newThreading;
                nextPatternDesign.twillDirectionChangeChart =
                  patternDesign.twillDirectionChangeChart.map((chartRow) => {
                    const row = [...chartRow];
                    row.splice(tablet, 1);
                    return row;
                  });
                nextPatternDesign.twillPatternChart =
                  patternDesign.twillPatternChart.map((chartRow) => {
                    const row = [...chartRow];
                    row.splice(tablet, 1);
                    return row;
                  });
                break;
              }

              default:
                throw new Meteor.Error(
                  'remove-tablet-unknown-pattern-type',
                  `Unable to remove tablet because the pattern type ${patternType} was not recognised`,
                );
            }

            if (nextPattern.threading) {
              setFields.threading = nextPattern.threading;
            }
            if (Object.keys(nextPatternDesign).length !== 0) {
              setFields.patternDesign = nextPatternDesign;
              nextPattern.patternDesign = nextPatternDesign;
            }

            return updatePatternAndDerivedFields(
              { $set: setFields },
              nextPattern,
              { bypassCollection2: true },
              ['orientations', 'includeInTwist', 'tabletGuides'],
            );
          }
          // schema rejects the operation. This may be a bug in Simple Schema; I have logged in issue

          case 'paletteColor': {
            ({ colorHexValue, colorIndex } = data);

            // more logging added after a user report of a pattern not saving
            // 1 May 2023
            // Nginx log showed a check failure but it's not clear how an invalid value was sent
            try {
              check(colorHexValue, String);
            } catch (err) {
              throw new Meteor.Error(
                'edit-pattern-palette-color-check-failed',
                `Unable to edit palette for pattern ${_id} because check colorHexValue failed with error ${err.message}`,
              );
            }

            try {
              check(colorIndex, positiveIntegerCheck);
              check(colorIndex, validPaletteIndexCheck);
            } catch (err) {
              throw new Meteor.Error(
                'edit-pattern-palette-color-check-failed',
                `Unable to edit palette for pattern ${_id} because check colorIndex failed with error ${err.message}`,
              );
            }

            if (!isValidHexColor(colorHexValue)) {
              throw new Meteor.Error(
                'edit-pattern-palette-color-invalid',
                'Use a hex colour in #RGB or #RRGGBB format.',
              );
            }
            // update the value in the nested arrays
            const setFields = { [`palette.${colorIndex}`]: colorHexValue };
            return updatePatternAndDerivedFields(
              { $set: setFields },
              applyPatternSetFields(pattern, setFields),
            );
          }

          case 'holeHandedness':
            if (patternType !== 'freehand') {
              throw new Meteor.Error(
                'edit-pattern-holehandedness',
                'Unable to edit holehandedness because the pattern is not of type freehand',
              );
            }

            // toggle handedness
            const newHandedness =
              pattern.patternDesign.holeHandedness === 'anticlockwise'
                ? 'clockwise'
                : 'anticlockwise';
            return updateCurrentPattern({
              $set: { 'patternDesign.holeHandedness': newHandedness },
            });

          case 'weftColor':
            ({ colorIndex } = data);

            check(colorIndex, validPaletteIndexCheck);

            if (colorIndex === -1) {
              throw new Meteor.Error(
                'edit-weft-no-empty',
                'Unable to edit pattern because empty hole was specified as weft color',
              );
            }

            return updateCurrentPattern({ $set: { weftColor: colorIndex } });

          case 'includeInTwist':
            ({ tablet, tabletIncludeInTwist } = data);
            check(tablet, validTabletsCheck);

            if (tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-include-in-twist-invalid-tablet',
                'Unable to edit include in twist because an invalid tablet number was specified',
                tablet,
              );
            }

            // update the value in the nested arrays
            return updateCurrentPattern({
              $set: { [`includeInTwist.${tablet}`]: tabletIncludeInTwist },
            });

          case 'tabletGuides':
            ({ tablet, tabletGuide } = data);
            check(tablet, validTabletsCheck);

            if (tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-tablet-guides-invalid-tablet',
                'Unable to edit tablet guides ation because an invalid tablet number was specified, tablet',
              );
            }

            if (!tabletGuides) {
              // Create the array and apply the toggle in one write so concurrent
              // first toggles cannot overwrite each other.
              const newTabletGuides = new Array(numberOfTablets).fill(false);
              newTabletGuides[tablet] = tabletGuide;

              const created = await Patterns.updateAsync(
                { ...editSelector, tabletGuides: null },
                { $set: { tabletGuides: newTabletGuides } },
              );
              if (created > 0) return created;
            }

            // update the value in the nested arrays
            return updateCurrentPattern({
              $set: { [`tabletGuides.${tablet}`]: tabletGuide },
            });

          case 'orientation':
            ({ tablet, tabletOrientation } = data);
            check(tablet, validTabletsCheck);

            if (patternType === 'doubleFaced') {
              throw new Meteor.Error(
                'edit-orientation-broken-twill',
                'Unable to edit orientation because the pattern type is double faced',
              );
            }

            if (patternType === 'brokenTwill') {
              throw new Meteor.Error(
                'edit-orientation-broken-twill',
                'Unable to edit orientation because the pattern type is broken twill',
              );
            }

            if (tablet >= numberOfTablets) {
              throw new Meteor.Error(
                'edit-orientation-invalid-tablet',
                'Unable to edit orientation because an invalid tablet number was specified',
              );
            }

            // update the value in the nested arrays
            return updateCurrentPattern({
              $set: { [`orientations.${tablet}`]: tabletOrientation },
            });

          case 'previewOrientation':
            ({ orientation } = data);

            check(orientation, String);
            const values = ALLOWED_PREVIEW_ORIENTATIONS.map(
              (option) => option.value,
            );

            if (values.indexOf(orientation) === -1) {
              throw new Meteor.Error(
                'edit-pattern-preview-orientation-invalid',
                'Unable to edit pattern because an invalid preview orientation was specified',
              );
            }

            return updateCurrentPattern({
              $set: { previewOrientation: orientation },
            });

          case 'editTextField':
            ({ fieldName, fieldValue } = data);
            check(fieldName, nonEmptyStringCheck);

            const optionalFields = [
              'description',
              'threadingNotes',
              'weavingNotes',
            ];

            if (optionalFields.indexOf(fieldName) === -1) {
              check(fieldValue, nonEmptyStringCheck);
            } else {
              check(fieldValue, String);
            }

            update[fieldName] = fieldValue;

            // if the pattern name changes, we must also update nameSort
            if (fieldName === 'name') {
              update.nameSort = fieldValue.toLowerCase();
            }

            return updateCurrentPattern({ $set: update });

          // /////////////////////
          // Border tablet operations (doubleFaced and brokenTwill patterns only)
          // A border is created implicitly when the first tablet is added (numberOfTablets goes from 0 to N).
          // It is removed implicitly when the last tablet is removed (numberOfTablets reaches 0).

          case 'addLeftBorderTablets':
          case 'addRightBorderTablets': {
            const borderKey =
              type === 'addLeftBorderTablets' ? 'leftBorder' : 'rightBorder';
            ({ colorIndex, insertNTablets, insertTabletsAt } = data);
            check(insertNTablets, Match.Integer);
            check(insertTabletsAt, Match.Integer);
            check(colorIndex, validPaletteIndexCheck);

            if (!['doubleFaced', 'brokenTwill'].includes(patternType)) {
              throw new Meteor.Error(
                'add-border-tablets-invalid-pattern-type',
                `Unable to add border tablets because the pattern type ${patternType} does not support borders`,
              );
            }

            if (
              getTotalPatternTablets(pattern) + insertNTablets >
              MAX_TABLETS
            ) {
              throw new Meteor.Error(
                'add-border-tablets-too-many',
                'Unable to add border tablets because the total tablet count would exceed the maximum',
              );
            }

            const existingBorderTablets =
              pattern[borderKey]?.numberOfTablets ?? 0;
            if (
              insertNTablets < 1 ||
              insertTabletsAt < 0 ||
              insertTabletsAt > existingBorderTablets
            ) {
              throw new Meteor.Error(
                'add-border-tablets-invalid-position',
                'Unable to add border tablets because the position is invalid',
              );
            }

            const existingBorder = pattern[borderKey];

            if (existingBorder && existingBorder.numberOfTablets > 0) {
              // Extend existing border
              const existingTablets = existingBorder.numberOfTablets;
              const newBorderTablets = existingTablets + insertNTablets;
              const newThreading = existingBorder.threading.map((holeRow) => {
                const r = [...holeRow];
                for (let j = 0; j < insertNTablets; j += 1) {
                  r.splice(insertTabletsAt, 0, colorIndex);
                }
                return r;
              });
              const newOrientations = [...existingBorder.orientations];
              for (let j = 0; j < insertNTablets; j += 1) {
                newOrientations.splice(insertTabletsAt, 0, DEFAULT_ORIENTATION);
              }
              const newWeavingInstructions =
                existingBorder.weavingInstructions.map((row) => {
                  const r = [...row];
                  for (let k = 0; k < insertNTablets; k += 1) {
                    r.splice(insertTabletsAt, 0, {
                      direction: DEFAULT_DIRECTION,
                      numberOfTurns: DEFAULT_NUMBER_OF_TURNS,
                    });
                  }
                  return r;
                });
              const newIncludeInTwist = [...existingBorder.includeInTwist];
              for (let j = 0; j < insertNTablets; j += 1) {
                newIncludeInTwist.splice(insertTabletsAt, 0, true);
              }

              return updatePatternAndDerivedFields(
                {
                  $set: {
                    [`${borderKey}.numberOfTablets`]: newBorderTablets,
                    [`${borderKey}.threading`]: newThreading,
                    [`${borderKey}.orientations`]: newOrientations,
                    [`${borderKey}.weavingInstructions`]:
                      newWeavingInstructions,
                    [`${borderKey}.includeInTwist`]: newIncludeInTwist,
                  },
                },
                {
                  [borderKey]: {
                    ...existingBorder,
                    numberOfTablets: newBorderTablets,
                    threading: newThreading,
                    orientations: newOrientations,
                    weavingInstructions: newWeavingInstructions,
                    includeInTwist: newIncludeInTwist,
                  },
                },
              );
            }

            // Create new border
            const borderThreading = [];
            for (let i = 0; i < holes; i += 1) {
              borderThreading.push(new Array(insertNTablets).fill(colorIndex));
            }
            const borderOrientations = new Array(insertNTablets).fill(
              DEFAULT_ORIENTATION,
            );
            const borderWeavingInstructions = [];
            for (let j = 0; j < numberOfRows; j += 1) {
              const row = [];
              for (let k = 0; k < insertNTablets; k += 1) {
                row.push({
                  direction: DEFAULT_DIRECTION,
                  numberOfTurns: DEFAULT_NUMBER_OF_TURNS,
                });
              }
              borderWeavingInstructions.push(row);
            }
            const borderIncludeInTwist = new Array(insertNTablets).fill(true);

            return updatePatternAndDerivedFields(
              {
                $set: {
                  [borderKey]: {
                    holes,
                    includeInTwist: borderIncludeInTwist,
                    numberOfTablets: insertNTablets,
                    orientations: borderOrientations,
                    threading: borderThreading,
                    weavingInstructions: borderWeavingInstructions,
                  },
                },
              },
              {
                [borderKey]: {
                  holes,
                  includeInTwist: borderIncludeInTwist,
                  numberOfTablets: insertNTablets,
                  orientations: borderOrientations,
                  threading: borderThreading,
                  weavingInstructions: borderWeavingInstructions,
                },
              },
            );
          }

          case 'removeLeftBorderTablet':
          case 'removeRightBorderTablet': {
            const borderKey =
              type === 'removeLeftBorderTablet' ? 'leftBorder' : 'rightBorder';
            ({ tablet } = data);
            check(tablet, positiveIntegerCheck);

            const existingBorder = pattern[borderKey];
            if (!existingBorder || existingBorder.numberOfTablets === 0) {
              throw new Meteor.Error(
                'remove-border-tablet-no-border',
                `Unable to remove border tablet because the ${borderKey} does not exist`,
              );
            }

            if (tablet >= existingBorder.numberOfTablets) {
              throw new Meteor.Error(
                'remove-border-tablet-invalid-tablet',
                'Unable to remove a tablet outside the border chart',
              );
            }
            const newBorderTablets = existingBorder.numberOfTablets - 1;

            if (newBorderTablets === 0) {
              // Remove the entire border
              return updatePatternAndDerivedFields(
                {
                  $unset: { [borderKey]: '' },
                },
                { [borderKey]: undefined },
              );
            }

            const newThreading = existingBorder.threading.map((holeRow) => {
              const r = [...holeRow];
              r.splice(tablet, 1);
              return r;
            });
            const newOrientations = [...existingBorder.orientations];
            newOrientations.splice(tablet, 1);
            const newWeavingInstructions =
              existingBorder.weavingInstructions.map((row) => {
                const r = [...row];
                r.splice(tablet, 1);
                return r;
              });
            const newIncludeInTwist = [...existingBorder.includeInTwist];
            newIncludeInTwist.splice(tablet, 1);

            return updatePatternAndDerivedFields(
              {
                $set: {
                  [`${borderKey}.numberOfTablets`]: newBorderTablets,
                  [`${borderKey}.threading`]: newThreading,
                  [`${borderKey}.orientations`]: newOrientations,
                  [`${borderKey}.weavingInstructions`]: newWeavingInstructions,
                  [`${borderKey}.includeInTwist`]: newIncludeInTwist,
                },
              },
              {
                [borderKey]: {
                  ...existingBorder,
                  numberOfTablets: newBorderTablets,
                  threading: newThreading,
                  orientations: newOrientations,
                  weavingInstructions: newWeavingInstructions,
                  includeInTwist: newIncludeInTwist,
                },
              },
            );
          }

          case 'editBorderThreadingCell': {
            // side: 'left' | 'right', holesToSet: number[], tablet: number, colorIndex: number
            let side;
            ({ side, holesToSet, tablet, colorIndex } = data);
            check(side, String);
            check(holesToSet, [positiveIntegerCheck]);
            check(tablet, positiveIntegerCheck);
            check(colorIndex, validPaletteIndexCheck);

            const borderKey = side === 'left' ? 'leftBorder' : 'rightBorder';
            const border = pattern[borderKey];
            if (
              !border ||
              tablet >= border.numberOfTablets ||
              holesToSet.some((hole) => hole >= border.holes)
            ) {
              throw new Meteor.Error(
                'edit-border-cell-invalid-position',
                'The cell is outside the border chart',
              );
            }

            const setObj = {};
            holesToSet.forEach((holeIndex) => {
              setObj[`${borderKey}.threading.${holeIndex}.${tablet}`] =
                colorIndex;
            });

            return updatePatternAndDerivedFields(
              { $set: setObj },
              applyPatternSetFields(pattern, setObj),
            );
          }

          case 'editBorderOrientation': {
            let side;
            ({ side, tablet, tabletOrientation } = data);
            check(side, String);
            check(tablet, positiveIntegerCheck);
            check(tabletOrientation, String);

            const borderKey = side === 'left' ? 'leftBorder' : 'rightBorder';
            return updateCurrentPattern({
              $set: {
                [`${borderKey}.orientations.${tablet}`]: tabletOrientation,
              },
            });
          }

          case 'editBorderWeavingCell': {
            // Toggle direction for this row and all following rows (same as Individual pattern logic)
            let side;
            ({ side, row, tablet } = data);
            check(side, String);
            check(row, Match.Integer);
            check(tablet, positiveIntegerCheck);

            const borderKey = side === 'left' ? 'leftBorder' : 'rightBorder';
            const border = pattern[borderKey];
            if (!border) {
              throw new Meteor.Error(
                'edit-border-weaving-cell-no-border',
                `Border ${borderKey} does not exist`,
              );
            }

            if (
              row < 0 ||
              row >= numberOfRows ||
              tablet >= border.numberOfTablets
            ) {
              throw new Meteor.Error(
                'edit-border-cell-invalid-position',
                'The cell is outside the border chart',
              );
            }

            checkToggleValues();
            const newWeavingInstructions = toggleWeavingDirectionFromRow(
              border.weavingInstructions,
              row,
              tablet,
              border.weavingInstructions.length,
            );

            return updatePatternAndDerivedFields(
              {
                $set: {
                  [`${borderKey}.weavingInstructions`]: newWeavingInstructions,
                },
              },
              {
                [borderKey]: {
                  ...border,
                  weavingInstructions: newWeavingInstructions,
                },
              },
            );
          }

          case 'editBorderWeavingCellTurns': {
            let side;
            ({ side, row, tablet, numberOfTurns } = data);
            check(side, String);
            check(row, Match.Integer);
            check(tablet, positiveIntegerCheck);
            check(numberOfTurns, Match.Integer);

            const borderKey = side === 'left' ? 'leftBorder' : 'rightBorder';
            const border = pattern[borderKey];
            if (
              !border ||
              tablet >= border.numberOfTablets ||
              row < 0 ||
              row >= numberOfRows
            ) {
              throw new Meteor.Error(
                'edit-border-cell-invalid-position',
                'The cell is outside the border chart',
              );
            }

            const setFields = {
              [`${borderKey}.weavingInstructions.${row}.${tablet}.numberOfTurns`]:
                numberOfTurns,
            };
            return updatePatternAndDerivedFields(
              { $set: setFields },
              applyPatternSetFields(pattern, setFields),
            );
          }

          case 'editBorderIncludeInTwist': {
            let side;
            ({ side, tablet, tabletIncludeInTwist } = data);
            check(side, String);
            check(tablet, positiveIntegerCheck);
            check(tabletIncludeInTwist, Boolean);

            const borderKey = side === 'left' ? 'leftBorder' : 'rightBorder';
            return updateCurrentPattern({
              $set: {
                [`${borderKey}.includeInTwist.${tablet}`]: tabletIncludeInTwist,
              },
            });
          }
          case 'replaceColorInThreading':
            ({ fromColorIndex, toColorIndex } = data);

            check(fromColorIndex, validPaletteIndexCheck);
            check(toColorIndex, validPaletteIndexCheck);

            if (fromColorIndex === toColorIndex) {
              return;
            }

            const replaceUpdate = {};

            // Update threading array (all pattern types)
            for (let hole = 0; hole < pattern.threading.length; hole += 1) {
              for (let t = 0; t < pattern.threading[hole].length; t += 1) {
                if (pattern.threading[hole][t] === fromColorIndex) {
                  replaceUpdate[`threading.${hole}.${t}`] = toColorIndex;
                }
              }
            }

            // For freehand patterns, also update threadColor in the freehandChart
            if (
              patternType === 'freehand' &&
              patternDesign &&
              patternDesign.freehandChart
            ) {
              const { freehandChart } = patternDesign;

              for (let row = 0; row < freehandChart.length; row += 1) {
                for (let t = 0; t < freehandChart[row].length; t += 1) {
                  if (freehandChart[row][t].threadColor === fromColorIndex) {
                    replaceUpdate[
                      `patternDesign.freehandChart.${row}.${t}.threadColor`
                    ] = toColorIndex;
                  }
                }
              }
            }

            // Also update border threading arrays (leftBorder and rightBorder)
            for (const borderKey of ['leftBorder', 'rightBorder']) {
              const border = pattern[borderKey];
              if (border && border.threading && border.numberOfTablets > 0) {
                for (let hole = 0; hole < border.threading.length; hole += 1) {
                  for (let t = 0; t < border.threading[hole].length; t += 1) {
                    if (border.threading[hole][t] === fromColorIndex) {
                      replaceUpdate[`${borderKey}.threading.${hole}.${t}`] =
                        toColorIndex;
                    }
                  }
                }
              }
            }

            if (Object.keys(replaceUpdate).length === 0) {
              return;
            }

            return updatePatternAndDerivedFields(
              { $set: replaceUpdate },
              applyPatternSetFields(pattern, replaceUpdate),
            );

          default:
            throw new Meteor.Error(
              'edit-pattern-unknown-type',
              'Unable to edit pattern because the type was unknown',
            );
        }
      };

      try {
        return await performEdit();
      } catch (error) {
        if (
          error.error !== 'pattern-edit-conflict' ||
          attempt === MAX_PATTERN_EDIT_ATTEMPTS - 1
        ) {
          throw error;
        }
        // A failed compare-and-set committed nothing, so replay the edit
        // against fresh data.
      }
    }

    throw new Meteor.Error(
      'pattern-edit-conflict',
      'Unable to save the pattern because it changed repeatedly during this edit. Please retry.',
    );
  },
});

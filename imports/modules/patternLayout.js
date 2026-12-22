const layoutEdits = new Set([
  'addWeavingRows',
  'removeWeavingRows',
  'addTablets',
  'removeTablet',
  'addLeftBorderTablets',
  'addRightBorderTablets',
  'removeLeftBorderTablet',
  'removeRightBorderTablet',
]);

const cellEdits = new Set([
  'editWeavingCellDirection',
  'editWeavingCellNumberOfTurns',
  'editWeavingRowDirection',
  'editDoubleFacedChart',
  'editTwillChart',
  'editTwillWeavingStartRow',
  'editFreehandCellThread',
  'editFreehandCellDirection',
  'editThreadingCell',
  'includeInTwist',
  'tabletGuides',
  'orientation',
  'editBorderThreadingCell',
  'editBorderOrientation',
  'editBorderWeavingCell',
  'editBorderWeavingCellTurns',
  'editBorderIncludeInTwist',
]);

export const changesPatternLayout = (type) => layoutEdits.has(type);
export const usesPatternLayout = (type) =>
  changesPatternLayout(type) || cellEdits.has(type);

// Existing patterns start at revision zero without a backfill.
export const getPatternLayoutRevision = (pattern) =>
  pattern.layoutRevision ?? 0;

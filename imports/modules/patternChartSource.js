import { EJSON } from 'meteor/ejson';
import { getPatternLayoutRevision } from './patternLayout';

export function getPatternChartSource(pattern) {
  // Use the server inputs, before Redux normalizes palettes or applies local edits.
  const {
    createdBy,
    holes,
    includeInTwist,
    leftBorder,
    numberOfRows,
    numberOfTablets,
    orientations,
    palette,
    patternDesign,
    patternType,
    rightBorder,
    tabletGuides,
    threading,
  } = pattern;

  return {
    createdBy,
    holes,
    includeInTwist,
    layoutRevision: getPatternLayoutRevision(pattern),
    leftBorder,
    numberOfRows,
    numberOfTablets,
    orientations,
    palette,
    patternDesign,
    patternType,
    rightBorder,
    tabletGuides,
    threading,
  };
}

export const hasPatternChartChanged = (pattern, chartSource) =>
  !EJSON.equals(getPatternChartSource(pattern), chartSource);

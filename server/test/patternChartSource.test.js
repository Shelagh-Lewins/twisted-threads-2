import { assert } from 'chai';
import {
  getPatternChartSource,
  hasPatternChartChanged,
} from '../../imports/modules/patternChartSource';

describe('pattern chart source', () => {
  const pattern = {
    _id: 'pattern-a',
    name: 'Pattern A',
    layoutRevision: 3,
    patternDesign: { weavingInstructions: [[1]] },
    threading: [[0]],
    palette: ['#000000'],
    orientations: ['S'],
    leftBorder: { numberOfTablets: 1, threading: [[0]] },
  };
  const chartSource = getPatternChartSource(pattern);

  it('reuses the chart for identical inputs and changes to the pattern name', () => {
    const updated = { ...structuredClone(pattern), name: 'Renamed pattern' };
    assert.isFalse(hasPatternChartChanged(updated, chartSource));
  });

  it('detects a cell edit at the same layout revision', () => {
    const updated = {
      ...pattern,
      patternDesign: { weavingInstructions: [[2]] },
    };
    assert.isTrue(hasPatternChartChanged(updated, chartSource));
  });

  it('detects changes to other chart inputs', () => {
    for (const changes of [
      { layoutRevision: 4 },
      { palette: ['#ffffff'] },
      { orientations: ['Z'] },
      { threading: [[1]] },
      { leftBorder: { ...pattern.leftBorder, threading: [[1]] } },
      { leftBorder: undefined },
    ]) {
      assert.isTrue(
        hasPatternChartChanged({ ...pattern, ...changes }, chartSource),
      );
    }
  });
});

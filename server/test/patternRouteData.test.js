import { assert } from 'chai';
import getPatternRouteData from '../../imports/modules/patternRouteData.js';

describe('pattern route data', () => {
  const summary = { _id: 'pattern-a', name: 'Example' };
  const detail = { ...summary, patternDesign: {}, threading: [[0]] };

  it('stays pending when returning to a pattern outside the local cache', () => {
    assert.deepEqual(getPatternRouteData(false, undefined), {
      hasPatternLoadError: false,
      isPatternLoading: true,
      pattern: undefined,
    });
  });

  it('keeps cached documents hidden until the detail subscription is ready', () => {
    for (const pattern of [summary, detail]) {
      assert.deepEqual(getPatternRouteData(false, pattern), {
        hasPatternLoadError: false,
        isPatternLoading: true,
        pattern: undefined,
      });
    }
  });

  it('shows an unavailable state if a ready subscription has no full pattern', () => {
    for (const pattern of [
      undefined,
      summary,
      { ...detail, threading: undefined },
    ]) {
      assert.deepEqual(getPatternRouteData(true, pattern), {
        hasPatternLoadError: false,
        isPatternLoading: false,
        pattern: undefined,
      });
    }
  });

  it('exposes full pattern details when the subscription is ready', () => {
    const result = getPatternRouteData(true, detail);
    assert.isFalse(result.isPatternLoading);
    assert.strictEqual(result.pattern, detail);
  });

  it('keeps cached detail hidden after failure and allows a fresh attempt', () => {
    assert.deepEqual(getPatternRouteData(false, detail, true), {
      hasPatternLoadError: true,
      isPatternLoading: false,
      pattern: undefined,
    });
    assert.isTrue(getPatternRouteData(false, detail).isPatternLoading);
    assert.strictEqual(getPatternRouteData(true, detail).pattern, detail);
  });
});

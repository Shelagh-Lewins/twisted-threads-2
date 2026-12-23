var PatternSearchFeatures;

function containsValue(value, expectedValue) {
  if (Array.isArray(value)) {
    return value.some((item) => containsValue(item, expectedValue));
  }

  return value === expectedValue;
}

function containsIdleInstruction(value) {
  if (Array.isArray(value)) {
    return value.some(containsIdleInstruction);
  }

  if (value && typeof value === 'object') {
    if (value.numberOfTurns === 0) {
      return true;
    }

    return Object.keys(value).some((key) =>
      containsIdleInstruction(value[key]),
    );
  }

  return false;
}

function getPatternSearchFeatures(pattern) {
  return {
    hasMissedHole: [
      pattern.threading,
      pattern.leftBorder && pattern.leftBorder.threading,
      pattern.rightBorder && pattern.rightBorder.threading,
    ].some((threading) => containsValue(threading, -1)),
    hasIdlePicks: [
      pattern.patternDesign && pattern.patternDesign.weavingInstructions,
      pattern.leftBorder && pattern.leftBorder.weavingInstructions,
      pattern.rightBorder && pattern.rightBorder.weavingInstructions,
    ].some(containsIdleInstruction),
  };
}

PatternSearchFeatures = {
  getPatternSearchFeatures,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PatternSearchFeatures;
}

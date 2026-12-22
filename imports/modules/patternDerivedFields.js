var PatternDerivedFields;

var PATTERN_DERIVED_SOURCE_FIELDS = [
  'threading',
  'palette',
  'patternDesign',
  'leftBorder',
  'rightBorder',
];

function getPatternDerivedSourceSelector(pattern, extraFields = []) {
  var selector = {};

  [...PATTERN_DERIVED_SOURCE_FIELDS, ...extraFields].forEach((field) => {
    selector[field] = Object.prototype.hasOwnProperty.call(pattern, field)
      ? pattern[field]
      : { $exists: false };
  });

  return selector;
}

function getPatternDerivedFields(pattern) {
  var threadColorCounts;
  var patternSearchFeatures;

  if (typeof module !== 'undefined' && module.exports) {
    threadColorCounts = require('./threadColorCounts');
    patternSearchFeatures = require('./patternSearchFeatures');
  } else {
    threadColorCounts = ThreadColorCounts;
    patternSearchFeatures = PatternSearchFeatures;
  }

  return {
    threadColorCount: threadColorCounts.getPatternThreadColorCount(pattern),
    ...patternSearchFeatures.getPatternSearchFeatures(pattern),
  };
}

PatternDerivedFields = {
  getPatternDerivedFields,
  getPatternDerivedSourceSelector,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PatternDerivedFields;
}

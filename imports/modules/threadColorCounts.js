var ThreadColorCounts;

function flattenThreading(threading, flattened) {
  if (Array.isArray(threading)) {
    threading.forEach((value) => flattenThreading(value, flattened));
  } else {
    flattened.push(threading);
  }
}

function normalizeHexColor(color, paletteIndex) {
  if (typeof color !== 'string') {
    throw new Error(
      'Pattern references invalid palette color at index ' + paletteIndex,
    );
  }

  var normalized = color.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(normalized)) {
    normalized =
      '#' +
      normalized[1] +
      normalized[1] +
      normalized[2] +
      normalized[2] +
      normalized[3] +
      normalized[3];
  }

  if (!/^#[0-9a-f]{6}$/.test(normalized)) {
    throw new Error(
      'Pattern references invalid palette color at index ' + paletteIndex,
    );
  }

  return normalized;
}

function countThreadReferencesByPaletteIndex(threading) {
  var flattened = [];
  var counts = {};
  flattenThreading(threading, flattened);

  flattened.forEach((colorIndex) => {
    counts[colorIndex] = (counts[colorIndex] || 0) + 1;
  });

  return counts;
}

function getPatternThreadColorCount(pattern) {
  var threadCounts = countThreadReferencesByPaletteIndex([
    pattern.threading || [],
    (pattern.leftBorder && pattern.leftBorder.threading) || [],
    (pattern.rightBorder && pattern.rightBorder.threading) || [],
  ]);
  var distinctColors = {};

  Object.keys(threadCounts).forEach((index) => {
    var paletteIndex = Number(index);
    if (!Number.isInteger(paletteIndex) || paletteIndex < 0) {
      return;
    }

    var color = pattern.palette && pattern.palette[paletteIndex];
    distinctColors[normalizeHexColor(color, paletteIndex)] = true;
  });

  return Object.keys(distinctColors).length;
}

ThreadColorCounts = {
  countThreadReferencesByPaletteIndex,
  getPatternThreadColorCount,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ThreadColorCounts;
}

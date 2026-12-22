var ThreadColorCounts;

function flattenThreading(threading, flattened) {
  if (Array.isArray(threading)) {
    threading.forEach((value) => flattenThreading(value, flattened));
  } else {
    flattened.push(threading);
  }
}

function normalizeHexColor(color) {
  if (typeof color !== 'string') {
    return '#000000';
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
    return '#000000';
  }

  return normalized;
}

function describePaletteColor(color) {
  if (typeof color === 'undefined') {
    return 'missing';
  }

  if (typeof color === 'string') {
    return JSON.stringify(color);
  }

  return JSON.stringify(color) || String(color);
}

function isValidHexColor(color) {
  return (
    typeof color === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)
  );
}

function normalizePaletteWithReport(palette) {
  if (!Array.isArray(palette)) {
    return { palette: [], repairs: [] };
  }

  var repairs = [];
  var normalizedPalette = Array.from(palette, (color, index) => {
    var normalized = normalizeHexColor(color);
    if (!isValidHexColor(typeof color === 'string' ? color.trim() : color)) {
      repairs.push({
        index,
        originalValue: describePaletteColor(color),
        replacement: '#000000',
      });
    }

    return normalized;
  });

  return { palette: normalizedPalette, repairs };
}

function normalizePalette(palette) {
  return normalizePaletteWithReport(palette).palette;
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

function getThreadColorSummaryByPaletteIndex(threadCounts, palette) {
  var threadCountsByHex = {};
  Object.keys(threadCounts).forEach((index) => {
    var paletteIndex = Number(index);
    if (!Number.isInteger(paletteIndex) || paletteIndex < 0) {
      return;
    }

    var color = normalizeHexColor(palette && palette[paletteIndex]);
    threadCountsByHex[color] =
      (threadCountsByHex[color] || 0) + threadCounts[index];
  });

  return Object.keys(threadCountsByHex).map((hex) => ({
    hex,
    threadCount: threadCountsByHex[hex],
  }));
}

function getPatternThreadColorSummary(pattern) {
  var threadCounts = countThreadReferencesByPaletteIndex([
    pattern.threading || [],
    (pattern.leftBorder && pattern.leftBorder.threading) || [],
    (pattern.rightBorder && pattern.rightBorder.threading) || [],
  ]);

  return getThreadColorSummaryByPaletteIndex(threadCounts, pattern.palette);
}

function getPatternThreadColorCount(pattern) {
  return getPatternThreadColorSummary(pattern).length;
}

ThreadColorCounts = {
  countThreadReferencesByPaletteIndex,
  getPatternThreadColorCount,
  getPatternThreadColorSummary,
  getThreadColorSummaryByPaletteIndex,
  isValidHexColor,
  normalizePalette,
  normalizePaletteWithReport,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ThreadColorCounts;
}

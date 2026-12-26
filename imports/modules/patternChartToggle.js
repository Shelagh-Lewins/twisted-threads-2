// Individual and border editors flip the rest of a tablet's directions.
function directionsFromRow(chart, row, tablet, byTablet, numberOfRows) {
  if (!Array.isArray(chart)) return [];

  if (byTablet) {
    const tabletChart = chart[tablet];
    return Array.isArray(tabletChart)
      ? tabletChart.slice(row, numberOfRows).map((cell) => cell?.direction)
      : [];
  }

  return chart
    .slice(row, numberOfRows)
    .map((cells) => cells?.[tablet]?.direction);
}

// Read the current values from the saved chart or the optimistic editor chart.
export function getChartToggleValues(pattern, data, { editor = false } = {}) {
  const { patternDesign } = pattern;
  const { row, tablet, rowIndex, tabletIndex, side, twillChart } = data;
  switch (data.type) {
    case 'editWeavingCellDirection':
      return (
        directionsFromRow(
          editor
            ? pattern.weavingInstructionsByTablet
            : patternDesign?.weavingInstructions,
          row,
          tablet,
          editor,
          pattern.numberOfRows,
        ) ?? []
      );
    case 'editBorderWeavingCell': {
      const border = side === 'left' ? pattern.leftBorder : pattern.rightBorder;
      return (
        directionsFromRow(
          editor
            ? border?.weavingInstructionsByTablet
            : border?.weavingInstructions,
          row,
          tablet,
          editor,
          pattern.numberOfRows,
        ) ?? []
      );
    }
    case 'editWeavingRowDirection':
      return [patternDesign?.weavingInstructions?.[row]];
    case 'editFreehandCellDirection':
      return [patternDesign?.freehandChart?.[row]?.[tablet]?.direction];
    case 'editDoubleFacedChart':
      return [
        patternDesign?.doubleFacedPatternChart?.[rowIndex]?.[tabletIndex],
      ];
    case 'editTwillChart':
      return [patternDesign?.[twillChart]?.[rowIndex]?.[tabletIndex]];
    default:
      return undefined;
  }
}

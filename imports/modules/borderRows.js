import { DEFAULT_DIRECTION, DEFAULT_NUMBER_OF_TURNS } from './parameters';

// Border weaving rows must stay in step with the main pattern's rows.
// The server and the optimistic client update both use these helpers.
export const insertBorderRows = (border, insertNRows, insertRowsAt) => {
  const newRows = Array.from({ length: insertNRows }, () =>
    Array.from({ length: border.numberOfTablets }, () => ({
      direction: DEFAULT_DIRECTION,
      numberOfTurns: DEFAULT_NUMBER_OF_TURNS,
    })),
  );
  const weavingInstructions = [...border.weavingInstructions];
  weavingInstructions.splice(insertRowsAt, 0, ...newRows);

  return weavingInstructions;
};

export const removeBorderRows = (border, removeNRows, removeRowsAt) =>
  border.weavingInstructions.filter(
    (_row, index) => index < removeRowsAt || index >= removeRowsAt + removeNRows,
  );

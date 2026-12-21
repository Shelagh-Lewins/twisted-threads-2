export function getPatternCountQueryKey({
  searchTerm,
  patternCountUserId,
  filterHasIdlePicks,
  filterHasMissedHole,
  filterIsTwistNeutral,
  filterHoles,
  filterMaxColors,
  filterMaxTablets,
  filterMinColors,
  filterMinTablets,
  filterPatternTypes,
  filterWillRepeat,
}) {
  return JSON.stringify([
    searchTerm,
    patternCountUserId,
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
  ]);
}

export function isPatternCountCurrent(patternState, query) {
  return (
    patternState.patternCountRequestId ===
      patternState.patternCountResultRequestId &&
    patternState.patternCountQueryKey === getPatternCountQueryKey(query)
  );
}

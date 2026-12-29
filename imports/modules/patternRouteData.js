// List publications can leave a summary for this ID in MiniMongo.
export const hasPatternDetail = (pattern) =>
  Boolean(pattern?.patternDesign && Array.isArray(pattern.threading));

export default function getPatternRouteData(
  subscriptionReady,
  pattern,
  failed = false,
) {
  return {
    hasPatternLoadError: failed,
    isPatternLoading: !failed && !subscriptionReady,
    pattern:
      !failed && subscriptionReady && hasPatternDetail(pattern)
        ? pattern
        : undefined,
  };
}

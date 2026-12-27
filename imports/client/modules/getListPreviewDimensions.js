const getListPreviewDimensions = (width) => {
  const styles = getComputedStyle(document.documentElement);
  const summaryWidth = parseInt(
    styles.getPropertyValue('--pattern-summary-preview-width'),
    10,
  );
  const summaryMarginRight = parseInt(
    styles.getPropertyValue('--pattern-summary-preview-margin'),
    10,
  );
  const listPreviewPadding = parseInt(
    styles.getPropertyValue('--pattern-list-preview-padding'),
    10,
  );
  const widthPerSummary = summaryWidth + summaryMarginRight;
  const paddingX = 2 * listPreviewPadding;
  const numberToShow = Math.floor((width - paddingX) / widthPerSummary);
  const divWidth = numberToShow * widthPerSummary + paddingX;

  return { divWidth, numberToShow };
};

export default getListPreviewDimensions;

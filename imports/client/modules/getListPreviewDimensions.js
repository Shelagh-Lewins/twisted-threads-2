const getListPreviewDimensions = (width) => {
  if (!Number.isFinite(width) || width <= 0) {
    return { divWidth: undefined, numberToShow: 1 };
  }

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
  if (
    !Number.isFinite(widthPerSummary) ||
    widthPerSummary <= 0 ||
    !Number.isFinite(paddingX)
  ) {
    return { divWidth: width, numberToShow: 1 };
  }

  const numberToShow = Math.max(
    1,
    Math.floor((width - paddingX) / widthPerSummary),
  );
  const divWidth = Math.min(width, numberToShow * widthPerSummary + paddingX);

  return { divWidth, numberToShow };
};

export default getListPreviewDimensions;

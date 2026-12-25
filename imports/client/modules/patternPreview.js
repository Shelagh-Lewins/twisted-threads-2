// Partial store for PatternPreviews collection in database e.g. actions to call a method to save a pattern preview

import * as svg from 'save-svg-as-png';
import {
  PREVIEW_HEIGHT,
  PREVIEW_SCALE,
  PREVIEW_WIDTH,
} from '../../modules/parameters';

// ///////////////////////////
// Action that call Meteor methods; these do not change the Store but are located here in order to keep server interactions away from UI

// used for create new and edit. Simply overwrite the data

function loadPreviewImage(uri) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error('Unable to load the pattern preview image'));
    image.src = uri;
  });
}

async function resizeAndRotatePreview(uri) {
  const image = await loadPreviewImage(uri);
  const scale = Math.min(
    (PREVIEW_HEIGHT * PREVIEW_SCALE) / image.naturalWidth,
    (PREVIEW_WIDTH * PREVIEW_SCALE) / image.naturalHeight,
  );
  const scaledWidth = Math.round(image.naturalWidth * scale);
  const scaledHeight = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = scaledHeight;
  canvas.height = scaledWidth;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Unable to create a canvas context for the preview');
  }

  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.PI / 2);
  context.drawImage(
    image,
    -scaledWidth / 2,
    -scaledHeight / 2,
    scaledWidth,
    scaledHeight,
  );

  return canvas.toDataURL('image/png');
}

export function savePatternPreview({ _id, elm }) {
  return () =>
    svg
      .svgAsPngUri(elm)
      .then(async (uri) => {
        const resizedUri = await resizeAndRotatePreview(uri);
        Meteor.call('patternPreview.save', { _id, uri: resizedUri });
      })
      .catch((error) => {
        console.error('Unable to process pattern preview image:', error);
      });
}

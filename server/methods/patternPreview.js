import { check } from 'meteor/check';
import { nonEmptyStringCheck } from '../../imports/server/modules/utils';
import { PatternPreviews, Patterns } from '../../imports/modules/collection';
import {
  PREVIEW_HEIGHT,
  PREVIEW_SCALE,
  PREVIEW_WIDTH,
} from '../../imports/modules/parameters';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import {
  completePermanentS3ObjectUpload,
  deletePermanentS3Object,
  keepPermanentS3ObjectLeaseAlive,
  registerPermanentS3Object,
} from '../modules/patternS3ObjectCleanup';
import s3Client, { S3_REGION } from '../modules/s3Client';

const { imageSize } = require('image-size');
const sharp = require('sharp');
const getRandomValues = require('get-random-values');
const PREVIEW_DATA_URI_PREFIX = 'data:image/png;base64,';
// Canvas output at the configured maximum preview dimensions is well below this limit.
const MAX_PREVIEW_DATA_URI_LENGTH = 2 * 1024 * 1024;
const MAX_PREVIEW_PIXELS =
  Math.floor(PREVIEW_WIDTH * PREVIEW_SCALE * 1.1) *
  Math.floor(PREVIEW_HEIGHT * PREVIEW_SCALE * 1.1);

Meteor.methods({
  'patternPreview.save': async function ({ _id, uri }) {
    check(_id, String);
    check(uri, String);
    this.unblock();

    const pattern = await Patterns.findOneAsync({ _id });

    if (!Meteor.userId()) {
      throw new Meteor.Error(
        'save-preview-not-logged-in',
        'Unable to save preview because the user is not logged in',
      );
    }

    if (!pattern) {
      throw new Meteor.Error(
        'save-preview-not-found',
        'Unable to save preview because the pattern was not found',
      );
    }

    const { createdBy } = pattern;

    const userRoles = await Roles.getRolesForUserAsync(Meteor.userId());
    if (createdBy !== Meteor.userId() && !userRoles.includes('serviceUser')) {
      throw new Meteor.Error(
        'save-preview-not-created-by-user',
        'Unable to save preview because pattern was not created by the current logged in user',
      );
    }

    if (
      !uri.startsWith(PREVIEW_DATA_URI_PREFIX) ||
      uri.length <= PREVIEW_DATA_URI_PREFIX.length ||
      uri.length > MAX_PREVIEW_DATA_URI_LENGTH
    ) {
      throw new Meteor.Error(
        'save-preview-error',
        'Unable to save pattern preview because image size or format is invalid',
      );
    }

    const base64Image = uri.slice(PREVIEW_DATA_URI_PREFIX.length);
    const imageBuffer = Buffer.from(base64Image, 'base64');

    let dimensions;
    try {
      dimensions = imageSize(imageBuffer);
    } catch (error) {
      console.warn('Unable to read pattern preview PNG dimensions:', error);
      throw new Meteor.Error(
        'save-preview-error',
        'Unable to save pattern preview because the PNG is invalid',
        error.message,
      );
    }

    const imageIsOK =
      dimensions.type === 'png' &&
      dimensions.width > 0 &&
      dimensions.height > 0 &&
      dimensions.width <= PREVIEW_WIDTH * PREVIEW_SCALE * 1.1 &&
      dimensions.height <= PREVIEW_HEIGHT * PREVIEW_SCALE * 1.1;

    if (!imageIsOK) {
      throw new Meteor.Error(
        'save-preview-error',
        'Unable to save pattern preview because image size or format is invalid',
      );
    }

    try {
      await sharp(imageBuffer, {
        failOn: 'warning',
        limitInputPixels: MAX_PREVIEW_PIXELS,
      }).stats();
    } catch (error) {
      console.warn('Unable to decode pattern preview PNG:', error);
      throw new Meteor.Error(
        'save-preview-error',
        'Unable to save pattern preview because the PNG is invalid',
        error.message,
      );
    }

    try {
      const patternPreview = await PatternPreviews.findOneAsync({
        patternId: _id,
      });

      // check if the patternPreview has already been saved to AWS
      // if so we are updating and do not create a new key
      let key = patternPreview?.key;
      const noExistingKey = !key;

      if (!key) {
        const urlObfuscator = getRandomValues(new Uint8Array(8)).join(''); // pattern previews are in AWS and cannot be restricted to the logged in user
        // adding a long string to the URL makes it hard for anybody to guess and view private pattern preview URLs
        key = `patternPreviews/${createdBy}/${_id}-${urlObfuscator}-preview.png`;
      }

      // namespacing pattern previews allows us to identify patterns with pattern images
      const params = {
        Bucket: process.env.AWS_BUCKET,
        Key: key,
        Body: imageBuffer,
        ContentType: 'image/png',
        ACL: 'public-read',
        CacheControl: 'no-cache',
      };

      let cleanupRegistered = false;
      let cleanupLease;
      let uploadAttempted = false;
      let s3UploadCompleted = false;
      let previewRecordPersisted = false;
      let savedPreviewId;
      try {
        if (noExistingKey) {
          await registerPermanentS3Object(params.Bucket, key);
          cleanupRegistered = true;
          cleanupLease = keepPermanentS3ObjectLeaseAlive(
            params.Bucket,
            key,
          );
        }

        uploadAttempted = true;
        await s3Client.send(new PutObjectCommand(params));
        s3UploadCompleted = true;
        const encodedKey = key
          .split('/')
          .map((part) => encodeURIComponent(part))
          .join('/');
        const location = `https://${params.Bucket}.s3.${S3_REGION}.amazonaws.com/${encodedKey}`;

        if (cleanupRegistered) {
          await cleanupLease.renew();
        }

        if (!patternPreview) {
          // create new
          savedPreviewId = await PatternPreviews.insertAsync({
            patternId: _id,
            url: location,
            key, // relative path to file from bucket address
          });
          previewRecordPersisted = true;
          await cleanupLease.renew();
          await completePermanentS3ObjectUpload(params.Bucket, key);
          return savedPreviewId;
        }

        if (noExistingKey) {
          // migrate from old format where image uri is stored in database
          // This should no longer be necessary but is still here just in case there is any pattern without an s3 key
          const updated = await PatternPreviews.updateAsync(
            { _id: patternPreview._id },
            { $set: { url: location, key }, $unset: { uri: '' } },
          );
          if (updated !== 1) {
            throw new Error('Pattern preview was removed while being saved');
          }
          previewRecordPersisted = true;
          await cleanupLease.renew();
          await completePermanentS3ObjectUpload(params.Bucket, key);
          return updated;
        }

        // ensure the URL is correct
        // This is most useful when editing patterns in Test that were created on Live
        // i.e. Live database has been imported to Localhost or Test
        // and bucket name is different
        // but should also cover for any future change in AWS urls
        // key is fixed so image location within AWS is consistent
        // note you may need to refresh the page to see the new URL
        const updated = await PatternPreviews.updateAsync(
          { _id: patternPreview._id },
          { $set: { url: location } },
        );
        if (updated === 0) {
          const previewStillExists = await PatternPreviews.findOneAsync(
            { _id: patternPreview._id },
            { fields: { _id: 1 } },
          );
          if (!previewStillExists) {
            throw new Error('Pattern preview was removed while being saved');
          }
        }
        return updated;
      } catch (error) {
        if (cleanupRegistered && previewRecordPersisted) {
          try {
            if (patternPreview) {
              const set = {};
              const unset = {};
              ['url', 'key', 'uri'].forEach((field) => {
                if (Object.prototype.hasOwnProperty.call(patternPreview, field)) {
                  set[field] = patternPreview[field];
                } else {
                  unset[field] = '';
                }
              });
              const modifier = {};
              if (Object.keys(set).length) {
                modifier.$set = set;
              }
              if (Object.keys(unset).length) {
                modifier.$unset = unset;
              }
              await PatternPreviews.updateAsync(
                { _id: patternPreview._id },
                modifier,
              );
            } else {
              await PatternPreviews.removeAsync({ _id: savedPreviewId });
            }
          } catch (rollbackError) {
            console.error(
              `Unable to roll back pattern preview ${key} after losing its S3 upload lease:`,
              rollbackError,
            );
          }
        }
        if (cleanupRegistered || uploadAttempted) {
          try {
            await deletePermanentS3Object(params.Bucket, key);
          } catch (cleanupError) {
            console.error(
              `Unable to schedule cleanup for pattern preview object ${key}:`,
              cleanupError,
            );
          }
        }
        const failureMessage = !uploadAttempted
          ? 'Unable to prepare pattern preview upload'
          : s3UploadCompleted
            ? 'Unable to save pattern preview record'
            : 'Unable to save pattern preview because the S3 upload failed';
        throw new Meteor.Error(
          'save-preview-error',
          failureMessage,
          error,
        );
      } finally {
        cleanupLease?.stop();
      }
    } catch (err) {
      if (err instanceof Meteor.Error) {
        throw err;
      }
      throw new Meteor.Error('save-preview-error', err);
    }
  },
  'patternPreview.remove': async function ({ _id }) {
    // remove an uploaded pattern preview from AWS and the database
    check(_id, nonEmptyStringCheck);

    if (!Meteor.userId()) {
      throw new Meteor.Error(
        'remove-pattern-preview-not-logged-in',
        'Unable to remove pattern preview because the user is not logged in',
      );
    }

    const patternPreview = await PatternPreviews.findOneAsync({ _id });

    if (!patternPreview) {
      throw new Meteor.Error(
        'remove-pattern-preview-not-found',
        'Unable to remove pattern preview because the pattern preview was not found',
      );
    }

    const { key } = patternPreview;

    const pattern = await Patterns.findOneAsync({
      _id: patternPreview.patternId,
    });

    if (!pattern) {
      throw new Meteor.Error(
        'remove-pattern-preview-not-found',
        'Unable to remove pattern preview because the pattern was not found',
      );
    }

    if (pattern.createdBy !== Meteor.userId()) {
      throw new Meteor.Error(
        'remove-pattern-preview-not-created-by-user',
        'Unable to remove pattern preview because the pattern was not created by the current logged in user',
      );
    }

    if (key) {
      const params = {
        Bucket: process.env.AWS_BUCKET,
        Key: patternPreview.key,
      };

      await registerPermanentS3Object(params.Bucket, params.Key);
      await PatternPreviews.removeAsync({ _id });
      void deletePermanentS3Object(params.Bucket, params.Key, {
        alreadyUnreferenced: true,
      }).catch((error) => {
        console.error(
          `Unable to schedule cleanup for pattern preview object ${params.Key}:`,
          error,
        );
      });
    } else {
      await PatternPreviews.removeAsync({ _id });
    }
  },
});

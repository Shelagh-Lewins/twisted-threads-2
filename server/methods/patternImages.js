import { check } from 'meteor/check';
import {
  insertPatternImageWithReservedSlot,
  releasePatternImageSlotForImage,
} from '../modules/patternImageUploadReservations';
import {
  completePermanentS3ObjectUpload,
  deletePermanentS3Object,
  keepPermanentS3ObjectLeaseAlive,
  registerPermanentS3Object,
} from '../modules/patternS3ObjectCleanup';
import {
  checkUserCanAddPatternImage,
  nonEmptyStringCheck,
} from '../../imports/server/modules/utils';
import { PatternImages, Patterns } from '../../imports/modules/collection';
import updateActionsLog from '../../imports/server/modules/actionsLog';
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import s3Client, { S3_REGION } from '../modules/s3Client';

const moment = require('moment');
const { randomBytes } = require('crypto');
const { imageSize } = require('image-size');
const sharp = require('sharp');

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const IMAGE_FORMATS = {
  gif: { contentType: 'image/gif', extension: 'gif', sharpFormat: 'gif' },
  jpg: { contentType: 'image/jpeg', extension: 'jpg', sharpFormat: 'jpeg' },
  png: { contentType: 'image/png', extension: 'png', sharpFormat: 'png' },
};

async function deleteS3Object(bucket, key) {
  try {
    await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    console.error(
      `Unable to remove pattern image object ${key} from S3:`,
      error,
    );
  }
}

function getS3ObjectUrl(urlObj, bucket, region, key) {
  const pathStyleHosts = [
    `s3.${region}.amazonaws.com`,
    `s3-${region}.amazonaws.com`,
  ];
  const keySegments = key.split('/');
  const pathSegments = pathStyleHosts.includes(urlObj.hostname)
    ? [bucket, ...keySegments]
    : keySegments;

  return `${urlObj.origin}/${pathSegments.map(encodeURIComponent).join('/')}`;
}

async function validateImage(buffer, contentType) {
  const dimensions = imageSize(buffer);
  const format = IMAGE_FORMATS[dimensions.type];

  if (
    !format ||
    format.contentType !== contentType ||
    dimensions.width * dimensions.height > MAX_IMAGE_PIXELS
  ) {
    throw new Error('Image format or dimensions are not allowed');
  }

  const decoder = sharp(buffer, {
    animated: true,
    failOn: 'warning',
    limitInputPixels: MAX_IMAGE_PIXELS,
  });
  const metadata = await decoder.metadata();
  const pages = metadata.pages || 1;

  if (
    metadata.format !== format.sharpFormat ||
    dimensions.width * dimensions.height * pages > MAX_IMAGE_PIXELS
  ) {
    throw new Error('Image format or dimensions are not allowed');
  }

  await decoder.stats();
  return dimensions;
}

Meteor.methods({
  'patternImages.getPresignedPost': async function ({
    patternId,
    fileName,
    fileType,
  }) {
    // Generate a presigned POST URL for direct S3 upload
    check(patternId, nonEmptyStringCheck);
    check(fileName, nonEmptyStringCheck);
    check(fileType, nonEmptyStringCheck);

    // Check user is logged in
    if (!this.userId) {
      throw new Meteor.Error(
        'add-pattern-image-not-logged-in',
        'Unable to upload file because the user is not logged in',
      );
    }

    // Check email verification before other authorization checks
    const user = await Meteor.users.findOneAsync(
      { _id: this.userId },
      { fields: { emails: 1 } },
    );
    if (!user || !user.emails || !user.emails[0] || !user.emails[0].verified) {
      throw new Meteor.Error(
        'upload-file-not-verified',
        'Unable to upload file because the user email is not verified',
      );
    }

    // Check full authorization (pattern ownership, image limits, etc.)
    const { error } = await checkUserCanAddPatternImage(patternId, this.userId);

    if (error) {
      throw error;
    }

    // Validate file type
    const imageFormat = Object.values(IMAGE_FORMATS).find(
      ({ contentType: allowedContentType }) =>
        allowedContentType === fileType,
    );
    if (!imageFormat) {
      throw new Meteor.Error(
        'invalid-file-type',
        'Only PNG, JPEG, and GIF images are allowed',
      );
    }

    // Stage each upload under a unique, user-scoped key.
    const name = fileName
      .split(/[\\/]/)
      .pop()
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 30);
    const safeName = name || 'image';
    const uploadId = randomBytes(16).toString('hex');
    const key = `.staging/${this.userId}/${safeName}-${uploadId}.${imageFormat.extension}`;

    // Create presigned POST
    const bucket = process.env.AWS_BUCKET;

    const params = {
      Bucket: bucket,
      Key: key,
      Fields: {
        key,
        acl: 'public-read',
        'Content-Type': fileType,
      },
      Conditions: [
        ['content-length-range', 0, MAX_IMAGE_SIZE], // 2MB max
        { acl: 'public-read' },
        { 'Content-Type': fileType },
      ],
      Expires: 60, // URL expires in 60 seconds
    };

    try {
      const data = await createPresignedPost(s3Client, params);
      const downloadUrl = `${data.url.replace(/\/+$/, '')}/${key}`;

      return {
        url: data.url,
        fields: data.fields,
        key,
        downloadUrl,
      };
    } catch (error) {
      console.error('Error creating presigned POST:', error);
      throw new Meteor.Error(
        'presigned-post-error',
        'Failed to generate upload URL',
      );
    }
  },
  'patternImages.add': async function ({ _id, downloadUrl }) {
    // Validate the staged upload before storing it under a permanent key.
    check(_id, nonEmptyStringCheck);
    check(downloadUrl, nonEmptyStringCheck);
    this.unblock();

    const { error } = await checkUserCanAddPatternImage(_id, this.userId);

    if (error) {
      throw error;
    }

    // Count the upload attempt before downloading and decoding the image.
    await updateActionsLog('imageUploaded');

    // Parse and validate the download URL to extract the key
    const bucket = process.env.AWS_BUCKET;
    const region = S3_REGION;

    let urlObj;
    try {
      urlObj = new URL(downloadUrl);
    } catch {
      throw new Meteor.Error(
        'invalid-download-url',
        'Download URL is not a valid URL',
      );
    }

    // Validate hostname matches expected S3 patterns
    const expectedHosts = [
      `${bucket}.s3-${region}.amazonaws.com`,
      `s3.${region}.amazonaws.com`,
      `s3-${region}.amazonaws.com`,
      `${bucket}.s3.${region}.amazonaws.com`,
    ];

    if (!expectedHosts.includes(urlObj.hostname)) {
      throw new Meteor.Error(
        'invalid-download-url',
        'Download URL does not match expected S3 bucket hostname',
      );
    }

    // Extract key from pathname
    let key = urlObj.pathname.startsWith('/')
      ? urlObj.pathname.slice(1)
      : urlObj.pathname;

    // For path-style URLs, remove bucket prefix
    if (key.startsWith(`${bucket}/`)) {
      key = key.slice(bucket.length + 1);
    }

    const stagingPrefix = `.staging/${this.userId}/`;
    if (!key.startsWith(stagingPrefix)) {
      throw new Meteor.Error(
        'invalid-key-format',
        'Image key is not a staging key for the current user',
      );
    }

    const stagingFileName = key.slice(stagingPrefix.length);
    if (
      !key.startsWith(stagingPrefix) ||
      !/^[a-zA-Z0-9_-]{1,30}-[a-f0-9]{32}\.(png|jpg|gif)$/.test(
        stagingFileName,
      )
    ) {
      throw new Meteor.Error(
        'invalid-key-format',
        'Image key is not a valid staging key',
      );
    }

    if (
      urlObj.protocol !== 'https:' ||
      urlObj.port ||
      urlObj.username ||
      urlObj.password
    ) {
      throw new Meteor.Error(
        'invalid-download-url',
        'Download URL must use HTTPS without credentials or a custom port',
      );
    }

    // Verify file exists on S3 and check its size
    let fileSize;
    let contentType;
    try {
      const headData = await s3Client.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      );

      fileSize = headData.ContentLength;
      contentType = headData.ContentType;

      if (fileSize > MAX_IMAGE_SIZE) {
        await deleteS3Object(bucket, key);
        throw new Meteor.Error(
          'file-too-large',
          'Uploaded file exceeds 2MB limit',
        );
      }
    } catch (error) {
      if (
        error.name === 'NotFound' ||
        error.code === 'NotFound' ||
        error.$metadata?.httpStatusCode === 404 ||
        error.statusCode === 404
      ) {
        throw new Meteor.Error('file-not-found', 'File was not found on S3');
      }
      // Re-throw Meteor errors (like file-too-large)
      if (error.error) {
        throw error;
      }
      // Log and throw other S3 errors
      console.error('S3 headObject error:', error);
      await deleteS3Object(bucket, key);
      throw new Meteor.Error(
        's3-verification-error',
        'Failed to verify uploaded file',
      );
    }

    let imageBuffer;
    try {
      const response = await fetch(downloadUrl);
      if (!response.ok) {
        throw new Error(
          `Unable to download uploaded image for validation: HTTP ${response.status}`,
        );
      }
      imageBuffer = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      console.error('Unable to download uploaded image for validation:', error);
      await deleteS3Object(bucket, key);
      throw new Meteor.Error(
        'image-download-error',
        'Unable to read the uploaded image for validation',
      );
    }

    let dimensions;
    try {
      if (imageBuffer.length > MAX_IMAGE_SIZE) {
        throw new Error('Uploaded image exceeds the 2MB limit');
      }
      dimensions = await validateImage(imageBuffer, contentType);
    } catch (error) {
      console.warn('Uploaded pattern image failed validation:', error.message);
      await deleteS3Object(bucket, key);
      throw new Meteor.Error(
        'invalid-image-data',
        'Uploaded image must be a valid PNG, JPEG, or GIF no larger than 40 MP',
      );
    }

    const permanentKey =
      `${this.userId}/${randomBytes(16).toString('hex')}.${dimensions.type}`;
    const permanentUrl = getS3ObjectUrl(urlObj, bucket, region, permanentKey);

    try {
      await registerPermanentS3Object(bucket, permanentKey);
    } catch (error) {
      console.error(
        `Unable to register permanent image object ${permanentKey} for cleanup:`,
        error,
      );
      await deleteS3Object(bucket, key);
      throw new Meteor.Error(
        'image-storage-error',
        'Unable to prepare storage for the validated image',
      );
    }

    const cleanupLease = keepPermanentS3ObjectLeaseAlive(
      bucket,
      permanentKey,
    );
    try {
      try {
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: permanentKey,
            Body: imageBuffer,
            ContentType: contentType,
            ACL: 'public-read',
          }),
        );
      } catch (error) {
        console.error('Unable to store validated pattern image in S3:', error);
        try {
          await deletePermanentS3Object(bucket, permanentKey);
        } catch (cleanupError) {
          console.error(
            `Unable to schedule cleanup for pattern image object ${permanentKey}:`,
            cleanupError,
          );
        }
        await deleteS3Object(bucket, key);
        throw new Meteor.Error(
          'image-storage-error',
          'Unable to store the validated image',
        );
      }

      let imageId;
      try {
        const { error, limit } = await checkUserCanAddPatternImage(
          _id,
          this.userId,
          { returnLimit: true },
        );
        if (error) {
          throw error;
        }

        await cleanupLease.renew();
        imageId = await insertPatternImageWithReservedSlot(
          _id,
          limit,
          (quotaSlot) =>
            PatternImages.insertAsync({
              url: permanentUrl,
              key: permanentKey,
              caption: '',
              createdAt: moment().valueOf(), // current time
              createdBy: this.userId,
              patternId: _id,
              height: dimensions.height,
              width: dimensions.width,
              quotaSlot,
            }),
        );
        await cleanupLease.renew();
        await completePermanentS3ObjectUpload(bucket, permanentKey);
      } catch (error) {
        if (imageId) {
          try {
            await PatternImages.removeAsync({ _id: imageId });
          } catch (rollbackError) {
            console.error(
              `Unable to roll back pattern image ${imageId} after losing its S3 upload lease:`,
              rollbackError,
            );
          }
        }
        try {
          await deletePermanentS3Object(bucket, permanentKey);
        } catch (cleanupError) {
          console.error(
            `Unable to schedule cleanup for pattern image object ${permanentKey}:`,
            cleanupError,
          );
        }
        await deleteS3Object(bucket, key);
        throw error;
      }

      await deleteS3Object(bucket, key);
      return imageId;
    } finally {
      cleanupLease.stop();
    }
  },
  'patternImages.remove': async function ({ _id }) {
    // remove an uploaded pattern image from AWS and the database
    check(_id, nonEmptyStringCheck);

    if (!Meteor.userId()) {
      throw new Meteor.Error(
        'remove-pattern-image-not-logged-in',
        'Unable to remove pattern image because the user is not logged in',
      );
    }

    const patternImage = await PatternImages.findOneAsync({ _id });

    if (!patternImage) {
      throw new Meteor.Error(
        'remove-pattern-image-not-found',
        'Unable to remove pattern image because the pattern image was not found',
      );
    }

    const pattern = await Patterns.findOneAsync({
      _id: patternImage.patternId,
    });

    if (!pattern) {
      throw new Meteor.Error(
        'remove-pattern-image-not-found',
        'Unable to remove pattern image because the pattern was not found',
      );
    }

    if (pattern.createdBy !== Meteor.userId()) {
      throw new Meteor.Error(
        'remove-pattern-image-not-created-by-user',
        'Unable to remove pattern image because the pattern was not created by the current logged in user',
      );
    }

    if (Number.isInteger(patternImage.quotaSlot)) {
      await releasePatternImageSlotForImage(
        patternImage.patternId,
        patternImage.quotaSlot,
      );
    }

    const params = {
      Bucket: process.env.AWS_BUCKET,
      Key: patternImage.key,
    };

    await registerPermanentS3Object(params.Bucket, params.Key);
    try {
      await PatternImages.removeAsync({ _id });
    } catch (error) {
      await completePermanentS3ObjectUpload(params.Bucket, params.Key);
      throw error;
    }

    void deletePermanentS3Object(params.Bucket, params.Key, {
      alreadyUnreferenced: true,
    }).catch((error) => {
      console.error(
        `Unable to schedule cleanup for pattern image object ${params.Key}:`,
        error,
      );
    });
  },
  'patternImages.editCaption': async function ({ _id, fieldValue }) {
    check(_id, nonEmptyStringCheck);
    check(fieldValue, String);

    if (!Meteor.userId()) {
      throw new Meteor.Error(
        'edit-pattern-image-not-logged-in',
        'Unable to edit pattern image because the user is not logged in',
      );
    }

    const patternImage = await PatternImages.findOneAsync({ _id });

    if (!patternImage) {
      throw new Meteor.Error(
        'edit-pattern-image-not-found',
        'Unable to edit pattern image because the pattern image was not found',
      );
    }

    const pattern = await Patterns.findOneAsync({
      _id: patternImage.patternId,
    });

    if (!pattern) {
      throw new Meteor.Error(
        'edit-pattern-image-not-found',
        'Unable to edit pattern image because the pattern was not found',
      );
    }

    if (pattern.createdBy !== Meteor.userId()) {
      throw new Meteor.Error(
        'edit-pattern-image-not-created-by-user',
        'Unable to edit pattern image because the pattern was not created by the current logged in user',
      );
    }

    await PatternImages.updateAsync(
      { _id },
      {
        $set: {
          caption: fieldValue,
        },
      },
    );
  },
});

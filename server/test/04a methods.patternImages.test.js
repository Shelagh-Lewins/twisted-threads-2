/* eslint-env mocha */

import { resetDatabase, ensureAllRolesExist } from './00_setup';
import { expect } from 'chai';
import { PatternImages } from '../../imports/modules/collection';
import PatternImageUploadReservations from '../modules/patternImageUploadReservations';
import PatternS3ObjectCleanup, {
  deletePermanentS3Object,
  processPatternS3ObjectCleanupQueue,
  registerPermanentS3Object,
  renewPermanentS3ObjectLease,
} from '../modules/patternS3ObjectCleanup';
import '../methods/patternImages';
import { createPattern, createPatternImage } from './testData';
import { stubUser, unwrapUser, callMethodWithUser } from './mockUser';
import sinon from 'sinon';
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import * as S3PresignedPost from '@aws-sdk/s3-presigned-post';
import s3Client, { S3_REGION } from '../modules/s3Client';

const sharp = require('sharp');
const originalAwsBucket = process.env.AWS_BUCKET;

if (Meteor.isServer) {
  describe('test methods for pattern images', () => {
    let s3SendStub;

    beforeEach(async () => {
      process.env.AWS_BUCKET = process.env.AWS_BUCKET || 'test-bucket';
      await resetDatabase();
      await ensureAllRolesExist();

      // Stub S3 methods used in patternImages methods
      s3SendStub = sinon.stub(s3Client, 'send').callsFake(async (command) => {
        if (command instanceof HeadObjectCommand) {
          return {
            ContentLength: 1024 * 1024, // 1MB file
            ContentType: 'image/png',
          };
        }
        return {};
      });

      sinon
        .stub(S3PresignedPost, 'createPresignedPost')
        .callsFake(async (s3, params) => ({
          url: `https://s3.${S3_REGION}.amazonaws.com/${process.env.AWS_BUCKET}/`,
          fields: {
            key: params.Fields.key,
            acl: 'public-read',
            'Content-Type': params.Fields['Content-Type'],
            bucket: process.env.AWS_BUCKET,
            Policy: 'mock-policy',
            'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
            'X-Amz-Credential': 'mock-credential',
            'X-Amz-Date': '20260104T000000Z',
            'X-Amz-Signature': 'mock-signature',
          },
        }));
    });

    afterEach(async () => {
      if (unwrapUser) unwrapUser();
      sinon.restore();
      if (originalAwsBucket === undefined) {
        delete process.env.AWS_BUCKET;
      } else {
        process.env.AWS_BUCKET = originalAwsBucket;
      }
    });

    describe('patternImages.add method', () => {
      it('cannot add image if not logged in', async () => {
        const owner = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: owner._id,
        });
        unwrapUser(); // Simulate not logged in

        async function expectedError() {
          await Meteor.callAsync('patternImages.add', {
            _id: pattern._id,
            downloadUrl: 'https://example.com/test.jpg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-logged-in',
        );
      });

      it('cannot add image if user is not registered', async () => {
        const owner = await stubUser({ roles: [] }); // No 'registered' role
        const pattern = await createPattern({
          createdBy: owner._id,
        });

        async function expectedError() {
          await callMethodWithUser(owner._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl: 'https://example.com/test.jpg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-logged-in',
        );
      });

      it('cannot add image if pattern not found', async () => {
        const user = await stubUser({ roles: ['registered'] });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.add', {
            _id: 'nonexistentPatternId',
            downloadUrl: 'https://example.com/test.jpg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-found',
        );
      });

      it('cannot add image to pattern created by another user', async () => {
        const owner = await stubUser({
          roles: ['registered'],
          username: 'Owner',
        });
        const pattern = await createPattern({
          createdBy: owner._id,
        });

        const otherUser = await stubUser({
          roles: ['registered'],
          username: 'OtherUser',
          emails: [{ address: 'other@here.com', verified: true }],
          removeExistingUsers: false,
        });

        async function expectedError() {
          await callMethodWithUser(otherUser._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl: 'https://example.com/test.jpg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-created-by-user',
        );
      });

      it('cannot add image if user has reached image limit', async () => {
        const user = await stubUser({ roles: ['registered'] }); // Limit is 0 for registered
        const pattern = await createPattern({
          createdBy: user._id,
        });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl: 'https://example.com/test.jpg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-image-too-many-images',
        );
      });

      it('can add image as verified user', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const imageBytes = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
          'base64',
        );
        const imageArrayBuffer = imageBytes.buffer.slice(
          imageBytes.byteOffset,
          imageBytes.byteOffset + imageBytes.byteLength,
        );
        const fetchStub = sinon.stub(global, 'fetch').resolves({
          ok: true,
          arrayBuffer: async () => imageArrayBuffer,
        });

        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const region = S3_REGION;
        const stagingKey = `.staging/${user._id}/test-${'a'.repeat(32)}.png`;
        const downloadUrl = `https://${bucket}.s3.${region}.amazonaws.com/${stagingKey}`;

        const imageId = await callMethodWithUser(
          user._id,
          'patternImages.add',
          {
            _id: pattern._id,
            downloadUrl,
          },
        );

        expect(imageId).to.exist;
        const newImage = await PatternImages.findOneAsync({ _id: imageId });
        const putCommand = s3SendStub
          .getCalls()
          .find((call) => call.args[0] instanceof PutObjectCommand);
        expect(newImage).to.exist;
        expect(putCommand).to.exist;
        expect(newImage.patternId).to.equal(pattern._id);
        expect(newImage.key).to.equal(putCommand.args[0].input.Key);
        expect(newImage.key).not.to.equal(stagingKey);
        expect(newImage.url).to.equal(
          `https://${bucket}.s3.${region}.amazonaws.com/${newImage.key}`,
        );
        expect(newImage.createdBy).to.exist;
        expect(newImage.width).to.equal(1);
        expect(newImage.height).to.equal(1);
        expect(fetchStub.calledOnceWithExactly(downloadUrl)).to.equal(true);
        expect(
          s3SendStub
            .getCalls()
            .some(
              (call) =>
                call.args[0] instanceof DeleteObjectCommand &&
                call.args[0].input.Key === stagingKey,
            ),
        ).to.equal(true);
      });

      it('enforces the image limit across concurrent uploads', async function () {
        this.timeout(15000);
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        for (let i = 0; i < 4; i += 1) {
          await createPatternImage({
            createdBy: user._id,
            key: `${user._id}/existing-${i}.png`,
            patternId: pattern._id,
            url: `https://example.com/existing-${i}.png`,
          });
        }

        const imageBytes = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
          'base64',
        );
        const imageArrayBuffer = imageBytes.buffer.slice(
          imageBytes.byteOffset,
          imageBytes.byteOffset + imageBytes.byteLength,
        );
        sinon.stub(global, 'fetch').resolves({
          ok: true,
          arrayBuffer: async () => imageArrayBuffer,
        });

        let releaseInsert;
        const insertGate = new Promise((resolve) => {
          releaseInsert = resolve;
        });
        let firstInsertStarted;
        const firstInsertStartedPromise = new Promise((resolve) => {
          firstInsertStarted = resolve;
        });
        const originalInsert = PatternImages.insertAsync.bind(PatternImages);
        const insertStub = sinon
          .stub(PatternImages, 'insertAsync')
          .callsFake(async (image) => {
            if (insertStub.callCount === 1) {
              firstInsertStarted();
              await insertGate;
            }
            return originalInsert(image);
          });

        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const makeDownloadUrl = (suffix) =>
          `https://${bucket}.s3.${S3_REGION}.amazonaws.com/.staging/${user._id}/parallel-${suffix.repeat(32)}.png`;
        const firstUpload = callMethodWithUser(user._id, 'patternImages.add', {
          _id: pattern._id,
          downloadUrl: makeDownloadUrl('a'),
        });

        await firstInsertStartedPromise;

        const secondUpload = callMethodWithUser(user._id, 'patternImages.add', {
          _id: pattern._id,
          downloadUrl: makeDownloadUrl('b'),
        });
        const secondUploadResultPromise = secondUpload.then(
          () => ({ succeeded: true }),
          (error) => ({ error, succeeded: false }),
        );

        let timeoutId;
        try {
          await Promise.race([
            secondUploadResultPromise,
            new Promise((_, reject) => {
              timeoutId = setTimeout(
                () =>
                  reject(
                    new Error(
                      'Second upload did not finish while the first slot was reserved',
                    ),
                  ),
                5000,
              );
            }),
          ]);
          expect(insertStub.calledOnce).to.equal(true);
        } finally {
          clearTimeout(timeoutId);
          releaseInsert();
        }

        await firstUpload;
        const secondUploadResult = await secondUploadResultPromise;
        expect(secondUploadResult.succeeded).to.equal(false);
        expect(secondUploadResult.error.error).to.equal(
          'add-image-too-many-images',
        );
        expect(
          await PatternImageUploadReservations.find({
            patternId: pattern._id,
          }).countAsync(),
        ).to.equal(0);
        expect(
          await PatternImages.find({ patternId: pattern._id }).countAsync(),
        ).to.equal(5);
      });

      it('preserves existing images when a staged upload is invalid', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const existingKey = `${user._id}/existing-image.png`;
        const existingUrl = `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/${existingKey}`;
        const existingImage = await createPatternImage({
          createdBy: user._id,
          height: 100,
          key: existingKey,
          patternId: pattern._id,
          url: existingUrl,
          width: 200,
        });
        const stagingKey = `.staging/${user._id}/invalid-${'b'.repeat(32)}.png`;
        const downloadUrl = `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/${stagingKey}`;
        const imageArrayBuffer = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
          'base64',
        ).subarray(0, 41);
        const imageBuffer = imageArrayBuffer.buffer.slice(
          imageArrayBuffer.byteOffset,
          imageArrayBuffer.byteOffset + imageArrayBuffer.byteLength,
        );
        sinon.stub(global, 'fetch').resolves({
          ok: true,
          arrayBuffer: async () => imageBuffer,
        });

        const expectedError = () =>
          callMethodWithUser(user._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl,
          });
        await expect(expectedError()).to.be.rejectedWith('invalid-image-data');

        const updatedImage = await PatternImages.findOneAsync({
          _id: existingImage._id,
        });
        expect(updatedImage.key).to.equal(existingKey);
        expect(updatedImage.url).to.equal(existingUrl);
        expect(updatedImage.width).to.equal(200);
        expect(updatedImage.height).to.equal(100);
        expect(
          s3SendStub
            .getCalls()
            .some(
              (call) =>
                call.args[0] instanceof DeleteObjectCommand &&
                call.args[0].input.Key === stagingKey,
            ),
        ).to.equal(true);
        expect(
          s3SendStub
            .getCalls()
            .some((call) => call.args[0] instanceof PutObjectCommand),
        ).to.equal(false);
      });

      it('rejects corrupt image content and removes it from S3', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const imageBytes = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
          'base64',
        ).subarray(0, 41);
        const imageArrayBuffer = imageBytes.buffer.slice(
          imageBytes.byteOffset,
          imageBytes.byteOffset + imageBytes.byteLength,
        );
        sinon.stub(console, 'warn');
        sinon.stub(global, 'fetch').resolves({
          ok: true,
          arrayBuffer: async () => imageArrayBuffer,
        });

        const key = `.staging/${user._id}/corrupt-${'c'.repeat(32)}.png`;
        const downloadUrl = `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`;
        const expectedError = () =>
          callMethodWithUser(user._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl,
          });

        await expect(expectedError()).to.be.rejectedWith('invalid-image-data');
        expect(await PatternImages.findOneAsync({ key })).not.to.exist;
        const deleteCall = s3SendStub
          .getCalls()
          .find((call) => call.args[0] instanceof DeleteObjectCommand);
        expect(deleteCall).to.exist;
        expect(deleteCall.args[0].input).to.deep.equal({
          Bucket: process.env.AWS_BUCKET,
          Key: key,
        });
      });

      it('rejects images over the decoded pixel limit', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const imageBytes = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
          'base64',
        );
        imageBytes.writeUInt32BE(40_000_001, 16);
        const imageArrayBuffer = imageBytes.buffer.slice(
          imageBytes.byteOffset,
          imageBytes.byteOffset + imageBytes.byteLength,
        );
        const decodeStub = sinon.stub(sharp.prototype, 'stats');
        sinon.stub(console, 'warn');
        sinon.stub(global, 'fetch').resolves({
          ok: true,
          arrayBuffer: async () => imageArrayBuffer,
        });

        const key = `.staging/${user._id}/oversized-${'d'.repeat(32)}.png`;
        const downloadUrl = `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`;
        const expectedError = () =>
          callMethodWithUser(user._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl,
          });

        await expect(expectedError()).to.be.rejectedWith('invalid-image-data');
        expect(await PatternImages.findOneAsync({ key })).not.to.exist;
        expect(
          s3SendStub
            .getCalls()
            .some(
              (call) =>
                call.args[0] instanceof DeleteObjectCommand &&
                call.args[0].input.Key === key,
            ),
        ).to.equal(true);
        expect(decodeStub.called).to.equal(false);
      });

      it('maps an S3 404 to a missing-image error', async () => {
        s3SendStub.rejects(
          Object.assign(new Error('Not Found'), {
            name: 'NotFound',
            $metadata: { httpStatusCode: 404 },
          }),
        );
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const downloadUrl = `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/.staging/${user._id}/missing-${'e'.repeat(32)}.jpg`;

        const expectedError = () =>
          callMethodWithUser(user._id, 'patternImages.add', {
            _id: pattern._id,
            downloadUrl,
          });
        await expect(expectedError()).to.be.rejectedWith('file-not-found');
      });
    });

    describe('patternImages.remove method', () => {
      it('cannot remove image if not logged in', async () => {
        const owner = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: owner._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: owner._id,
        });
        unwrapUser(); // Simulate not logged in

        async function expectedError() {
          await Meteor.callAsync('patternImages.remove', { _id: image._id });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-image-not-logged-in',
        );
      });

      it('cannot remove image if image not found', async () => {
        const user = await stubUser({ roles: ['registered'] });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.remove', {
            _id: 'nonexistentImageId',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-image-not-found',
        );
      });

      it('cannot remove image from pattern created by another user', async () => {
        const owner = await stubUser({
          roles: ['registered'],
          username: 'Owner',
        });
        const pattern = await createPattern({
          createdBy: owner._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: owner._id,
        });

        const otherUser = await stubUser({
          roles: ['registered'],
          username: 'OtherUser',
          emails: [{ address: 'other@here.com', verified: true }],
          removeExistingUsers: false,
        });

        async function expectedError() {
          await callMethodWithUser(otherUser._id, 'patternImages.remove', {
            _id: image._id,
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-image-not-created-by-user',
        );
      });

      it('can remove own image', async () => {
        const user = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
        });
        const bucket = process.env.AWS_BUCKET;
        const key = image.key;
        let signalCleanupComplete;
        const cleanupComplete = new Promise((resolve) => {
          signalCleanupComplete = resolve;
        });
        const originalRemoveCleanupTask =
          PatternS3ObjectCleanup.removeAsync.bind(PatternS3ObjectCleanup);
        sinon
          .stub(PatternS3ObjectCleanup, 'removeAsync')
          .callsFake(async (selector, ...args) => {
            const result = await originalRemoveCleanupTask(selector, ...args);
            if (selector.bucket === bucket && selector.key === key) {
              signalCleanupComplete();
            }
            return result;
          });

        await callMethodWithUser(user._id, 'patternImages.remove', {
          _id: image._id,
        });
        await cleanupComplete;

        const removedImage = await PatternImages.findOneAsync({
          _id: image._id,
        });
        expect(removedImage).to.not.exist;
        expect(s3SendStub.calledOnce).to.equal(true);
        expect(s3SendStub.firstCall.args[0]).to.be.instanceOf(
          DeleteObjectCommand,
        );
      });

      it('preserves a shared S3 object when removing one image reference', async () => {
        const user = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const key = 'shared-image.png';
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
          key,
        });
        const remainingImage = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
          key,
        });
        const bucket = process.env.AWS_BUCKET;
        let signalCleanupComplete;
        const cleanupComplete = new Promise((resolve) => {
          signalCleanupComplete = resolve;
        });
        const originalRemoveCleanupTask =
          PatternS3ObjectCleanup.removeAsync.bind(PatternS3ObjectCleanup);
        sinon
          .stub(PatternS3ObjectCleanup, 'removeAsync')
          .callsFake(async (selector, ...args) => {
            const result = await originalRemoveCleanupTask(selector, ...args);
            if (selector.bucket === bucket && selector.key === key) {
              signalCleanupComplete();
            }
            return result;
          });

        await callMethodWithUser(user._id, 'patternImages.remove', {
          _id: image._id,
        });
        await cleanupComplete;

        expect(await PatternImages.findOneAsync({ _id: image._id })).to.not
          .exist;
        expect(
          await PatternImages.findOneAsync({ _id: remainingImage._id }),
        ).to.exist;
        expect(
          s3SendStub
            .getCalls()
            .some(([command]) => command instanceof DeleteObjectCommand),
        ).to.equal(false);
        expect(
          await PatternS3ObjectCleanup.findOneAsync({ bucket, key }),
        ).to.not.exist;
      });

      it('clears a stale quota reservation before removing its image', async () => {
        const user = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
          quotaSlot: 2,
        });
        await PatternImageUploadReservations.insertAsync({
          patternId: pattern._id,
          slot: image.quotaSlot,
          expiresAt: new Date(Date.now() + 60_000),
        });

        await callMethodWithUser(user._id, 'patternImages.remove', {
          _id: image._id,
        });

        expect(
          await PatternImageUploadReservations.find({
            patternId: pattern._id,
            slot: image.quotaSlot,
          }).countAsync(),
        ).to.equal(0);
        expect(await PatternImages.findOneAsync({ _id: image._id })).to.not
          .exist;
      });

      it('keeps the image if its quota reservation cannot be cleared', async () => {
        const user = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
          quotaSlot: 2,
        });
        await PatternImageUploadReservations.insertAsync({
          patternId: pattern._id,
          slot: image.quotaSlot,
          expiresAt: new Date(Date.now() + 60_000),
        });
        sinon
          .stub(PatternImageUploadReservations, 'removeAsync')
          .rejects(new Error('reservation cleanup failed'));

        const removeImage = () =>
          callMethodWithUser(user._id, 'patternImages.remove', {
            _id: image._id,
          });
        await expect(removeImage()).to.be.rejected;
        expect(await PatternImages.findOneAsync({ _id: image._id })).to.exist;
      });
    });

    describe('pattern image S3 cleanup', () => {
      it('extends the cleanup lease while an upload remains active', async () => {
        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const key = 'active-upload.png';
        await registerPermanentS3Object(bucket, key);
        await PatternS3ObjectCleanup.updateAsync(
          { bucket, key },
          { $set: { nextAttemptAt: new Date(0) } },
        );

        await renewPermanentS3ObjectLease(bucket, key);
        await processPatternS3ObjectCleanupQueue();

        const task = await PatternS3ObjectCleanup.findOneAsync({ bucket, key });
        expect(task).to.exist;
        expect(task.nextAttemptAt.getTime()).to.be.greaterThan(Date.now());
        expect(s3SendStub.called).to.equal(false);
      });

      it('does not process a fetched cleanup task after its lease is renewed', async () => {
        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const key = 'renewed-upload.png';
        await registerPermanentS3Object(bucket, key);
        await PatternS3ObjectCleanup.updateAsync(
          { bucket, key },
          { $set: { nextAttemptAt: new Date(0) } },
        );

        const originalFind = PatternS3ObjectCleanup.find.bind(
          PatternS3ObjectCleanup,
        );
        sinon
          .stub(PatternS3ObjectCleanup, 'find')
          .callsFake((selector, options) => {
            const cursor = originalFind(selector, options);
            return {
              fetchAsync: async () => {
                const tasks = await cursor.fetchAsync();
                await renewPermanentS3ObjectLease(bucket, key);
                return tasks;
              },
            };
          });
        s3SendStub.resetHistory();

        await processPatternS3ObjectCleanupQueue();

        expect(s3SendStub.called).to.equal(false);
        expect(
          await PatternS3ObjectCleanup.findOneAsync({ bucket, key }),
        ).to.exist;
      });

      it('processes cleanup tasks requested during an active pass', async () => {
        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const firstKey = 'first-orphaned-image.png';
        const secondKey = 'second-orphaned-image.png';
        let releaseFirstDelete;
        let notifyFirstDeleteStarted;
        const firstDeleteStarted = new Promise((resolve) => {
          notifyFirstDeleteStarted = resolve;
        });
        const firstDeleteGate = new Promise((resolve) => {
          releaseFirstDelete = resolve;
        });

        await PatternS3ObjectCleanup.insertAsync({
          bucket,
          key: firstKey,
          attempts: 0,
          createdAt: new Date(),
          nextAttemptAt: new Date(0),
          state: 'cleanup',
        });
        s3SendStub.callsFake(async (command) => {
          if (
            command instanceof DeleteObjectCommand &&
            command.input.Key === firstKey
          ) {
            notifyFirstDeleteStarted();
            await firstDeleteGate;
          }
          return {};
        });

        const firstPass = processPatternS3ObjectCleanupQueue();
        await firstDeleteStarted;
        const secondTaskId = await PatternS3ObjectCleanup.insertAsync({
          bucket,
          key: secondKey,
          attempts: 0,
          createdAt: new Date(),
          nextAttemptAt: new Date(0),
          state: 'cleanup',
        });
        const overlappingPass = processPatternS3ObjectCleanupQueue();

        releaseFirstDelete();
        await Promise.all([firstPass, overlappingPass]);

        expect(
          await PatternS3ObjectCleanup.findOneAsync({ bucket, key: firstKey }),
        ).not.to.exist;
        expect(
          await PatternS3ObjectCleanup.findOneAsync({ _id: secondTaskId }),
        ).not.to.exist;
      });

      it('retries failed permanent object deletion from a durable queue', async () => {
        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const key = 'orphaned-image.png';
        const consoleErrorStub = sinon.stub(console, 'error');
        s3SendStub.onFirstCall().rejects(new Error('temporary S3 error'));
        s3SendStub.onSecondCall().resolves({});

        await registerPermanentS3Object(bucket, key);
        await deletePermanentS3Object(bucket, key);
        const task = await PatternS3ObjectCleanup.findOneAsync({
          bucket,
          key,
        });
        expect(task).to.exist;

        await PatternS3ObjectCleanup.updateAsync(
          { _id: task._id },
          { $set: { nextAttemptAt: new Date(0) } },
        );
        const dueTask = await PatternS3ObjectCleanup.findOneAsync({
          _id: task._id,
        });
        expect(dueTask.state).to.equal('cleanup');
        expect(dueTask.nextAttemptAt.getTime()).to.be.at.most(Date.now());
        await processPatternS3ObjectCleanupQueue();

        const remainingTask = await PatternS3ObjectCleanup.findOneAsync({
          _id: task._id,
        });
        expect(
          s3SendStub.calledTwice,
          `Expected the failed delete and retry; saw ${s3SendStub.callCount} S3 calls. Remaining task: ${JSON.stringify(remainingTask)}`,
        ).to.equal(true);
        expect(
          consoleErrorStub.calledOnce,
          `Unexpected cleanup errors: ${JSON.stringify(consoleErrorStub.args)}`,
        ).to.equal(true);
        expect(
          remainingTask,
          `Cleanup task was not removed after successful retry: ${JSON.stringify(remainingTask)}`,
        ).not.to.exist;
      });

      it('does not delete an object that is still referenced by an image', async () => {
        const bucket = process.env.AWS_BUCKET || 'test-bucket';
        const key = 'referenced-image.png';
        await createPatternImage({ key });
        const taskId = await PatternS3ObjectCleanup.insertAsync({
          bucket,
          key,
          attempts: 0,
          createdAt: new Date(),
          nextAttemptAt: new Date(0),
          state: 'cleanup',
        });
        s3SendStub.resetHistory();

        await processPatternS3ObjectCleanupQueue();

        expect(s3SendStub.called).to.equal(false);
        expect(
          await PatternS3ObjectCleanup.findOneAsync({ _id: taskId }),
        ).to.not.exist;
      });
    });

    describe('patternImages.editCaption method', () => {
      it('cannot edit caption if not logged in', async () => {
        const owner = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: owner._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: owner._id,
        });
        unwrapUser(); // Simulate not logged in

        async function expectedError() {
          await Meteor.callAsync('patternImages.editCaption', {
            _id: image._id,
            fieldValue: 'New caption',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'edit-pattern-image-not-logged-in',
        );
      });

      it('cannot edit caption if image not found', async () => {
        const user = await stubUser({ roles: ['registered'] });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.editCaption', {
            _id: 'nonexistentImageId',
            fieldValue: 'New caption',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'edit-pattern-image-not-found',
        );
      });

      it('can edit caption for own image', async () => {
        const user = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });
        const image = await createPatternImage({
          patternId: pattern._id,
          createdBy: user._id,
          caption: 'Original caption',
        });

        await callMethodWithUser(user._id, 'patternImages.editCaption', {
          _id: image._id,
          fieldValue: 'Updated caption',
        });

        const updatedImage = await PatternImages.findOneAsync({
          _id: image._id,
        });
        expect(updatedImage.caption).to.equal('Updated caption');
      });
    });

    describe('patternImages.getPresignedPost method', () => {
      it('cannot get presigned POST if not logged in', async () => {
        const owner = await stubUser({ roles: ['registered'] });
        const pattern = await createPattern({
          createdBy: owner._id,
        });
        unwrapUser(); // Simulate not logged in

        async function expectedError() {
          await Meteor.callAsync('patternImages.getPresignedPost', {
            patternId: pattern._id,
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-logged-in',
        );
      });

      it('cannot get presigned POST if user is not registered', async () => {
        const owner = await stubUser({ roles: [] }); // No 'registered' role
        const pattern = await createPattern({
          createdBy: owner._id,
        });

        async function expectedError() {
          await callMethodWithUser(
            owner._id,
            'patternImages.getPresignedPost',
            {
              patternId: pattern._id,
              fileName: 'test.jpg',
              fileType: 'image/jpeg',
            },
          );
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-logged-in',
        );
      });

      it('cannot get presigned POST if email not verified', async () => {
        const user = await stubUser({
          roles: ['registered'],
          emails: [{ address: 'test@example.com', verified: false }],
        });
        const pattern = await createPattern({
          createdBy: user._id,
        });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.getPresignedPost', {
            patternId: pattern._id,
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'upload-file-not-verified',
        );
      });

      it('cannot get presigned POST if pattern not found', async () => {
        const user = await stubUser({ roles: ['registered'] });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.getPresignedPost', {
            patternId: 'nonexistentPatternId',
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-found',
        );
      });

      it('cannot get presigned POST for pattern created by another user', async () => {
        const owner = await stubUser({
          roles: ['registered'],
          username: 'Owner',
        });
        const pattern = await createPattern({
          createdBy: owner._id,
        });

        const otherUser = await stubUser({
          roles: ['registered'],
          username: 'OtherUser',
          emails: [{ address: 'other@here.com', verified: true }],
          removeExistingUsers: false,
        });

        async function expectedError() {
          await callMethodWithUser(
            otherUser._id,
            'patternImages.getPresignedPost',
            {
              patternId: pattern._id,
              fileName: 'test.jpg',
              fileType: 'image/jpeg',
            },
          );
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-pattern-image-not-created-by-user',
        );
      });

      it('cannot get presigned POST if user has reached image limit', async () => {
        const user = await stubUser({ roles: ['registered'] }); // Limit is 0 for registered
        const pattern = await createPattern({
          createdBy: user._id,
        });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.getPresignedPost', {
            patternId: pattern._id,
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          });
        }
        await expect(expectedError()).to.be.rejectedWith(
          'add-image-too-many-images',
        );
      });

      it('cannot get presigned POST for invalid file type', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });

        async function expectedError() {
          await callMethodWithUser(user._id, 'patternImages.getPresignedPost', {
            patternId: pattern._id,
            fileName: 'test.pdf',
            fileType: 'application/pdf',
          });
        }
        await expect(expectedError()).to.be.rejectedWith('invalid-file-type');
      });

      it('can get presigned POST as verified user', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });

        const result = await callMethodWithUser(
          user._id,
          'patternImages.getPresignedPost',
          {
            patternId: pattern._id,
            fileName: 'test image.jpg',
            fileType: 'image/jpeg',
          },
        );

        expect(result).to.exist;
        expect(result.url).to.exist;
        expect(result.fields).to.exist;
        expect(result.key).to.exist;
        expect(result.downloadUrl).to.equal(
          `${result.url.replace(/\/+$/, '')}/${result.key}`,
        );

        // Upload keys are temporary until server validation succeeds.
        expect(result.key).to.match(
          new RegExp(
            `^\\.staging/${user._id}/test_image-[a-f0-9]{32}\\.jpg$`,
          ),
        );
        expect(result.fields.key).to.equal(result.key);
        expect(result.fields.acl).to.equal('public-read');
      });

      it('generates unique keys for multiple uploads', async () => {
        const user = await stubUser({ roles: ['registered', 'verified'] });
        const pattern = await createPattern({
          createdBy: user._id,
        });

        const result1 = await callMethodWithUser(
          user._id,
          'patternImages.getPresignedPost',
          {
            patternId: pattern._id,
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          },
        );

        const result2 = await callMethodWithUser(
          user._id,
          'patternImages.getPresignedPost',
          {
            patternId: pattern._id,
            fileName: 'test.jpg',
            fileType: 'image/jpeg',
          },
        );

        expect(result1.key).to.exist;
        expect(result2.key).to.exist;
        expect(result1.key).to.not.equal(result2.key);
      });
    });
  });
}

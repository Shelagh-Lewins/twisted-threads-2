/* eslint-env mocha */
// test for pattern preview methods
// Preview image data comes from the client; the server validates and stores it.

import { resetDatabase, ensureAllRolesExist } from './00_setup';
import { expect } from 'chai';
import { Roles } from 'meteor/roles';
import { PatternPreviews } from '../../imports/modules/collection';
import '../../imports/server/modules/publications';
import '../methods/patternPreview';
import {
  stubNoUser,
  stubOtherUser,
  stubUser,
  unwrapUser,
  callMethodWithUser,
} from './mockUser';
import { addPatternDataIndividual, createPatternPreview } from './testData';
import {
  DeleteObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import s3Client, { S3_REGION } from '../modules/s3Client';
import PatternS3ObjectCleanup from '../modules/patternS3ObjectCleanup';
import sinon from 'sinon';
import { PREVIEW_SCALE, PREVIEW_WIDTH } from '../../imports/modules/parameters';

const originalAwsBucket = process.env.AWS_BUCKET;
const validPngDataUri =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=';
const sharp = require('sharp');

if (Meteor.isServer) {
  // eslint-disable-next-line func-names
  describe('test methods for pattern previews', function () {
    // eslint-disable-line func-names
    this.timeout(15000);

    beforeEach(async function () {
      process.env.AWS_BUCKET = process.env.AWS_BUCKET || 'test-bucket';
      await unwrapUser();
      await resetDatabase();
      await ensureAllRolesExist();
      this.currentUser = await stubUser();
      this.patternId = await callMethodWithUser(
        this.currentUser._id,
        'pattern.add',
        {
          ...{ createdBy: this.currentUser._id },
          ...addPatternDataIndividual,
        },
      );
    });

    afterEach(async function () {
      await resetDatabase();
      await unwrapUser();
      sinon.restore();
      if (originalAwsBucket === undefined) {
        delete process.env.AWS_BUCKET;
      } else {
        process.env.AWS_BUCKET = originalAwsBucket;
      }
    });

    describe('patternPreview.save method', () => {
      it('uploads a valid preview through the S3 client and stores its URL', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const sendStub = sinon.stub(s3Client, 'send').resolves({});

        await callMethodWithUser(user._id, 'patternPreview.save', {
          _id: patternId,
          uri: validPngDataUri,
        });

        const preview = await PatternPreviews.findOneAsync({
          patternId,
        });
        expect(preview).to.exist;
        expect(preview.url).to.match(
          /^https:\/\/.+\.s3\..+\.amazonaws\.com\/patternPreviews\//,
        );
        expect(preview.key).to.match(/^patternPreviews\//);
        expect(sendStub.calledOnce).to.equal(true);
        expect(sendStub.firstCall.args[0]).to.be.instanceOf(PutObjectCommand);
      });

      it('deletes a new S3 object if saving its database record fails', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        sinon.stub(s3Client, 'send').resolves({});
        sinon
          .stub(PatternPreviews, 'insertAsync')
          .rejects(new Error('database insert failed'));

        const savePreview = () =>
          callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: validPngDataUri,
          });
        await expect(savePreview()).to.be.rejectedWith('save-preview-error');

        const sentCommands = s3Client.send.getCalls().map(({ args }) => args[0]);
        expect(sentCommands).to.have.length(2);
        expect(sentCommands[0]).to.be.instanceOf(PutObjectCommand);
        expect(sentCommands[1]).to.be.instanceOf(DeleteObjectCommand);
        expect(await PatternPreviews.findOneAsync({ patternId })).to.not.exist;
        expect(await PatternS3ObjectCleanup.find({}).countAsync()).to.equal(0);
      });

      it('cleans up a new S3 object if its legacy preview row was removed', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const previewId = await PatternPreviews.insertAsync({
          patternId,
          uri: 'legacy-preview',
        });
        const sendStub = sinon.stub(s3Client, 'send').resolves({});
        sinon
          .stub(PatternPreviews, 'updateAsync')
          .callsFake(async (selector) => {
            await PatternPreviews.removeAsync(selector);
            return 0;
          });

        const savePreview = () =>
          callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: validPngDataUri,
          });
        await expect(savePreview()).to.be.rejectedWith('save-preview-error');

        const commands = sendStub.getCalls().map(({ args }) => args[0]);
        expect(commands).to.have.length(2);
        expect(commands[0]).to.be.instanceOf(PutObjectCommand);
        expect(commands[1]).to.be.instanceOf(DeleteObjectCommand);
        expect(commands[0].input.Key).to.equal(commands[1].input.Key);
        expect(await PatternPreviews.findOneAsync({ _id: previewId })).to.not
          .exist;
        expect(await PatternS3ObjectCleanup.find({}).countAsync()).to.equal(0);
      });

      it('cleans up an existing S3 object if its preview row was removed', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const key = `patternPreviews/${user._id}/${patternId}-preview.png`;
        const previewId = await PatternPreviews.insertAsync({
          patternId,
          url: `https://${process.env.AWS_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`,
          key,
        });
        const sendStub = sinon.stub(s3Client, 'send').resolves({});
        sinon
          .stub(PatternPreviews, 'updateAsync')
          .callsFake(async (selector) => {
            await PatternPreviews.removeAsync(selector);
            return 0;
          });

        const savePreview = () =>
          callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: validPngDataUri,
          });
        await expect(savePreview()).to.be.rejectedWith('save-preview-error');

        const commands = sendStub.getCalls().map(({ args }) => args[0]);
        expect(commands).to.have.length(2);
        expect(commands[0]).to.be.instanceOf(PutObjectCommand);
        expect(commands[1]).to.be.instanceOf(DeleteObjectCommand);
        expect(commands[0].input.Key).to.equal(key);
        expect(commands[1].input.Key).to.equal(key);
        expect(await PatternPreviews.findOneAsync({ _id: previewId })).to.not
          .exist;
        expect(await PatternS3ObjectCleanup.find({}).countAsync()).to.equal(0);
      });

      it('cannot save pattern preview if not logged in', async function () {
        // Create a pattern as a valid user, then log out
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        await unwrapUser();
        await stubNoUser();
        const expectedError = async () => {
          await Meteor.callAsync('patternPreview.save', {
            _id: patternId,
            uri: 'a_uri',
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-not-logged-in',
        );
      });

      it('cannot save pattern preview if pattern not found', async function () {
        // Use a valid user, but a non-existent pattern ID
        const user = await stubUser();
        const expectedError = async () => {
          await callMethodWithUser(user._id, 'patternPreview.save', {
            _id: 'nonexistentpatternid',
            uri: 'a_uri',
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-not-found',
        );
      });

      it('cannot save pattern preview if pattern created by another user', async function () {
        // Create a pattern as one user
        const owner = await stubUser();
        const patternId = await callMethodWithUser(owner._id, 'pattern.add', {
          ...{ createdBy: owner._id },
          ...addPatternDataIndividual,
        });
        // Try to save as a different user
        const otherUser = await stubOtherUser();
        const expectedError = async () => {
          await callMethodWithUser(otherUser._id, 'patternPreview.save', {
            _id: patternId,
            uri: 'a_uri',
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-not-created-by-user',
        );
      });

      it('can save pattern preview if user has serviceUser role', async function () {
        // Create a pattern as one user
        const owner = await stubUser();
        const patternId = await callMethodWithUser(owner._id, 'pattern.add', {
          ...{ createdBy: owner._id },
          ...addPatternDataIndividual,
        });
        // Try to save as a different user with serviceUser role
        const otherUser = await stubOtherUser();
        await Roles.createRoleAsync('serviceUser', { unlessExists: true });
        await Roles.addUsersToRolesAsync([otherUser._id], ['serviceUser']);
        sinon.stub(s3Client, 'send').rejects(new Error('mock S3 failure'));
        const expectedError = async () => {
          await callMethodWithUser(otherUser._id, 'patternPreview.save', {
            _id: patternId,
            uri: validPngDataUri,
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-error',
          'S3 upload failed',
        );
      });

      it('cannot save pattern preview if image invalid', async function () {
        // Use a valid user and pattern, but pass an invalid image/uri
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const expectedError = async () => {
          await callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: '', // Simulate invalid image/uri
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-error',
          'image size',
        );
      });

      it('rejects a PNG that cannot be decoded', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const invalidPng = Buffer.from(
          validPngDataUri.slice('data:image/png;base64,'.length),
          'base64',
        );
        invalidPng[41] ^= 0xff;
        sinon.stub(console, 'warn');
        const expectedError = async () => {
          await callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: `data:image/png;base64,${invalidPng.toString('base64')}`,
          });
        };

        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-error',
          'PNG is invalid',
        );
      });

      it('rejects oversized preview dimensions before decoding the PNG', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const width = Math.ceil(PREVIEW_WIDTH * PREVIEW_SCALE * 1.1) + 1;
        const image = await sharp({
          create: {
            width,
            height: 1,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          },
        })
          .png()
          .toBuffer();
        const decodeStub = sinon.stub(sharp.prototype, 'stats');
        const expectedError = async () => {
          await callMethodWithUser(user._id, 'patternPreview.save', {
            _id: patternId,
            uri: `data:image/png;base64,${image.toString('base64')}`,
          });
        };

        await expect(expectedError()).to.be.rejectedWith(
          'save-preview-error',
          'image size',
        );
        expect(decodeStub.called).to.equal(false);
      });
    });

    describe('patternPreview.remove method', () => {
      it('cannot remove pattern preview if not logged in', async function () {
        // Create a pattern and preview as a logged-in user, then log out
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const previewId = await createPatternPreview({
          patternId,
          uri: 'something',
          createdBy: user._id,
        });
        await unwrapUser();
        await stubNoUser();
        const expectedError = async () => {
          await Meteor.callAsync('patternPreview.remove', {
            _id: previewId._id,
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-preview-not-logged-in',
        );
      });

      it('cannot remove pattern preview if pattern not found', async function () {
        // Use a valid user and a non-existent preview ID
        const user = await stubUser();
        const expectedError = async () => {
          await callMethodWithUser(user._id, 'patternPreview.remove', {
            _id: 'nonexistentpreviewid',
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-preview-not-found',
        );
      });

      it('cannot remove pattern preview if pattern created by another user', async function () {
        // Create a pattern and preview as one user
        const owner = await stubUser();
        const patternId = await callMethodWithUser(owner._id, 'pattern.add', {
          ...{ createdBy: owner._id },
          ...addPatternDataIndividual,
        });
        const previewId = await createPatternPreview({
          patternId,
          uri: 'something',
          createdBy: owner._id,
        });
        // Try to remove as a different user
        const otherUser = await stubOtherUser();
        const expectedError = async () => {
          await callMethodWithUser(otherUser._id, 'patternPreview.remove', {
            _id: previewId._id,
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-preview-not-created-by-user',
        );
      });

      it('cannot remove pattern preview if user has serviceUser role', async function () {
        // Create a pattern and preview as one user
        const owner = await stubUser();
        const patternId = await callMethodWithUser(owner._id, 'pattern.add', {
          ...{ createdBy: owner._id },
          ...addPatternDataIndividual,
        });
        const previewId = await createPatternPreview({
          patternId,
          uri: 'something',
          createdBy: owner._id,
        });
        // Try to remove as a different user with serviceUser role
        const otherUser = await stubOtherUser();
        await Roles.createRoleAsync('serviceUser', { unlessExists: true });
        await Roles.addUsersToRolesAsync([otherUser._id], ['serviceUser']);
        const expectedError = async () => {
          await callMethodWithUser(otherUser._id, 'patternPreview.remove', {
            _id: previewId._id,
          });
        };
        await expect(expectedError()).to.be.rejectedWith(
          'remove-pattern-preview-not-created-by-user',
        );
      });

      it('preserves a shared S3 object when removing one preview reference', async function () {
        const user = await stubUser();
        const patternId = await callMethodWithUser(user._id, 'pattern.add', {
          ...{ createdBy: user._id },
          ...addPatternDataIndividual,
        });
        const bucket = process.env.AWS_BUCKET;
        const key = `patternPreviews/${user._id}/shared-preview.png`;
        const preview = await createPatternPreview({
          patternId,
          url: `https://${bucket}.s3.${S3_REGION}.amazonaws.com/${key}`,
          key,
        });
        const remainingPreview = await createPatternPreview({
          patternId,
          url: `https://${bucket}.s3.${S3_REGION}.amazonaws.com/${key}`,
          key,
        });
        const sendStub = sinon.stub(s3Client, 'send').resolves({});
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

        await callMethodWithUser(user._id, 'patternPreview.remove', {
          _id: preview._id,
        });
        await cleanupComplete;

        expect(
          await PatternPreviews.findOneAsync({ _id: preview._id }),
        ).to.not.exist;
        expect(
          await PatternPreviews.findOneAsync({ _id: remainingPreview._id }),
        ).to.exist;
        expect(
          sendStub
            .getCalls()
            .some(([command]) => command instanceof DeleteObjectCommand),
        ).to.equal(false);
        expect(
          await PatternS3ObjectCleanup.findOneAsync({ bucket, key }),
        ).to.not.exist;
      });
    });
  });
}

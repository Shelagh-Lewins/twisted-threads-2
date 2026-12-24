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
import { PutObjectCommand } from '@aws-sdk/client-s3';
import s3Client from '../modules/s3Client';
import sinon from 'sinon';

const originalAwsBucket = process.env.AWS_BUCKET;
const validPngDataUri =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=';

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
    });
  });
}

import { rejects } from 'node:assert/strict';
import { assert } from 'chai';
import sinon from 'sinon';
import { DDP } from 'meteor/ddp-client';
import { Email } from 'meteor/email';
import { Meteor } from 'meteor/meteor';
import { ActionsLog } from '../../imports/modules/collection';
import { AccountEmailThrottles } from '../modules/accountEmailThrottling';

describe('password reset email throttling', function () {
  it('allows one send per normalized address in each throttle window', async function () {
    const email = `reset-${Date.now()}@example.com`;
    const userId = await Meteor.users.insertAsync({
      emails: [{ address: email }],
    });
    const sendEmail = sinon.stub(Email, 'sendAsync').resolves();
    const clock = sinon.useFakeTimers({ now: Date.now(), toFake: ['Date'] });

    try {
      await Promise.all([
        Meteor.callAsync('forgotPassword', { email }),
        Meteor.callAsync('forgotPassword', { email: email.toUpperCase() }),
      ]);
      sinon.assert.calledOnce(sendEmail);

      const user = await Meteor.users.findOneAsync(userId);
      assert.include(
        sendEmail.firstCall.args[0].text,
        user.services.password.reset.token,
      );

      await Meteor.callAsync('forgotPassword', { email });
      sinon.assert.calledOnce(sendEmail);
      clock.tick(120_000);
      await Meteor.callAsync('forgotPassword', { email });
      sinon.assert.calledTwice(sendEmail);
    } finally {
      clock.restore();
      sendEmail.restore();
      await Meteor.users.removeAsync(userId);
    }
  });

  it('keeps the response generic and retains the throttle window after a mail failure', async function () {
    const email = `reset-failure-${Date.now()}@example.com`;
    const userId = await Meteor.users.insertAsync({
      emails: [{ address: email }],
    });
    const sendEmail = sinon.stub(Email, 'sendAsync').resolves();
    sendEmail.onFirstCall().rejects(
      Object.assign(new Error('Private test transport details'), { code: 'ETIMEDOUT' }),
    );
    const errorLog = sinon.spy(console, 'error');
    const clock = sinon.useFakeTimers({ now: Date.now(), toFake: ['Date'] });

    try {
      const known = await Meteor.callAsync('forgotPassword', { email });
      const unknown = await Meteor.callAsync('forgotPassword', {
        email: `unknown-${email}`,
      });
      assert.isUndefined(known);
      assert.strictEqual(known, unknown);
      sinon.assert.calledOnce(sendEmail);
      sinon.assert.calledWithExactly(
        errorLog,
        '[account-email] password reset: mail transport error',
      );
      await Meteor.callAsync('forgotPassword', { email });
      sinon.assert.calledOnce(sendEmail);

      clock.tick(120_000);
      await Meteor.callAsync('forgotPassword', { email });
      sinon.assert.calledTwice(sendEmail);
    } finally {
      clock.restore();
      errorLog.restore();
      sendEmail.restore();
      await Meteor.users.removeAsync(userId);
    }
  });
});

describe('verification email throttling', function () {
  it('completes signup when verification mail fails', async function () {
    const username = `signup-mail-failure-${Date.now()}`;
    const email = `${username}@example.com`;
    const connection = DDP.connect(Meteor.absoluteUrl());
    const sendEmail = sinon
      .stub(Email, 'sendAsync')
      .rejects(new Error('Test transport failure'));

    try {
      const { id, token } = await connection.callAsync('createUser', {
        username,
        email,
        password: 'staging-test-password',
      });
      assert.isString(token);
      const user = await Meteor.users.findOneAsync(id);
      assert.deepEqual(user.emails, [{ address: email, verified: false }]);
      sinon.assert.calledOnce(sendEmail);
    } finally {
      connection.disconnect();
      sendEmail.restore();
      await Meteor.users.removeAsync({ username });
    }
  });

  it('rejects signup without a password before creating an account or sending email', async function () {
    const username = `no-password-${Date.now()}`;
    const email = `${username}@example.com`;
    const connection = DDP.connect(Meteor.absoluteUrl());
    const sendEmail = sinon.stub(Email, 'sendAsync').resolves();

    try {
      await rejects(connection.callAsync('createUser', { username, email }), {
        error: 'signup-password-required',
      });
      await rejects(
        connection.callAsync('createUser', { username, email, password: '' }),
        { error: 'signup-password-required' },
      );
      assert.isUndefined(await Meteor.users.findOneAsync({ username }));
      sinon.assert.notCalled(sendEmail);
    } finally {
      connection.disconnect();
      sendEmail.restore();
      await Meteor.users.removeAsync({ username });
    }
  });

  it('shares the signup window with resends and keeps the DDP limit', async function () {
    const username = `verify-${Date.now()}`;
    const email = `${username}@example.com`;
    const connection = DDP.connect(Meteor.absoluteUrl());
    const sendEmail = sinon.stub(Email, 'sendAsync').resolves();
    const clock = sinon.useFakeTimers({ now: Date.now(), toFake: ['Date'] });

    try {
      const { id } = await connection.callAsync('createUser', {
        username,
        email,
        password: 'staging-test-password',
      });
      sinon.assert.calledOnce(sendEmail);

      await rejects(connection.callAsync('auth.sendVerificationEmail', id), {
        error: 'verification-email-throttled',
      });
      sinon.assert.calledOnce(sendEmail);
      assert.isUndefined(await ActionsLog.findOneAsync({ userId: id }));
      const user = await Meteor.users.findOneAsync(id);
      const tokens = user.services.email.verificationTokens;
      assert.lengthOf(tokens, 1);
      assert.include(sendEmail.firstCall.args[0].text, tokens[0].token);

      await connection.callAsync('forgotPassword', { email });
      sinon.assert.calledTwice(sendEmail);
      assert.exists(await AccountEmailThrottles.findOneAsync(`password-reset:${email}`));
      assert.exists(await AccountEmailThrottles.findOneAsync(`email-verification:${email}`));

      clock.tick(120_000);
      await connection.callAsync('auth.sendVerificationEmail', id);
      sinon.assert.calledThrice(sendEmail);
      await rejects(connection.callAsync('auth.sendVerificationEmail', id), {
        error: 'verification-email-throttled',
      });
      await rejects(connection.callAsync('auth.sendVerificationEmail', id), {
        reason: 'Too many email requests. Please try again later.',
      });
      sinon.assert.calledThrice(sendEmail);
      const log = await ActionsLog.findOneAsync({ userId: id });
      assert.lengthOf(log.verificationEmailSent, 1);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        await rejects(connection.callAsync('verifyEmail', 'invalid-test-code'), {
          error: 403,
        });
      }
      await rejects(connection.callAsync('verifyEmail', 'invalid-test-code'), {
        reason: 'Too many verification attempts. Please try again later.',
      });
    } finally {
      connection.disconnect();
      clock.restore();
      sendEmail.restore();
      await Meteor.users.removeAsync({ username });
    }
  });
});

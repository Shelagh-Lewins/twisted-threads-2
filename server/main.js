import '../imports/server/modules/publications';
import '../imports/server/modules/searchPublications';
import './methods/auth';
import './methods/colorBook';
import './methods/pattern';
import './methods/patternEdit';
import './methods/patternImages';
import './methods/patternPreview';
import './methods/set';
import './methods/tags';
import './modules/accountEmailThrottling';
import './modules/passwordResetQueue';
import { ROLES } from '../imports/modules/parameters';
import { buildServerLogText } from '../imports/server/modules/utils';
//import 'meteor/aldeed:collection2/static';
import 'meteor/aldeed:collection2/static';
import { Roles } from 'meteor/roles';
import { startPatternS3ObjectCleanupWorker } from './modules/patternS3ObjectCleanup';

// Install the DDP rules before asynchronous startup work.
const emailRuleId = DDPRateLimiter.addRule(
  {
    type: 'method',
    name: (name) =>
      ['forgotPassword', 'auth.sendVerificationEmail'].includes(name),
    clientAddress: () => true,
  },
  3,
  3600000,
);

DDPRateLimiter.setErrorMessageOnRule(
  emailRuleId,
  'Too many email requests. Please try again later.',
);

const verifyEmailRuleId = DDPRateLimiter.addRule(
  { type: 'method', name: 'verifyEmail', clientAddress: () => true },
  3,
  3600000,
);

DDPRateLimiter.setErrorMessageOnRule(
  verifyEmailRuleId,
  'Too many verification attempts. Please try again later.',
);

const authRuleId = DDPRateLimiter.addRule(
  {
    type: 'method',
    name: (name) => ['login', 'createUser', 'resetPassword'].includes(name),
    clientAddress: () => true,
  },
  5,
  10000,
);

DDPRateLimiter.setErrorMessageOnRule(
  authRuleId,
  'Too many authentication requests. Please try again later.',
);

Accounts.removeDefaultRateLimit();

Meteor.startup(() => {
  if (!Meteor.isTest && process.env.TEST_WATCH !== '1') {
    startPatternS3ObjectCleanupWorker();
  }
  (async () => {
    // log whether oplog is enabled
    console.log(
      'Oplog enabled in Meteor:',
      !!MongoInternals?.defaultRemoteCollectionDriver()?.mongo?._oplogHandle,
    );

    Accounts.config({
      sendVerificationEmail: true,
    });

    Accounts.emailTemplates.siteName = 'Twisted Threads';
    Accounts.emailTemplates.from =
      'Twisted Threads <no-reply@twistedthreads.org>';
    // eslint-disable-next-line no-unused-vars
    Accounts.emailTemplates.verifyEmail.subject = (user) =>
      'Verify your email address';
    Accounts.emailTemplates.verifyEmail.text = (user, url) => {
      const urlWithoutHash = url.replace('#/', '');

      let text = `Hello ${user.username},\n\nThank you for registering with Twisted Threads, the online app for tablet weaving.`;

      text +=
        '\n\nIn order to activate your account, please verify your email address be clicking the link below:';

      text += `\n\n${urlWithoutHash}`;

      text +=
        '\n\nAlternatively, you can copy the verification code below and enter it on your Account page in Twisted Threads:';

      let code = urlWithoutHash.split('/');

      code = urlWithoutHash.split('/')[urlWithoutHash.split('/').length - 1];

      text += `\n\n${code}`;

      text += '\n\nBest wishes';

      text += '\n\nTwisted Threads';

      return text;
    };
    // eslint-disable-next-line no-unused-vars
    Accounts.emailTemplates.resetPassword.subject = (user) =>
      'Reset your password';
    Accounts.emailTemplates.resetPassword.text = (user, url) => {
      const urlWithoutHash = url.replace('#/', '');
      let text = `Hello ${user.username},\n\nTo reset your password on Twisted Threads, please click the link below.:\n\n ${urlWithoutHash}`;

      text += '\n\nBest wishes';

      text += '\n\nTwisted Threads';

      return text;
    };

    // ensure user roles exist (for loop enables await)
    for (const role of ROLES) {
      await Roles.createRoleAsync(role, { unlessExists: true });
    }

    // make sure the current user has correct role based on whether their email address is verified
    Meteor.users.find().observeChanges({

      changed: async function (_id) {
        const user = await Meteor.users.findOneAsync({ _id });
        if (!user) {
          return;
        }

        try {
          if (user.emails[0].verified) {
            await Roles.addUsersToRolesAsync(_id, ['verified']);
          } else {
            await Roles.removeUsersFromRolesAsync(_id, ['verified']);
          }
        } catch (error) {
          console.error(`error checking roles for user ${_id}`, error);
        }
      },
    });
  })();
});

Accounts.onCreateUser(async (options, user) => {
  if (!options.password) {
    throw new Meteor.Error('signup-password-required', 'A password is required.');
  }

  const newUser = { ...user };
  // We still want the default hook's 'profile' behavior.
  newUser.profile = options.profile || {};
  newUser.nameSort = user.username.toLowerCase();
  newUser.publicPatternsCount = 0;
  newUser.publicColorBooksCount = 0;

  // assign the user the default role
  await Roles.addUsersToRolesAsync(newUser._id, 'registered');

  // log new user registrations so fail2ban can find them in the nginx logs
  const text = await buildServerLogText('[action]: Meteor create user');
  console.log(text);

  return newUser;
});

// log failed login attempts so fail2ban can find them in the Nginx logs
Accounts.onLoginFailure(async () => {
  const text = await buildServerLogText('[error]: Meteor login failure');
  console.log(text);
});

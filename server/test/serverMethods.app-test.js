import { assert } from 'chai';

describe('server app wiring', function () {
  it('registers user pagination methods from the server entry point', async function () {
    const users = await Meteor.callAsync('auth.getUsersForPage', {
      skip: 0,
      limit: 1,
    });

    assert.isArray(users);
  });
});

import { assert } from 'chai';

describe('server app wiring', function () {
  it('registers user pagination methods from the server entry point', async function () {
    const users = await Meteor.callAsync('auth.getUsersForPage', {
      skip: 0,
      limit: 1,
    });

    assert.isArray(users);
  });

  it('does not register the retired preview migration methods', async function () {
    for (const method of [
      'migrations.runMigrations',
      'migrations.getPatternIds',
      'migrations.getPatternPreview',
      'migrations.deleteAutoPreview',
    ]) {
      try {
        await Meteor.callAsync(method);
        assert.fail(`Expected ${method} to be unavailable`);
      } catch (error) {
        assert.equal(error.error, 404);
        assert.match(error.reason, /Method .* not found/);
      }
    }
  });
});

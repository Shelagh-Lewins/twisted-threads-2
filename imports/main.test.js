// These are the default Meteor app tests

import assert from 'assert';

describe('twisted-threads-2', () => {
	it('package.json has correct name', async () => {
		const { name } = await import('../package.json');
		assert.strictEqual(name, 'twisted-threads-2');
	});

	if (Meteor.isClient) {
		it('client is not server', () => {
			assert.strictEqual(Meteor.isServer, false);
		});

		it('clears numeric pattern filters to undefined', async () => {
			const { removePatternFilters } = await import(
				'./client/modules/pattern'
			);
			const { payload } = removePatternFilters();

			['maxColors', 'maxTablets', 'minColors', 'minTablets'].forEach(
				(filter) => {
					assert.strictEqual(payload[filter], undefined);
				},
			);
		});
	}

	if (Meteor.isServer) {
		it('server is not client', () => {
			assert.strictEqual(Meteor.isClient, false);
		});
	}
});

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

		it('skips SVG rendering when threading data is temporarily invalid', async () => {
			const { default: ChartSVG } = await import('./client/components/ChartSVG');
			const { default: PreviewSVG } = await import('./client/components/PreviewSVG');
			const threadingForTablet = [null, 0, 0, 0];

			assert.strictEqual(
				ChartSVG({
					direction: 'F',
					holes: 4,
					netTurns: 0,
					numberOfTurns: 1,
					orientation: '/',
					palette: [],
					tabletIndex: 0,
					threadingForTablet,
				}),
				null,
			);
			assert.strictEqual(
				PreviewSVG({
					holes: 4,
					numberOfRows: 1,
					orientation: '/',
					palette: [],
					patternWillRepeat: false,
					picksForTablet: [
						{ direction: 'F', numberOfTurns: 1, totalTurns: 0 },
					],
					rowIndex: 0,
					showBackOfBand: false,
					tabletIndex: 0,
					threadingForTablet,
				}),
				null,
			);
		});

		it('normalizes invalid pattern pages before querying MongoDB', async () => {
			const { getPatternPageQuery } = await import('./client/modules/patternPage');

			assert.deepStrictEqual(getPatternPageQuery('?page=999999999&search=twill', 40), {
				currentPageNumber: 1,
				invalidPage: true,
				pageSkip: 0,
				searchTerm: 'twill',
			});
			assert.strictEqual(getPatternPageQuery('?page=3', 40).pageSkip, 80);
		});

		it('round-trips pattern search and filters through list URLs', async () => {
			const {
				mergePatternFilterQuery,
				parsePatternFilterQuery,
				serializePatternFilterQuery,
			} = await import('./client/modules/patternPage');
			const filters = {
				searchTerm: '  twill  ',
				filterHasIdlePicks: true,
				filterHasMissedHole: false,
				isTwistNeutral: true,
				filterHoles: [2, 6],
				maxColors: 1,
				maxTablets: 8,
				minColors: '',
				minTablets: 4,
				filterPatternTypes: ['individual'],
				willRepeat: false,
			};

			const search = mergePatternFilterQuery('?page=3&keep=this', filters, {
				resetPage: true,
			});

			assert.strictEqual(search.includes('page='), false);
			assert.strictEqual(search.includes('keep=this'), true);
			assert.deepStrictEqual(parsePatternFilterQuery(search), {
				...filters,
				searchTerm: 'twill',
				minColors: undefined,
				minTablets: 4,
			});
			assert.strictEqual(
				mergePatternFilterQuery('?page=3', filters).includes('page=3'),
				true,
			);
			assert.deepStrictEqual(
				parsePatternFilterQuery(
					'?search=plain+weave&filterHasIdlePicks=false',
					filters,
				),
				{
					...filters,
					searchTerm: 'plain weave',
					filterHasIdlePicks: false,
				},
			);
			const zeroColorCounts = parsePatternFilterQuery(
				'?minColors=0&maxColors=0',
			);
			assert.strictEqual(zeroColorCounts.minColors, undefined);
			assert.strictEqual(zeroColorCounts.maxColors, undefined);
			assert.deepStrictEqual(
				serializePatternFilterQuery({
					minColors: 0,
					maxColors: 0,
				}),
				{},
			);
			assert.deepStrictEqual(
				serializePatternFilterQuery({
					minColors: 1,
					maxColors: 1,
				}),
				{
					maxColors: '1',
					minColors: '1',
				},
			);
		});

		it('rebuilds a rejected optimistic chart edit after newer saves settle', async () => {
			const { Meteor } = await import('meteor/meteor');
			const { Patterns } = await import('./modules/collection');
			const { default: reducer, editWeavingCellDirection, editWeavingCellNumberOfTurns,
				isPatternEditBlocked, removeWeavingRows, removeTablet, savePatternData, setPatternId } =
				await import('./client/modules/pattern');
			const _id = 'optimistic-edit-test';
			let saved = {
				_id,
				holes: 4,
				numberOfRows: 3,
				numberOfTablets: 2,
				threading: [[0, 0], [0, 0], [0, 0], [0, 0]],
				patternType: 'individual',
				orientations: ['/', '/'],
				includeInTwist: [true, true],
				palette: ['#000000'],
				patternDesign: {
					weavingInstructions: Array.from({ length: 3 }, () => [
						{ direction: 'F', numberOfTurns: 1 },
						{ direction: 'F', numberOfTurns: 1 },
					]),
				},
			};
			let state = { pattern: reducer(undefined, setPatternId(_id)) };
			const getState = () => state;
			const dispatch = (action) => {
				if (typeof action === 'function') return action(dispatch, getState);
				state = { pattern: reducer(state.pattern, action) };
			};
			const callbacks = [];
			const requests = [];
			const apply = Meteor.apply;
			const findOne = Patterns.findOne;
			Meteor.apply = (_method, args, _options, callback) => {
				requests.push(args[0]);
				callbacks.push(callback);
			};
			Patterns.findOne = () => saved;

			try {
				dispatch(savePatternData(saved));
				dispatch(editWeavingCellDirection({ _id, row: 0, tablet: 0 }));
				dispatch(editWeavingCellNumberOfTurns({ _id, row: 0, tablet: 0, numberOfTurns: 0 }));
				callbacks.shift()(new Error('Rejected direction'));
				assert.strictEqual(isPatternEditBlocked(state), true);
				assert.strictEqual(state.pattern.weavingInstructionsByTablet[0][0].direction, 'B');

				saved = { ...saved, patternDesign: {
					weavingInstructions: [[{ direction: 'F', numberOfTurns: 0 }, { direction: 'F', numberOfTurns: 1 }],
						...saved.patternDesign.weavingInstructions.slice(1)],
				} };
				callbacks.shift()();
				assert.strictEqual(isPatternEditBlocked(state), false);
				assert.deepStrictEqual(state.pattern.weavingInstructionsByTablet[0][0],
					{ direction: 'F', numberOfTurns: 0 });

				dispatch(removeWeavingRows({ _id, removeNRows: 1, removeRowsAt: 2 }));
				assert.strictEqual(isPatternEditBlocked(state), true);
				dispatch(editWeavingCellDirection({ _id, row: 0, tablet: 0 }));
				assert.strictEqual(callbacks.length, 1);
				callbacks.shift()(new Error('Rejected removal'));
				assert.strictEqual(state.pattern.numberOfRows, 3);
				assert.strictEqual(isPatternEditBlocked(state), false);
				assert.strictEqual(requests[2].layoutRevision, 0);

				dispatch(removeTablet({ _id, tablet: 0 }));
				assert.strictEqual(isPatternEditBlocked(state), true);
				dispatch(editWeavingCellDirection({ _id, row: 0, tablet: 0 }));
				assert.strictEqual(callbacks.length, 1);
				callbacks.shift()(new Error('Rejected tablet removal'));
				assert.strictEqual(state.pattern.numberOfTablets, 2);
				assert.strictEqual(isPatternEditBlocked(state), false);
			} finally {
				Meteor.apply = apply;
				Patterns.findOne = findOne;
			}
		});

		it('clears numeric pattern filters to undefined', async () => {
			const { removePatternFilters } = await import(
				'./client/modules/pattern'
			);
			const { payload } = removePatternFilters();

			[
				'filterMaxColors',
				'filterMaxTablets',
				'filterMinColors',
				'filterMinTablets',
			].forEach(
				(filter) => {
					assert.strictEqual(payload[filter], undefined);
				},
			);
			assert.strictEqual(payload.patternSearchTerm, '');
		});

		it('stores and clears the pattern search term with its filters', async () => {
			const {
				default: reducer,
				removePatternFilters,
				setPatternFilters,
			} = await import('./client/modules/pattern');
			const filters = {
				searchTerm: 'twill',
				filterHasIdlePicks: false,
				filterHasMissedHole: false,
				isTwistNeutral: false,
				filterHoles: [],
				maxColors: '',
				maxTablets: '',
				minColors: '',
				minTablets: '',
				filterPatternTypes: [],
				willRepeat: false,
			};
			const state = reducer(undefined, setPatternFilters(filters));
			assert.strictEqual(state.patternSearchTerm, 'twill');

			const clearedState = reducer(state, removePatternFilters());
			assert.strictEqual(clearedState.patternSearchTerm, '');
		});

		it('keeps border rows and picks in step when rows are added and removed', async () => {
			const { default: reducer, updateAddWeavingRows, updateRemoveWeavingRows } =
				await import('./client/modules/pattern');
			const instruction = { direction: 'F', numberOfTurns: 1 };
			const pick = { direction: 'F', numberOfTurns: 1, totalTurns: 1 };
			const rows = (n) => Array.from({ length: n }, () => [instruction]);
			const state = {
				...reducer(undefined, { type: 'NOOP' }),
				numberOfRows: 2,
				numberOfTablets: 1,
				patternType: 'individual',
				patternDesign: {},
				picks: [[pick, pick]],
				weavingInstructionsByTablet: [[instruction, instruction]],
				leftBorder: {
					numberOfTablets: 1,
					weavingInstructions: rows(2),
					weavingInstructionsByTablet: [[instruction, instruction]],
					picks: [[pick, pick]],
				},
			};

			const added = reducer(
				state,
				updateAddWeavingRows({ insertNRows: 2, insertRowsAt: 1 }),
			);
			assert.strictEqual(added.numberOfRows, 4);
			assert.strictEqual(added.picks[0].length, 4);
			assert.strictEqual(added.leftBorder.weavingInstructions.length, 4);
			assert.strictEqual(added.leftBorder.picks[0].length, 4);
			assert.ok(added.leftBorder.picks[0].every(Boolean));

			const removed = reducer(
				added,
				updateRemoveWeavingRows({ removeNRows: 2, removeRowsAt: 1 }),
			);
			assert.strictEqual(removed.leftBorder.weavingInstructions.length, 2);
			assert.strictEqual(removed.leftBorder.picks[0].length, 2);
		});
	}

	if (Meteor.isServer) {
		it('server is not client', () => {
			assert.strictEqual(Meteor.isClient, false);
		});

		it('inserts and removes border rows at the requested position', async () => {
			const { insertBorderRows, removeBorderRows } = await import(
				'./modules/borderRows'
			);
			const border = {
				numberOfTablets: 2,
				weavingInstructions: [
					[{ direction: 'B', numberOfTurns: 2 }, { direction: 'B', numberOfTurns: 2 }],
					[{ direction: 'B', numberOfTurns: 3 }, { direction: 'B', numberOfTurns: 3 }],
				],
			};

			const inserted = insertBorderRows(border, 2, 1);
			assert.strictEqual(inserted.length, 4);
			assert.strictEqual(inserted[0][0].numberOfTurns, 2);
			assert.deepStrictEqual(inserted[1], [
				{ direction: 'F', numberOfTurns: 1 },
				{ direction: 'F', numberOfTurns: 1 },
			]);
			assert.strictEqual(inserted[3][0].numberOfTurns, 3);
			assert.strictEqual(border.weavingInstructions.length, 2);

			const removed = removeBorderRows({ weavingInstructions: inserted }, 2, 1);
			assert.deepStrictEqual(removed, border.weavingInstructions);
		});
	}
});

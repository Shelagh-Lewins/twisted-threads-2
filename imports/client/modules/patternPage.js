import React, { useRef, useState } from 'react';
import { Meteor } from 'meteor/meteor';
import { Random } from 'meteor/random';
import queryString from 'query-string';
import {
  ALLOWED_HOLES,
  ALLOWED_PATTERN_TYPES,
  DEFAULT_PALETTE,
  MAX_TABLETS,
} from '../../modules/parameters';

// Meteor's Match.Integer accepts signed 32-bit values.
const MAX_PAGE_SKIP = 2 ** 31 - 1;
const PATTERN_FILTER_QUERY_KEYS = [
  'search',
  'filterHasIdlePicks',
  'filterHasMissedHole',
  'isTwistNeutral',
  'filterHoles',
  'maxColors',
  'maxTablets',
  'minColors',
  'minTablets',
  'filterPatternTypes',
  'willRepeat',
];

function parseOptionalInteger(value, min, max) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return undefined;
  }

  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max
    ? number
    : undefined;
}

function parseAllowedValues(value, allowedValues, parseValue = (item) => item) {
  const values = Array.isArray(value) ? value : [value];
  return [
    ...new Set(
      values
        .filter((item) => typeof item === 'string')
        .map(parseValue)
        .filter((item) => allowedValues.includes(item)),
    ),
  ];
}

const emptyPatternFilterValues = {
  searchTerm: '',
  filterHasIdlePicks: false,
  filterHasMissedHole: false,
  isTwistNeutral: false,
  filterHoles: [],
  maxColors: undefined,
  maxTablets: undefined,
  minColors: undefined,
  minTablets: undefined,
  filterPatternTypes: [],
  willRepeat: false,
};

export function parsePatternFilterQuery(search, previousValues) {
  const query = queryString.parse(search);
  const values = {
    ...emptyPatternFilterValues,
    ...previousValues,
    filterHoles: previousValues?.filterHoles || [],
    filterPatternTypes: previousValues?.filterPatternTypes || [],
  };
  const hasQueryKey = (key) => Object.prototype.hasOwnProperty.call(query, key);

  if (hasQueryKey('search')) {
    values.searchTerm =
      typeof query.search === 'string' ? query.search.trim() : '';
  }
  if (hasQueryKey('filterHasIdlePicks')) {
    values.filterHasIdlePicks = query.filterHasIdlePicks === 'true';
  }
  if (hasQueryKey('filterHasMissedHole')) {
    values.filterHasMissedHole = query.filterHasMissedHole === 'true';
  }
  if (hasQueryKey('isTwistNeutral')) {
    values.isTwistNeutral = query.isTwistNeutral === 'true';
  }
  if (hasQueryKey('filterHoles')) {
    values.filterHoles = parseAllowedValues(
      query.filterHoles,
      ALLOWED_HOLES,
      (value) => Number(value),
    );
  }
  if (hasQueryKey('maxColors')) {
    values.maxColors = parseOptionalInteger(
      query.maxColors,
      1,
      DEFAULT_PALETTE.length,
    );
  }
  if (hasQueryKey('maxTablets')) {
    values.maxTablets = parseOptionalInteger(query.maxTablets, 1, MAX_TABLETS);
  }
  if (hasQueryKey('minColors')) {
    values.minColors = parseOptionalInteger(
      query.minColors,
      1,
      DEFAULT_PALETTE.length,
    );
  }
  if (hasQueryKey('minTablets')) {
    values.minTablets = parseOptionalInteger(query.minTablets, 1, MAX_TABLETS);
  }
  if (hasQueryKey('filterPatternTypes')) {
    values.filterPatternTypes = parseAllowedValues(
      query.filterPatternTypes,
      ALLOWED_PATTERN_TYPES.map(({ name }) => name),
    );
  }
  if (hasQueryKey('willRepeat')) {
    values.willRepeat = query.willRepeat === 'true';
  }

  return values;
}

export function getPatternFilterFormValues(patternState) {
  return {
    searchTerm: patternState.patternSearchTerm || '',
    filterHasIdlePicks: patternState.filterHasIdlePicks,
    filterHasMissedHole: patternState.filterHasMissedHole,
    isTwistNeutral: patternState.filterIsTwistNeutral,
    filterHoles: patternState.filterHoles,
    maxColors: patternState.filterMaxColors ?? '',
    maxTablets: patternState.filterMaxTablets ?? '',
    minColors: patternState.filterMinColors ?? '',
    minTablets: patternState.filterMinTablets ?? '',
    filterPatternTypes: patternState.filterPatternTypes,
    willRepeat: patternState.filterWillRepeat,
  };
}

export function serializePatternFilterQuery(filters) {
  const query = {};
  const searchTerm = filters.searchTerm?.trim();
  if (searchTerm) {
    query.search = searchTerm;
  }

  [
    ['filterHasIdlePicks', filters.filterHasIdlePicks],
    ['filterHasMissedHole', filters.filterHasMissedHole],
    ['isTwistNeutral', filters.isTwistNeutral],
    ['willRepeat', filters.willRepeat],
  ].forEach(([key, value]) => {
    if (value) {
      query[key] = 'true';
    }
  });

  [
    ['maxColors', filters.maxColors, 1, DEFAULT_PALETTE.length],
    ['maxTablets', filters.maxTablets, 1, MAX_TABLETS],
    ['minColors', filters.minColors, 1, DEFAULT_PALETTE.length],
    ['minTablets', filters.minTablets, 1, MAX_TABLETS],
  ].forEach(([key, value, min, max]) => {
    if (
      value !== '' &&
      value !== null &&
      value !== undefined &&
      parseOptionalInteger(String(value), min, max) !== undefined
    ) {
      query[key] = String(value);
    }
  });

  const holes = parseAllowedValues(
    (filters.filterHoles || []).map(String),
    ALLOWED_HOLES,
    Number,
  );
  if (holes.length) {
    query.filterHoles = holes.map(String);
  }

  const patternTypes = parseAllowedValues(
    filters.filterPatternTypes || [],
    ALLOWED_PATTERN_TYPES.map(({ name }) => name),
  );
  if (patternTypes.length) {
    query.filterPatternTypes = patternTypes;
  }

  return query;
}

export function mergePatternFilterQuery(
  currentSearch,
  filters,
  { resetPage = false } = {},
) {
  const query = queryString.parse(currentSearch);
  PATTERN_FILTER_QUERY_KEYS.forEach((key) => {
    delete query[key];
  });
  Object.assign(query, serializePatternFilterQuery(filters));

  if (resetPage) {
    delete query.page;
  }

  const serializedQuery = queryString.stringify(query);
  return serializedQuery ? `?${serializedQuery}` : '';
}

export function getPatternPageQuery(search, itemsPerPage) {
  const query = queryString.parse(search);
  const page =
    typeof query.page === 'string' && /^\d+$/.test(query.page)
      ? Number(query.page)
      : NaN;
  const validPage =
    Number.isSafeInteger(page) &&
    page >= 1 &&
    (page - 1) * itemsPerPage <= MAX_PAGE_SKIP;
  const currentPageNumber = validPage ? page : 1;

  return {
    currentPageNumber,
    invalidPage: query.page !== undefined && !validPage,
    pageSkip: (currentPageNumber - 1) * itemsPerPage,
    searchTerm: typeof query.search === 'string' ? query.search : '',
  };
}

export function withPatternPageErrors(Component) {
  return function PatternPageWithErrors(props) {
    const [failedPage, setFailedPage] = useState(null);
    const [countError, setCountError] = useState(null);
    const [countRetry, setCountRetry] = useState(0);
    const activePage = useRef();
    return (
      <Component
        {...props}
        activePage={activePage}
        failedPage={failedPage}
        setFailedPage={setFailedPage}
        countError={countError}
        onCountError={setCountError}
        countRetry={countRetry}
        retryPatternPage={() => {
          if (failedPage) {
            activePage.current = undefined;
            setFailedPage(null);
          }
          if (countError) {
            setCountError(null);
            setCountRetry((attempt) => attempt + 1);
          }
        }}
      />
    );
  };
}

/* `subscribeToPatternPage` centralizes the subscription setup shared by
the all/new/user pattern pages. It gives each distinct query a stable `pageField`,
which the server adds to matching documents and the client uses to select only
that page’s results. This matters because overlapping Meteor subscriptions can
merge fields on the same Minimongo document, leaving results from the
previous query visible temporarily. */
export function subscribeToPatternPage(publication, args, props) {
  const { activePage } = props;
  const queryKey = JSON.stringify([publication, args]);
  if (activePage.current?.queryKey !== queryKey) {
    // Overlapping subscriptions merge top-level fields on a shared pattern.
    activePage.current = {
      queryKey,
      pageField: `patternPage_${Random.hexString(24)}`,
    };
  }
  const { pageField } = activePage.current;
  const error =
    props.failedPage?.pageField === pageField
      ? props.failedPage.message
      : undefined;
  const callbacks = {
    onStop: (failure) => {
      if (failure && activePage.current?.pageField === pageField) {
        props.setFailedPage({
          pageField,
          message: failure.reason || failure.message,
        });
      }
    },
  };

  return {
    pageField,
    error,
    callbacks,
    handle: error
      ? { ready: () => true }
      : Meteor.subscribe(publication, { ...args, pageField }, callbacks),
  };
}

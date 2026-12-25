import { Roles } from 'meteor/roles';
import {
  ColorBooks,
  Sets,
  PatternImages,
  Patterns,
} from '../../modules/collection';
import {
  ALLOWED_DIRECTIONS,
  ALLOWED_HOLES,
  ALLOWED_PATTERN_TYPES,
  BROKEN_TWILL_FOREGROUND,
  BROKEN_TWILL_BACKGROUND,
  BROKEN_TWILL_THREADING,
  DEFAULT_ORIENTATION,
  DEFAULT_PALETTE,
  DOUBLE_FACED_THREADING,
  DOUBLE_FACED_BACKGROUND,
  DOUBLE_FACED_FOREGROUND,
  MAX_ROWS,
  MAX_TABLETS,
  ROLE_LIMITS,
} from '../../modules/parameters';
import getDoubleFacedOrientation from '../../modules/getDoubleFacedOrientation';
import { getPatternPermissionQuery } from '../../modules/permissionQueries';
const {
  getPatternDerivedFields,
  getPatternDerivedSourceSelector,
} = require('../../modules/patternDerivedFields');

const moment = require('moment');

// used to check parameters supplied to methods and publications
export const nonEmptyStringCheck = Match.Where((x) => {
  check(x, String);
  return x !== '';
});

/* `escapeRegExp` makes user-entered search text literal when it’s used
to build a regular expression. For example, it escapes `+` in `A+B`
so the search looks for the plus sign instead of treating it as a regex operator.
This avoids accidental pattern matching and invalid regexes in pattern,
username, and tag searches. */
export const escapeRegExp = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getPatternSearchFilter = (searchTerm) => {
  check(searchTerm, Match.Maybe(String));

  const trimmedSearchTerm = (searchTerm || '').trim();
  if (!trimmedSearchTerm) {
    return {};
  }

  const regex = new RegExp(escapeRegExp(trimmedSearchTerm), 'i');
  const searchConditions = [
    { name: { $regex: regex } },
    { nameSort: { $regex: regex } },
    // Keep tag matches in the pattern selector so cursor publications react to them.
    { tags: { $regex: regex } },
  ];

  return { $or: searchConditions };
};

export const validHolesCheck = Match.Where((x) => {
  check(x, Match.Integer);

  return ALLOWED_HOLES.indexOf(x) !== -1;
});

const patternFilterHoleCheck = Match.Where((hole) => {
  check(hole, Match.Integer);
  return ALLOWED_HOLES.includes(hole);
});

const patternFilterTypeCheck = Match.Where((patternType) => {
  check(patternType, String);
  return ALLOWED_PATTERN_TYPES.some((type) => type.name === patternType);
});

const patternFilterColorCountCheck = Match.Where((colorCount) => {
  check(colorCount, Match.Integer);
  return colorCount >= 1 && colorCount <= DEFAULT_PALETTE.length;
});

export const validRowsCheck = Match.Where((x) => {
  check(x, Match.Integer);

  return x >= 0 && x <= MAX_ROWS;
});

export const validTabletsCheck = Match.Where((x) => {
  check(x, Match.Integer);

  return x >= 0 && x <= MAX_TABLETS;
});

export const validPatternTypeCheck = Match.Where((x) => {
  check(x, String);
  const allowedType = ALLOWED_PATTERN_TYPES.find((type) => type.name === x);

  return typeof allowedType.name === 'string';
});

export const positiveIntegerCheck = Match.Where((x) => {
  check(x, Match.Integer);
  return x >= 0;
});

export const validPaletteIndexCheck = Match.Where((x) => {
  check(x, Match.Integer);
  return x >= -1 && x < DEFAULT_PALETTE.length; // -1 is empty hole, 0 + are colors
});

export const validDirectionCheck = Match.Where((x) => {
  check(x, String);
  const directionDefFound = ALLOWED_DIRECTIONS.find(
    (directionDef) => directionDef.value === x,
  );
  return typeof directionDefFound !== 'undefined';
});

export const validTwillChartCheck = Match.Where((x) => {
  check(x, String);

  const twillCharts = ['twillPatternChart', 'twillDirectionChangeChart'];
  return twillCharts.indexOf(x) !== -1;
});

export const validHexColorCheck = Match.Where((colorValue) => {
  check(colorValue, String);
  return colorValue !== '' && colorValue.length <= 7; // accept #aaa, #aa00aa
});

// in Meteor 2, internal server and collection methods were synchronous
// with the removal of Fibers,these calls are now async
// but for internal methods we often need to complete tasks sequentially
// a 'for' loop is the recommended way to loop over an array, not for .. in
// usage: await asyncForEach(myArray, async (element) => { // do something with element});
export const asyncForEach = async (myArray, myFunction) => {
  for (let i = 0; i < myArray.length; i += 1) {
    await myFunction(myArray[i]);
  }
};

// Return the total number of tablets across the main pattern and any borders
export const getTotalPatternTablets = (pattern) =>
  (pattern.leftBorder?.numberOfTablets ?? 0) +
  pattern.numberOfTablets +
  (pattern.rightBorder?.numberOfTablets ?? 0);

export const updatePatternWithDerivedFields = async ({
  _id,
  currentPattern,
  nextPattern,
  modifier,
  options,
  snapshotFields,
}) => {
  const derivedPattern = { ...currentPattern, ...nextPattern };
  const derivedFields = getPatternDerivedFields(derivedPattern);
  const update = {
    ...modifier,
    $set: {
      ...modifier.$set,
      ...derivedFields,
    },
  };
  const selector = {
    _id,
    ...getPatternDerivedSourceSelector(currentPattern, snapshotFields),
  };
  const updatedCount = await Patterns.updateAsync(selector, update, options);

  if (updatedCount === 0 && !(await Patterns.findOneAsync(selector))) {
    throw new Meteor.Error(
      'pattern-edit-conflict',
      'Unable to save the pattern because it changed during this edit. Please retry.',
    );
  }

  return updatedCount;
};

// check whether the current logged in user can create a pattern
// this may be a new pattern, or a copy
export const checkUserCanCreatePattern = async (userId) => {
  let error;

  // user must be logged in
  if (!userId) {
    error = new Meteor.Error(
      'add-pattern-not-logged-in',
      'Unable to add pattern because the user is not logged in',
    );
    // user must have role 'registered', which is automatically assigned when account is created
  } else if (!(await Roles.userIsInRoleAsync(userId, 'registered'))) {
    error = new Meteor.Error(
      'add-pattern-not-registered',
      "Unable to add pattern because the user does not have role 'registered'",
    );
  } else {
    // user must not have reached the limit on number of patterns
    const numberOfPatterns = await Patterns.find({
      createdBy: userId,
    }).countAsync();

    const limits = [];
    const userRoles = await Roles.getRolesForUserAsync(userId);
    userRoles.forEach((role) => {
      if (ROLE_LIMITS[role]) {
        limits.push(ROLE_LIMITS[role].maxPatternsPerUser);
      }
    });

    const limit = Math.max(...limits); // user can create the largest number of patterns of any role they have

    if (numberOfPatterns >= limit) {
      error = new Meteor.Error(
        'add-pattern-too-many-patterns',
        'Unable to add pattern because the user has reached the pattern limit',
      );
    }
  }

  return {
    error,
    value: !error,
  };
};

// check whether the current logged in user can add an image to a pattern
export const checkUserCanAddPatternImage = async (
  patternId,
  userId,
  { returnLimit = false } = {},
) => {
  let error;
  let limit;

  // user must be logged in
  if (!userId) {
    error = new Meteor.Error(
      'add-pattern-image-not-logged-in',
      'Unable to add pattern image because the user is not logged in',
    );
    // user must have role 'registered', which is automatically assigned when account is created
  } else if (!(await Roles.userIsInRoleAsync(userId, 'registered'))) {
    error = new Meteor.Error(
      'add-pattern-image-not-logged-in',
      "Unable to add pattern image because the user does not have role 'registered'",
    );
  } else {
    const pattern = await Patterns.findOneAsync({ _id: patternId });

    if (!pattern) {
      error = new Meteor.Error(
        'add-pattern-image-not-found',
        'Unable to add pattern image because the pattern was not found',
      );
    } else if (pattern.createdBy !== userId) {
      error = new Meteor.Error(
        'add-pattern-image-not-created-by-user',
        'Unable to add pattern image because the pattern was not created by the current logged in user',
      );
    } else {
      // user must not have reached the limit on number of images for this pattern
      const numberOfImages = await PatternImages.find({
        patternId,
      }).countAsync();

      const limits = [];
      const userRoles = await Roles.getRolesForUserAsync(userId);
      userRoles.forEach((role) => {
        if (ROLE_LIMITS[role]) {
          limits.push(ROLE_LIMITS[role].maxImagesPerPattern);
        }
      });

      limit = Math.max(...limits); // user can create the largest number of images of any role they have

      if (numberOfImages >= limit) {
        error = new Meteor.Error(
          'add-image-too-many-images',
          'Unable to add image because the user has reached the image limit for the pattern',
        );
      }
    }
  }

  const result = {
    error,
    value: !error,
  };

  return returnLimit ? { ...result, limit } : result;
};

// check whether the current logged in user can create a color book
// this may be a new color book, or a copy
export const checkCanCreateColorBook = async (userId) => {
  // user must be logged in
  let error;

  if (!userId) {
    error = new Meteor.Error(
      'add-color-book-not-logged-in',
      'Unable to add color book because the user is not logged in',
    );
  } else if (!(await Roles.userIsInRoleAsync(userId, 'registered'))) {
    // user must have role 'registered', which is automatically assigned when account is created
    error = new Meteor.Error(
      'add-color-book-not-registered',
      "Unable to add color book because the user does not have role 'registered'",
    );
  } else {
    // user must not have reached the limit on number of color books
    const numberOfColorBooks = await ColorBooks.find({
      createdBy: userId,
    }).countAsync();

    const limits = [];
    const userRoles = await Roles.getRolesForUserAsync(userId);
    userRoles.forEach((role) => {
      if (ROLE_LIMITS[role]) {
        limits.push(ROLE_LIMITS[role].maxColorBooksPerUser);
      }
    });

    const limit = Math.max(...limits); // user can create the largest number of color books of any role they have

    if (numberOfColorBooks >= limit) {
      error = new Meteor.Error(
        'add-color-book-too-many-color-books',
        'Unable to add color book because the user has reached the color book limit',
      );
    }
  }

  return {
    error,
    value: !error,
  };
};

export const updatePublicPatternsCountForUser = async (_id) => {
  const publicPatternsCount = await Patterns.find({
    $and: [{ isPublic: { $eq: true } }, { createdBy: _id }],
  }).countAsync();

  await Meteor.users.updateAsync(
    { _id },
    {
      $set: { publicPatternsCount },
    },
  );
};

export const updatePublicPatternsCountForSet = async (_id) => {
  const set = await Sets.findOneAsync({ _id });
  const publicPatternsCount = await Patterns.find({
    $and: [{ isPublic: { $eq: true } }, { _id: { $in: set.patterns } }],
  }).countAsync();

  await Sets.updateAsync(
    { _id },
    {
      $set: { publicPatternsCount },
    },
  );
};

export const updatePublicColorBooksCount = async (_id) => {
  const publicColorBooksCount = await ColorBooks.find({
    $and: [{ isPublic: { $eq: true } }, { createdBy: _id }],
  }).countAsync();

  await Meteor.users.updateAsync(
    { _id },
    {
      $set: { publicColorBooksCount },
    },
  );
};

// update the public sets count of a user
export const updatePublicSetsCount = async (userId) => {
  const publicSetsCount = await Sets.find({
    $and: [{ publicPatternsCount: { $gt: 0 } }, { createdBy: userId }],
  }).countAsync();

  await Meteor.users.updateAsync(
    { _id: userId },
    {
      $set: { publicSetsCount },
    },
  );
};

// for an array of set ids, update the public set count of each owner
export const updateMultiplePublicSetsCount = async (setIds) => {
  if (setIds) {
    await asyncForEach(setIds, async (setId) => {
      const set = await Sets.findOneAsync({ _id: setId });
      if (set) {
        await updatePublicSetsCount(set.createdBy);
      }
    });
  }
};

export const getPatternFilter = ({
  filterHasIdlePicks,
  filterHasMissedHole,
  filterIsTwistNeutral,
  filterHoles,
  filterMaxColors,
  filterMaxTablets,
  filterMinColors,
  filterMinTablets,
  filterPatternTypes,
  filterWillRepeat,
}) => {
  check(filterHasIdlePicks, Match.Maybe(Boolean));
  check(filterHasMissedHole, Match.Maybe(Boolean));
  check(filterIsTwistNeutral, Match.Maybe(Boolean));
  check(filterHoles, Match.Maybe([patternFilterHoleCheck]));
  check(filterMaxColors, Match.Maybe(patternFilterColorCountCheck));
  check(filterMaxTablets, Match.Maybe(positiveIntegerCheck));
  check(filterMinColors, Match.Maybe(patternFilterColorCountCheck));
  check(filterMinTablets, Match.Maybe(positiveIntegerCheck));
  check(filterPatternTypes, Match.Maybe([patternFilterTypeCheck]));
  check(filterWillRepeat, Match.Maybe(Boolean));

  // max and min must be integers between 1 and MAX_TABLETS
  let min = 1;
  if (filterMinTablets) {
    min = Math.max(filterMinTablets, 1);
  }
  min = Math.min(min, MAX_TABLETS);

  let max = MAX_TABLETS;
  if (filterMaxTablets) {
    max = Math.min(filterMaxTablets, MAX_TABLETS);
  }
  max = Math.max(max, 1);

  const selector = [
    { numberOfTablets: { $gte: min } },
    { numberOfTablets: { $lte: max } },
  ];

  if (filterMinColors !== undefined) {
    selector.push({ threadColorCount: { $gte: filterMinColors } });
  }

  if (filterMaxColors !== undefined) {
    selector.push({ threadColorCount: { $lte: filterMaxColors } });
  }

  if (filterHasMissedHole) {
    selector.push({ hasMissedHole: true });
  }

  if (filterHasIdlePicks) {
    selector.push({ hasIdlePicks: true });
  }

  if (filterIsTwistNeutral) {
    selector.push({ isTwistNeutral: true });
  }

  if (filterWillRepeat) {
    selector.push({ willRepeat: true });
  }

  if (filterHoles && filterHoles.length > 0) {
    selector.push({ holes: { $in: filterHoles } });
  }

  if (filterPatternTypes && filterPatternTypes.length > 0) {
    selector.push({ patternType: { $in: filterPatternTypes } });
  }

  return {
    $and: selector,
  };
};

export const getPatternQuery = async ({
  viewerId,
  userId,
  filterHasIdlePicks,
  filterHasMissedHole,
  filterIsTwistNeutral,
  filterHoles,
  filterMaxColors,
  filterMaxTablets,
  filterMinColors,
  filterMinTablets,
  filterPatternTypes,
  filterWillRepeat,
  searchTerm,
}) => {
  const patternFilter = getPatternFilter({
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
  });
  const patternSearchFilter = getPatternSearchFilter(searchTerm);
  const selector = [
    getPatternPermissionQuery(viewerId),
    patternFilter,
    patternSearchFilter,
  ];

  if (userId) {
    selector.push({ createdBy: userId });
  }

  return { $and: selector };
};

export const setupOrientations = ({
  doubleFacedOrientations,
  patternType,
  tablets,
  templateTypeDef,
}) => {
  // most patterns have tablets all oriented the same
  const orientationsForPattern = new Array(tablets).fill(DEFAULT_ORIENTATION);

  if (templateTypeDef) {
    const { orientations } = templateTypeDef;
    const templateChartTablets = orientations.length;

    for (let i = 0; i < tablets; i += 1) {
      orientationsForPattern[i] = orientations[i % templateChartTablets];
    }
  } else if (patternType === 'doubleFaced') {
    for (let i = 0; i < tablets; i += 1) {
      orientationsForPattern[i] = getDoubleFacedOrientation({
        tablet: i,
        doubleFacedOrientations,
      });
    }
  }

  return orientationsForPattern;
};

export const setupDoubleFacedThreading = ({ holes, numberOfTablets }) => {
  // double faced threading is set up with two colours in a repeating pattern
  // all tablets are the same

  const threadingForNewTablets = [];

  for (let i = 0; i < holes; i += 1) {
    const threadingForHole = [];

    for (let j = 0; j < numberOfTablets; j += 1) {
      const colorRole = DOUBLE_FACED_THREADING[i];

      threadingForHole.push(
        colorRole === 'F' ? DOUBLE_FACED_FOREGROUND : DOUBLE_FACED_BACKGROUND,
      );
    }

    threadingForNewTablets.push(threadingForHole);
  }

  return threadingForNewTablets;
};

export const setupTwillThreading = ({
  holes,
  startTablet,
  numberOfTablets,
}) => {
  // broken twill threading is set up with two colours in a repeating pattern
  // this returns twill threading from a specified start tablet onwards
  // useful when inserting tablets; the return is all tablets from the insertion onwards

  const threadingForNewTablets = [];

  for (let i = 0; i < holes; i += 1) {
    const threadingForHole = [];

    for (let j = 0; j < numberOfTablets - startTablet; j += 1) {
      const positionInThreadingSequence = j + startTablet;
      const colorRole =
        BROKEN_TWILL_THREADING[i][positionInThreadingSequence % holes];

      threadingForHole.push(
        colorRole === 'F' ? BROKEN_TWILL_FOREGROUND : BROKEN_TWILL_BACKGROUND,
      );
    }

    threadingForNewTablets.push(threadingForHole);
  }

  return threadingForNewTablets;
};

// build a string to be written to the Nginx log
// suitable for parsing by a fail2ban filter
// may be an error like login failure
// or an action we need to monitor like registering a new user
export const buildServerLogText = async (text) => {
  if (Meteor.isTest) {
    return `${moment(new Date()).format(
      'YYYY/MM/DD HH:mm:ss',
    )} ${text}, client: local.testing, host: "local.testing"`;
  }

  const connection = await Meteor.callAsync('auth.getClientConnection');

  return `${moment(new Date()).format(
    'YYYY/MM/DD HH:mm:ss',
  )} ${text}, client: ${connection.clientAddress}, host: "${
    connection.httpHeaders.host
  }"`;
};

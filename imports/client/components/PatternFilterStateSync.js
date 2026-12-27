import { useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { connect } from 'react-redux';
import { createSelector } from 'reselect';
import { useLocation } from '../modules/reactRouter';
import { setPatternFilters } from '../modules/pattern';
import { useRouterHistory } from '../modules/routerCompat';
import {
  getPatternFilterFormValues,
  mergePatternFilterQuery,
  parsePatternFilterQuery,
} from '../modules/patternPage';

const PatternFilterStateSync = ({ dispatch, patternFilterValues }) => {
  const history = useRouterHistory();
  const location = useLocation();
  const lastLocationKey = useRef(null);
  const previousPathname = useRef(null);

  useLayoutEffect(() => {
    const locationKey =
      location.key || `${location.pathname}${location.search}`;
    if (lastLocationKey.current === locationKey) {
      return;
    }
    lastLocationKey.current = locationKey;

    const pathnameChanged = previousPathname.current !== location.pathname;
    previousPathname.current = location.pathname;

    // POP restores the URL snapshot; PUSH starts with Redux state and overlays query values.
    if (history.action === 'POP') {
      dispatch(setPatternFilters(parsePatternFilterQuery(location.search)));
      return;
    }

    if (history.action === 'PUSH' || pathnameChanged) {
      const filters = parsePatternFilterQuery(
        location.search,
        patternFilterValues,
      );
      dispatch(setPatternFilters(filters));

      const search = mergePatternFilterQuery(location.search, filters, {
        resetPage: pathnameChanged,
      });

      if (search !== location.search) {
        history.replace({
          pathname: location.pathname,
          search,
          hash: location.hash,
        });
      }
    }
  }, [
    dispatch,
    history,
    location.hash,
    location.key,
    location.pathname,
    location.search,
    patternFilterValues,
  ]);

  return null;
};

PatternFilterStateSync.propTypes = {
  dispatch: PropTypes.func.isRequired,
  patternFilterValues: PropTypes.objectOf(PropTypes.any).isRequired,
};

const selectPatternFilterFormValues = createSelector(
  (state) => state.pattern.patternSearchTerm,
  (state) => state.pattern.filterHasIdlePicks,
  (state) => state.pattern.filterHasMissedHole,
  (state) => state.pattern.filterIsTwistNeutral,
  (state) => state.pattern.filterHoles,
  (state) => state.pattern.filterMaxColors,
  (state) => state.pattern.filterMaxTablets,
  (state) => state.pattern.filterMinColors,
  (state) => state.pattern.filterMinTablets,
  (state) => state.pattern.filterPatternTypes,
  (state) => state.pattern.filterWillRepeat,
  (
    patternSearchTerm,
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
  ) =>
    getPatternFilterFormValues({
      patternSearchTerm,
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
    }),
);

function mapStateToProps(state) {
  return {
    patternFilterValues: selectPatternFilterFormValues(state),
  };
}

export default connect(mapStateToProps)(PatternFilterStateSync);

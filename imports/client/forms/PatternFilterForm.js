// filter a paginated list

import React, { useEffect, useRef } from 'react';
import { Button, Col, Row } from 'reactstrap';
import { useFormik } from 'formik';
import PropTypes from 'prop-types';
import { connect } from 'react-redux';
import { useHistory, useLocation } from 'react-router-dom';
import queryString from 'query-string';
import validateInteger from '../modules/validateInteger';
import {
  updateFilterHasIdlePicks,
  updateFilterHasMissedHole,
  updateFilterHoles,
  updateFilterIsTwistNeutral,
  updateFilterMaxColors,
  updateFilterMaxTablets,
  updateFilterMinColors,
  updateFilterMinTablets,
  updateFilterPatternTypes,
  updateFilterWillRepeat,
  updateFilterRemove,
} from '../modules/pattern';
import { changePage } from '../modules/page';
import {
  ALLOWED_HOLES,
  ALLOWED_PATTERN_TYPES,
  DEFAULT_PALETTE,
  MAX_TABLETS,
} from '../../modules/parameters';
import './PatternFilterForm.scss';

// timeouts enable a form that updates immediately on change, with no submit button, but validates before submitting
// setFieldValue is async: also we want to wait for the user to stop typing

const PatternFilterForm = (props) => {
  const {
    dispatch,
    filterHasIdlePicks = false,
    filterHasMissedHole = false,
    filterHoles = [],
    filterPatternTypes = [],
    isTwistNeutral,
    maxColors,
    maxTablets,
    minColors,
    minTablets,
    willRepeat,
  } = props;
  const history = useHistory();
  const location = useLocation();
  const searchTimeout = useRef(null);
  const parsedQuery = queryString.parse(location.search);
  const searchTerm =
    typeof parsedQuery.search === 'string' ? parsedQuery.search : '';

  const updateSearchInUrl = (value) => {
    const query = queryString.parse(history.location.search);
    const normalizedValue = value.trim();

    if (normalizedValue) {
      query.search = normalizedValue;
    } else {
      delete query.search;
    }

    query.page = 1;
    history.replace({
      pathname: history.location.pathname,
      search: `?${queryString.stringify(query)}`,
      hash: history.location.hash,
    });
  };

  useEffect(
    () => () => {
      if (searchTimeout.current) {
        clearTimeout(searchTimeout.current);
      }
    },
    [],
  );

  const validate = (values) => {
    const errors = {};

    const minTabletsError = validateInteger({
      max: MAX_TABLETS,
      min: 1,
      required: false,
      value: values.minTablets,
    });

    if (minTabletsError) {
      errors.minTablets = minTabletsError;
    }

    const maxTabletsError = validateInteger({
      max: MAX_TABLETS,
      min: 1,
      required: false,
      value: values.maxTablets,
    });

    if (maxTabletsError) {
      errors.maxTablets = maxTabletsError;
    }

    if (values.maxTablets && values.maxTablets <= values.minTablets) {
      errors.maxTablets = 'Must be > minimum tablets';
    }

    const minColorsError = validateInteger({
      max: DEFAULT_PALETTE.length,
      min: 0,
      required: false,
      value: values.minColors,
    });

    if (minColorsError) {
      errors.minColors = minColorsError;
    }

    const maxColorsError = validateInteger({
      max: DEFAULT_PALETTE.length,
      min: 0,
      required: false,
      value: values.maxColors,
    });

    if (maxColorsError) {
      errors.maxColors = maxColorsError;
    }

    if (
      values.maxColors !== '' &&
      values.minColors !== '' &&
      Number(values.maxColors) < Number(values.minColors)
    ) {
      errors.maxColors = 'Must be >= minimum colours';
    }

    return errors;
  };

  const formik = useFormik({
    initialValues: {
      minTablets: minTablets || '',
      maxTablets: maxTablets || '',
      minColors: minColors ?? '',
      maxColors: maxColors ?? '',
      willRepeat,
      filterHasIdlePicks,
      filterHasMissedHole,
      isTwistNeutral,
      filterHoles,
      filterPatternTypes,
      searchTerm,
    },
    enableReinitialize: true,
    validate,
    onSubmit: (values) => {
      if (searchTimeout.current) {
        clearTimeout(searchTimeout.current);
      }

      updateSearchInUrl(values.searchTerm);
      dispatch(
        updateFilterIsTwistNeutral(values.isTwistNeutral, values.searchTerm),
      );
      dispatch(updateFilterMinTablets(values.minTablets, values.searchTerm));
      dispatch(updateFilterMaxTablets(values.maxTablets, values.searchTerm));
      dispatch(updateFilterMinColors(values.minColors, values.searchTerm));
      dispatch(updateFilterMaxColors(values.maxColors, values.searchTerm));
      dispatch(updateFilterWillRepeat(values.willRepeat, values.searchTerm));
      dispatch(
        updateFilterHasMissedHole(
          values.filterHasMissedHole,
          values.searchTerm,
        ),
      );
      dispatch(
        updateFilterHasIdlePicks(values.filterHasIdlePicks, values.searchTerm),
      );
    },
  });

  const filterActive =
    Boolean(formik.values.searchTerm.trim()) ||
    (maxTablets !== undefined && maxTablets !== null) ||
    (minTablets !== undefined && minTablets !== null) ||
    (maxColors !== undefined && maxColors !== null) ||
    (minColors !== undefined && minColors !== null) ||
    isTwistNeutral ||
    willRepeat ||
    filterHasIdlePicks ||
    filterHasMissedHole ||
    filterHoles.length > 0 ||
    filterPatternTypes.length > 0;

  const { setFieldValue } = formik;

  const handleChangeFeatureFilter = (fieldName, updateFilter) => (e) => {
    const { checked } = e.target;

    setFieldValue(fieldName, checked);
    updateSearchInUrl(formik.values.searchTerm);
    dispatch(updateFilter(checked, formik.values.searchTerm));
  };

  const handleChangeFilterHasMissedHole = handleChangeFeatureFilter(
    'filterHasMissedHole',
    updateFilterHasMissedHole,
  );
  const handleChangeFilterHasIdlePicks = handleChangeFeatureFilter(
    'filterHasIdlePicks',
    updateFilterHasIdlePicks,
  );

  const applyMultiSelectFilter = (fieldName, values, updateFilter) => {
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    setFieldValue(fieldName, values);
    updateSearchInUrl(formik.values.searchTerm);
    dispatch(updateFilter(values, formik.values.searchTerm));
  };

  const handleChangeFilterHoles = (e) => {
    const hole = Number(e.target.value);
    const selectedHoles = formik.values.filterHoles.includes(hole)
      ? formik.values.filterHoles.filter((value) => value !== hole)
      : [...formik.values.filterHoles, hole];

    applyMultiSelectFilter('filterHoles', selectedHoles, updateFilterHoles);
  };

  const handleChangeFilterPatternTypes = (e) => {
    const { value } = e.target;
    const selectedPatternTypes = formik.values.filterPatternTypes.includes(
      value,
    )
      ? formik.values.filterPatternTypes.filter(
          (patternType) => patternType !== value,
        )
      : [...formik.values.filterPatternTypes, value];

    applyMultiSelectFilter(
      'filterPatternTypes',
      selectedPatternTypes,
      updateFilterPatternTypes,
    );
  };

  const setFilterTimeout = () => {
    clearTimeout(global.tabletFilterTimeout);

    global.tabletFilterTimeout = setTimeout(() => {
      formik.handleSubmit();
    }, 1000);
  };

  const handleChangeSearch = (e) => {
    const { value } = e.target;

    setFieldValue('searchTerm', value);
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }
    searchTimeout.current = setTimeout(() => {
      updateSearchInUrl(value);
    }, 500);
  };

  const handleChangeMinTablets = (e) => {
    const { value } = e.target;

    setFieldValue('minTablets', value);
    setFilterTimeout();
  };

  const handleClearSearchAndFilters = () => {
    // it doesn't seem to be possible to set the input values to null or undefined
    // so use empty string for when no value is specified
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
      searchTimeout.current = null;
    }
    clearTimeout(global.tabletFilterTimeout);
    updateSearchInUrl('');
    setFieldValue('minTablets', '');
    setFieldValue('maxTablets', '');
    setFieldValue('minColors', '');
    setFieldValue('maxColors', '');
    setFieldValue('isTwistNeutral', false);
    setFieldValue('willRepeat', false);
    setFieldValue('filterHasMissedHole', false);
    setFieldValue('filterHasIdlePicks', false);
    setFieldValue('filterHoles', []);
    setFieldValue('filterPatternTypes', []);
    setFieldValue('searchTerm', '');
    dispatch(updateFilterRemove(''));
    dispatch(changePage(0, history));
  };

  const handleChangeMaxTablets = (e) => {
    const { value } = e.target;

    setFieldValue('maxTablets', value);
    setFilterTimeout();
  };

  const handleChangeMinColors = (e) => {
    const { value } = e.target;

    setFieldValue('minColors', value);
    setFilterTimeout();
  };

  const handleChangeMaxColors = (e) => {
    const { value } = e.target;

    setFieldValue('maxColors', value);
    setFilterTimeout();
  };

  const handleChangeWillRepeat = (e) => {
    const { checked } = e.target;

    setFieldValue('willRepeat', checked);
    formik.handleSubmit();
    //setFilterTimeout();
  };

  const handleChangeIsTwistNeutral = (e) => {
    const { checked } = e.target;

    setFieldValue('isTwistNeutral', checked);
    formik.handleSubmit();
    //setFilterTimeout();
  };

  // note firefox doesn't support the 'label' shorthand in option
  // https://bugzilla.mozilla.org/show_bug.cgi?id=40545#c11
  return (
    <section
      aria-labelledby='pattern-filter-title'
      className='pattern-filter-form'
    >
      <h3 className='pattern-filter-title' id='pattern-filter-title'>
        Search and filter
      </h3>
      <form onSubmit={formik.handleSubmit}>
        <Row className='pattern-search-row'>
          <Col className='pattern-search-controls' lg='12'>
            <label htmlFor='patternSearch'>Search:</label>
            <input
              aria-label='Search by name or tag'
              className='form-control pattern-search-input'
              id='patternSearch'
              name='searchTerm'
              onChange={handleChangeSearch}
              placeholder='Search names and tags'
              type='search'
              value={formik.values.searchTerm}
            />
          </Col>
        </Row>
        <Row className='pattern-filter-options-row'>
          <Col lg='12'>
            <div className='filter-checkbox'>
              <label className='checkbox-label' htmlFor='isTwistNeutral'>
                <input
                  checked={formik.values.isTwistNeutral}
                  id='isTwistNeutral'
                  name='isTwistNeutral'
                  onBlur={formik.handleBlur}
                  onChange={handleChangeIsTwistNeutral}
                  type='checkbox'
                />
                <div className='checkbox-name'>
                  Only show patterns that are twist neutral
                </div>
              </label>
            </div>
          </Col>
        </Row>
        <Row>
          <Col lg='12'>
            <div className='filter-checkbox'>
              <label className='checkbox-label' htmlFor='willRepeat'>
                <input
                  checked={
                    formik.values.isTwistNeutral || formik.values.willRepeat
                  }
                  disabled={formik.values.isTwistNeutral && 'disabled'}
                  id='willRepeat'
                  name='willRepeat'
                  onBlur={formik.handleBlur}
                  onChange={handleChangeWillRepeat}
                  type='checkbox'
                />
                <div className='checkbox-name'>
                  Only show patterns that will repeat
                </div>
              </label>
            </div>
          </Col>
        </Row>
        <Row className='pattern-filter-options-row'>
          <Col lg='12'>
            <fieldset className='pattern-filter-options'>
              <legend>Pattern type:</legend>
              <div className='pattern-filter-option-list'>
                {ALLOWED_PATTERN_TYPES.map(({ displayName, name }) => (
                  <label
                    className='pattern-filter-option'
                    htmlFor={`filter-pattern-type-${name}`}
                    key={name}
                  >
                    <input
                      checked={formik.values.filterPatternTypes.includes(name)}
                      id={`filter-pattern-type-${name}`}
                      onChange={handleChangeFilterPatternTypes}
                      type='checkbox'
                      value={name}
                    />
                    {displayName}
                  </label>
                ))}
              </div>
            </fieldset>
          </Col>
        </Row>
        <Row className='pattern-filter-options-row'>
          <Col lg='12'>
            <fieldset className='pattern-filter-options'>
              <legend>Number of tablet holes:</legend>
              <div className='pattern-filter-option-list'>
                {ALLOWED_HOLES.map((hole) => (
                  <label
                    className='pattern-filter-option'
                    htmlFor={`filter-holes-${hole}`}
                    key={hole}
                  >
                    <input
                      checked={formik.values.filterHoles.includes(hole)}
                      id={`filter-holes-${hole}`}
                      onChange={handleChangeFilterHoles}
                      type='checkbox'
                      value={hole}
                    />
                    {hole}
                  </label>
                ))}
              </div>
            </fieldset>
          </Col>
        </Row>
        <Row className='form-group'>
          <Col lg='12'>
            Show patterns with between
            <label htmlFor='minTablets'>
              Minimum tablets
              <input
                className={`form-control ${
                  formik.touched.minTablets && formik.errors.minTablets
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Min'
                id='minTablets'
                max={MAX_TABLETS}
                min='1'
                name='minTablets'
                type='number'
                onChange={handleChangeMinTablets}
                onBlur={formik.handleBlur}
                value={formik.values.minTablets}
              />
              {formik.touched.minTablets && formik.errors.minTablets ? (
                <div className='invalid-feedback invalid'>
                  {formik.errors.minTablets}
                </div>
              ) : null}
            </label>
            and
            <label htmlFor='maxTablets'>
              Maximum tablets
              <input
                className={`form-control ${
                  formik.touched.maxTablets && formik.errors.maxTablets
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Max'
                id='maxTablets'
                max={MAX_TABLETS}
                min='1'
                name='maxTablets'
                type='number'
                onChange={handleChangeMaxTablets}
                onBlur={formik.handleBlur}
                value={formik.values.maxTablets}
              />
              {formik.touched.maxTablets && formik.errors.maxTablets ? (
                <div className='invalid-feedback invalid'>
                  {formik.errors.maxTablets}
                </div>
              ) : null}
            </label>
            tablets
          </Col>
        </Row>
        <Row className='form-group'>
          <Col lg='12'>
            Show patterns with between
            <label htmlFor='minColors'>
              Minimum colours
              <input
                className={`form-control ${
                  formik.touched.minColors && formik.errors.minColors
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Min'
                id='minColors'
                max={DEFAULT_PALETTE.length}
                min='0'
                name='minColors'
                type='number'
                onChange={handleChangeMinColors}
                onBlur={formik.handleBlur}
                value={formik.values.minColors}
              />
              {formik.touched.minColors && formik.errors.minColors ? (
                <div className='invalid-feedback invalid'>
                  {formik.errors.minColors}
                </div>
              ) : null}
            </label>
            and
            <label htmlFor='maxColors'>
              Maximum colours
              <input
                className={`form-control ${
                  formik.touched.maxColors && formik.errors.maxColors
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Max'
                id='maxColors'
                max={DEFAULT_PALETTE.length}
                min='0'
                name='maxColors'
                type='number'
                onChange={handleChangeMaxColors}
                onBlur={formik.handleBlur}
                value={formik.values.maxColors}
              />
              {formik.touched.maxColors && formik.errors.maxColors ? (
                <div className='invalid-feedback invalid'>
                  {formik.errors.maxColors}
                </div>
              ) : null}
            </label>
            colours
          </Col>
        </Row>
        <Row className='pattern-filter-options-row'>
          <Col lg='12'>
            <fieldset className='pattern-filter-options'>
              <legend>Only show patterns with:</legend>
              <div className='pattern-filter-option-list'>
                <label
                  className='pattern-filter-option'
                  htmlFor='filter-has-missed-hole'
                >
                  <input
                    checked={formik.values.filterHasMissedHole}
                    id='filter-has-missed-hole'
                    onChange={handleChangeFilterHasMissedHole}
                    type='checkbox'
                  />
                  Missed hole
                </label>
                <label
                  className='pattern-filter-option'
                  htmlFor='filter-has-idle-picks'
                >
                  <input
                    checked={formik.values.filterHasIdlePicks}
                    id='filter-has-idle-picks'
                    onChange={handleChangeFilterHasIdlePicks}
                    type='checkbox'
                  />
                  Idling
                </label>
              </div>
            </fieldset>
          </Col>
        </Row>
        <Row className='pattern-filter-actions-row'>
          <Col lg='12'>
            <div className='controls'>
              <Button
                color='secondary'
                disabled={!filterActive}
                onClick={handleClearSearchAndFilters}
                type='button'
              >
                Clear search &amp; filters
              </Button>
              <Button type='submit' color='primary'>
                Update
              </Button>
            </div>
          </Col>
        </Row>
      </form>
    </section>
  );
};

// It seems that the submit button must exist, or validation doesn't happen. As we want filters to update immediately, the buttons is hidden in css.

PatternFilterForm.propTypes = {
  dispatch: PropTypes.func.isRequired,
  filterHasIdlePicks: PropTypes.bool,
  filterHasMissedHole: PropTypes.bool,
  filterHoles: PropTypes.arrayOf(PropTypes.number),
  filterPatternTypes: PropTypes.arrayOf(PropTypes.string),
  isTwistNeutral: PropTypes.bool,
  maxColors: PropTypes.number,
  maxTablets: PropTypes.number,
  minColors: PropTypes.number,
  minTablets: PropTypes.number,
  willRepeat: PropTypes.bool,
};

function mapStateToProps(state) {
  const {
    filterIsTwistNeutral,
    filterHasIdlePicks,
    filterHasMissedHole,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
  } = state.pattern;

  return {
    isTwistNeutral: filterIsTwistNeutral,
    filterHasIdlePicks,
    filterHasMissedHole,
    filterHoles,
    maxColors: filterMaxColors,
    maxTablets: filterMaxTablets,
    minColors: filterMinColors,
    minTablets: filterMinTablets,
    filterPatternTypes,
    willRepeat: filterWillRepeat,
  };
}

export default connect(mapStateToProps)(PatternFilterForm);

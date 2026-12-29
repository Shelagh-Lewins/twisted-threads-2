// filter a paginated list

import React, { useEffect, useRef } from 'react';
import { Button, Col, Row } from 'react-bootstrap';
import { useFormik } from 'formik';
import PropTypes from 'prop-types';
import { connect } from 'react-redux';
import validateInteger from '../modules/validateInteger';
import { setPatternFilters, updateFilterRemove } from '../modules/pattern';
import { mergePatternFilterQuery } from '../modules/patternPage';
import { useRouterHistory } from '../modules/routerCompat';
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
    searchTerm,
    willRepeat,
  } = props;
  const history = useRouterHistory();
  const filterTimeout = useRef(null);

  const updateSearchInUrl = (filters) => {
    const search = mergePatternFilterQuery(history.location.search, filters, {
      resetPage: true,
    });
    history.replace({
      pathname: history.location.pathname,
      search,
      hash: history.location.hash,
    });
  };

  useEffect(
    () => () => {
      if (filterTimeout.current) {
        clearTimeout(filterTimeout.current);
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

    if (
      values.maxTablets !== '' &&
      values.minTablets !== '' &&
      Number(values.maxTablets) < Number(values.minTablets)
    ) {
      errors.maxTablets = 'Must be >= minimum tablets';
    }

    const minColorsError = validateInteger({
      max: DEFAULT_PALETTE.length,
      min: 1,
      required: false,
      value: values.minColors,
    });

    if (minColorsError) {
      errors.minColors = minColorsError;
    }

    const maxColorsError = validateInteger({
      max: DEFAULT_PALETTE.length,
      min: 1,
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
      if (filterTimeout.current) {
        clearTimeout(filterTimeout.current);
      }

      dispatch(setPatternFilters(values));
      updateSearchInUrl(values);
    },
  });

  const filterActive =
    Boolean(formik.values.searchTerm.trim()) ||
    formik.values.maxTablets !== '' ||
    formik.values.minTablets !== '' ||
    formik.values.maxColors !== '' ||
    formik.values.minColors !== '' ||
    formik.values.isTwistNeutral ||
    formik.values.willRepeat ||
    formik.values.filterHasIdlePicks ||
    formik.values.filterHasMissedHole ||
    formik.values.filterHoles.length > 0 ||
    formik.values.filterPatternTypes.length > 0;

  const { setFieldValue } = formik;

  const applyFilter = (fieldName, value) => {
    setFieldValue(fieldName, value);
    setFilterTimeout(0);
  };

  const handleChangeFilterHasMissedHole = (event) =>
    applyFilter('filterHasMissedHole', event.target.checked);
  const handleChangeFilterHasIdlePicks = (event) =>
    applyFilter('filterHasIdlePicks', event.target.checked);

  const handleChangeFilterHoles = (e) => {
    const hole = Number(e.target.value);
    const selectedHoles = formik.values.filterHoles.includes(hole)
      ? formik.values.filterHoles.filter((value) => value !== hole)
      : [...formik.values.filterHoles, hole];

    applyFilter('filterHoles', selectedHoles);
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

    applyFilter('filterPatternTypes', selectedPatternTypes);
  };

  const setFilterTimeout = (delay = 1000) => {
    clearTimeout(filterTimeout.current);
    filterTimeout.current = setTimeout(formik.submitForm, delay);
  };

  const handleChangeSearch = (e) => {
    const { value } = e.target;

    setFieldValue('searchTerm', value);
    setFilterTimeout(500);
  };

  const handleChangeMinTablets = (e) => {
    const { value } = e.target;

    setFieldValue('minTablets', value);
    setFilterTimeout();
  };

  const handleClearSearchAndFilters = () => {
    // it doesn't seem to be possible to set the input values to null or undefined
    // so use empty string for when no value is specified
    if (filterTimeout.current) {
      clearTimeout(filterTimeout.current);
      filterTimeout.current = null;
    }
    updateSearchInUrl({});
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
    dispatch(updateFilterRemove());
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

    applyFilter('willRepeat', checked);
  };

  const handleChangeIsTwistNeutral = (e) => {
    const { checked } = e.target;

    applyFilter('isTwistNeutral', checked);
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
          <Col className='pattern-search-controls' lg={12}>
            <label htmlFor='patternSearch'>Search:</label>
            <input
              aria-label='Search by name or tag'
              className={`form-control pattern-search-input ${
                formik.values.searchTerm.trim() ? 'filter-active' : ''
              }`}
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
          <Col lg={12}>
            <div className='filter-checkbox'>
              <label
                className={`checkbox-label ${
                  formik.values.isTwistNeutral ? 'filter-active' : ''
                }`}
                htmlFor='isTwistNeutral'
              >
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
          <Col lg={12}>
            <div className='filter-checkbox'>
              <label
                className={`checkbox-label ${
                  formik.values.isTwistNeutral || formik.values.willRepeat
                    ? 'filter-active'
                    : ''
                }`}
                htmlFor='willRepeat'
              >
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
          <Col lg={12}>
            <fieldset className='pattern-filter-options'>
              <legend>Pattern type:</legend>
              <div className='pattern-filter-option-list'>
                {ALLOWED_PATTERN_TYPES.map(({ displayName, name }) => (
                  <label
                    className={`pattern-filter-option ${
                      formik.values.filterPatternTypes.includes(name)
                        ? 'filter-active'
                        : ''
                    }`}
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
          <Col lg={12}>
            <fieldset className='pattern-filter-options'>
              <legend>Number of tablet holes:</legend>
              <div className='pattern-filter-option-list'>
                {ALLOWED_HOLES.map((hole) => (
                  <label
                    className={`pattern-filter-option ${
                      formik.values.filterHoles.includes(hole)
                        ? 'filter-active'
                        : ''
                    }`}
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
          <Col lg={12}>
            Show patterns with between
            <label htmlFor='minTablets'>
              Minimum tablets
              <input
                className={`form-control ${
                  formik.values.minTablets !== '' ? 'filter-active' : ''
                } ${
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
                  formik.values.maxTablets !== '' ? 'filter-active' : ''
                } ${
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
          <Col lg={12}>
            Show patterns with between
            <label htmlFor='minColors'>
              Minimum colours
              <input
                className={`form-control ${
                  formik.values.minColors !== '' ? 'filter-active' : ''
                } ${
                  formik.touched.minColors && formik.errors.minColors
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Min'
                id='minColors'
                max={DEFAULT_PALETTE.length}
                min='1'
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
                  formik.values.maxColors !== '' ? 'filter-active' : ''
                } ${
                  formik.touched.maxColors && formik.errors.maxColors
                    ? 'is-invalid'
                    : ''
                }`}
                placeholder='Max'
                id='maxColors'
                max={DEFAULT_PALETTE.length}
                min='1'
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
          <Col lg={12}>
            <fieldset className='pattern-filter-options'>
              <legend>Only show patterns with:</legend>
              <div className='pattern-filter-option-list'>
                <label
                  className={`pattern-filter-option ${
                    formik.values.filterHasMissedHole ? 'filter-active' : ''
                  }`}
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
                  className={`pattern-filter-option ${
                    formik.values.filterHasIdlePicks ? 'filter-active' : ''
                  }`}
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
          <Col lg={12}>
            <div className='controls'>
              <Button
                variant='secondary'
                disabled={!filterActive}
                onClick={handleClearSearchAndFilters}
                type='button'
              >
                Clear search &amp; filters
              </Button>
              <Button type='submit' variant='primary'>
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
  searchTerm: PropTypes.string.isRequired,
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
    patternSearchTerm,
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
    searchTerm: patternSearchTerm,
    willRepeat: filterWillRepeat,
  };
}

export default connect(mapStateToProps)(PatternFilterForm);

import React, { useEffect, useRef } from 'react';
import { Button } from 'react-bootstrap';
import { useFormik } from 'formik';
import PropTypes from 'prop-types';
import validateInteger from '../modules/validateInteger';
import { ALLOWED_NUMBER_OF_TURNS } from '../../modules/parameters';
import './EditWeavingCellForm.scss';

// timeout enables a form that updates immediately on change, with no submit button, but validates before submitting
// setFieldValue is async: also we want to wait for the user to stop typing

const EditWeavingCellForm = (props) => {
  const { canEdit, handleSubmit, numberOfTurns } = props;

  const fragmentRef = useRef(null);

  useEffect(() => {
    if (!canEdit || document.activeElement.id === 'numberOfTurns') {
      return undefined;
    }

    const focusTimeout = setTimeout(() => {
      fragmentRef.current?.focus();
    }, 10);

    return () => clearTimeout(focusTimeout);
  }, [canEdit]);

  const validate = (values) => {
    const errors = {};

    const numberOfTurnsError = validateInteger({
      max: ALLOWED_NUMBER_OF_TURNS,
      min: 0,
      required: true,
      value: values.numberOfTurns,
    });

    if (numberOfTurnsError) {
      errors.numberOfTurns = numberOfTurnsError;
    }

    return errors;
  };

  const formik = useFormik({
    enableReinitialize: true,
    initialValues: {
      numberOfTurns: numberOfTurns,
    },
    validate,
    onSubmit: (values) => {
      handleSubmit(values.numberOfTurns);
    },
  });

  const { setFieldValue } = formik;

  const handleChangeNumberOfTurns = (e) => {
    const { value } = e.target;

    setFieldValue('numberOfTurns', value);

    clearTimeout(global.editWeavingCellTimeout);

    global.editWeavingCellTimeout = setTimeout(() => {
      formik.handleSubmit();
    }, 800);
  };

  // change initial values after selecting a different cell
  if (numberOfTurns !== formik.initialValues.numberOfTurns) {
    formik.resetForm({
      values: {
        numberOfTurns,
      },
    });
  }

  return (
    <div className='edit-weaving-cell-form edit-pattern-form'>
      <form onSubmit={formik.handleSubmit}>
        <div className='form-group'>
          <label htmlFor='numberOfTurns'>
            Number of turns:
            <input
              className={`form-control ${
                formik.touched.numberOfTurns && formik.errors.numberOfTurns
                  ? 'is-invalid'
                  : ''
              }`}
              disabled={!canEdit}
              placeholder='Pattern name'
              id='numberOfTurns'
              max={ALLOWED_NUMBER_OF_TURNS}
              min='0'
              name='numberOfTurns'
              ref={fragmentRef}
              type='number'
              onChange={handleChangeNumberOfTurns}
              onBlur={formik.handleBlur}
              value={formik.values.numberOfTurns}
            />
            {formik.touched.numberOfTurns && formik.errors.numberOfTurns ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.numberOfTurns}
              </div>
            ) : null}
          </label>
          <div className='controls'>
            <Button
              className='hidden'
              type='submit'
              variant='primary'
              disabled={!canEdit}
            >
              Update number of turns
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};

EditWeavingCellForm.propTypes = {
  canEdit: PropTypes.bool.isRequired,
  handleSubmit: PropTypes.func.isRequired,
  numberOfTurns: PropTypes.number.isRequired,
};

export default EditWeavingCellForm;

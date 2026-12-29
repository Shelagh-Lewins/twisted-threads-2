import React, { useState } from 'react';
import { Button, Col, Row } from 'react-bootstrap';
import { useFormik } from 'formik';
import PropTypes from 'prop-types';
import ShowPasswordCheckbox from './ShowPasswordCheckbox';

const validate = (values) => {
  const errors = {};

  if (!values.password) {
    errors.password = 'Required';
  } else if (/\s/.test(values.password)) {
    errors.password = 'Must not contain spaces';
  } else if (values.password.length < 8) {
    errors.password = 'Must be at least 8 characters';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Required';
  } else if (/\s/.test(values.confirmPassword)) {
    errors.confirmPassword = 'Must not contain spaces';
  } else if (values.confirmPassword.length < 8) {
    errors.confirmPassword = 'Must be at least 8 characters';
  } else if (values.password !== values.confirmPassword) {
    errors.confirmPassword = 'Passwords must match';
  }

  return errors;
};

const ResetPasswordForm = (props) => {
  const [showPassword, setShowPassword] = useState(false);
  const passwordType = showPassword ? 'text' : 'password';
  const formik = useFormik({
    initialValues: {
      confirmPassword: '',
      password: '',
    },
    validate,
    onSubmit: (values, { resetForm }) => {
      props.handleSubmit(values, {
        resetForm: () => {
          resetForm();
          setShowPassword(false);
        },
      });
    },
  });

  return (
    <form onSubmit={formik.handleSubmit}>
      <Row className='form-group'>
        <Col sm={6}>
          <label htmlFor='password'>
            New password
            <input
              className={`form-control ${
                formik.touched.password && formik.errors.password
                  ? 'is-invalid'
                  : ''
              }`}
              placeholder='New password'
              id='password'
              name='password'
              type={passwordType}
              spellCheck={false}
              autoCorrect='off'
              autoCapitalize='none'
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.password}
            />
            {formik.touched.password && formik.errors.password ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.password}
              </div>
            ) : null}
          </label>
        </Col>
      </Row>
      <Row className='form-group'>
        <Col sm={6}>
          <label htmlFor='confirmPassword'>
            Confirm password
            <input
              className={`form-control ${
                formik.touched.confirmPassword && formik.errors.confirmPassword
                  ? 'is-invalid'
                  : ''
              }`}
              placeholder='Confirm password'
              id='confirmPassword'
              name='confirmPassword'
              type={passwordType}
              spellCheck={false}
              autoCorrect='off'
              autoCapitalize='none'
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.confirmPassword}
            />
            {formik.touched.confirmPassword && formik.errors.confirmPassword ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.confirmPassword}
              </div>
            ) : null}
          </label>
        </Col>
      </Row>
      <ShowPasswordCheckbox checked={showPassword} onChange={setShowPassword} />
      <Button type='submit' variant='primary'>
        Reset password
      </Button>
    </form>
  );
};

ResetPasswordForm.propTypes = {
  handleSubmit: PropTypes.func.isRequired,
};

export default ResetPasswordForm;

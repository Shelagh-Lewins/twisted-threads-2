import React, { useState } from 'react';
import { Button, Col, Row } from 'react-bootstrap';
import { useFormik } from 'formik';
import PropTypes from 'prop-types';
import ShowPasswordCheckbox from './ShowPasswordCheckbox';

const validate = (values) => {
  const errors = {};

  if (!values.oldPassword) {
    errors.oldPassword = 'Required';
  } else if (/\s/.test(values.oldPassword)) {
    errors.oldPassword = 'Must not contain spaces';
  }

  if (!values.newPassword) {
    errors.newPassword = 'Required';
  } else if (/\s/.test(values.newPassword)) {
    errors.newPassword = 'Must not contain spaces';
  } else if (values.newPassword.length < 8) {
    errors.newPassword = 'Must be at least 8 characters';
  }

  if (!values.confirmNewPassword) {
    errors.confirmNewPassword = 'Required';
  } else if (/\s/.test(values.confirmNewPassword)) {
    errors.confirmNewPassword = 'Must not contain spaces';
  } else if (values.confirmNewPassword.length < 8) {
    errors.confirmNewPassword = 'Must be at least 8 characters';
  } else if (values.newPassword !== values.confirmNewPassword) {
    errors.confirmNewPassword = 'Passwords must match';
  }

  return errors;
};

const ChangePasswordForm = (props) => {
  const [showPassword, setShowPassword] = useState(false);
  const passwordType = showPassword ? 'text' : 'password';
  const formik = useFormik({
    initialValues: {
      confirmNewPassword: '',
      newPassword: '',
      oldPassword: '',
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
        <Col lg={12}>
          <label htmlFor='oldPassword'>
            Old password
            <input
              className={`form-control ${
                formik.touched.oldPassword && formik.errors.oldPassword
                  ? 'is-invalid'
                  : ''
              }`}
              placeholder='Old password'
              id='oldPassword'
              name='oldPassword'
              type={passwordType}
              spellCheck={false}
              autoCorrect='off'
              autoCapitalize='none'
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.oldPassword}
            />
            {formik.touched.oldPassword && formik.errors.oldPassword ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.oldPassword}
              </div>
            ) : null}
          </label>
        </Col>
      </Row>
      <Row className='form-group'>
        <Col lg={12}>
          <label htmlFor='newPassword'>
            New password
            <input
              className={`form-control ${
                formik.touched.newPassword && formik.errors.newPassword
                  ? 'is-invalid'
                  : ''
              }`}
              placeholder='New password'
              id='newPassword'
              name='newPassword'
              type={passwordType}
              spellCheck={false}
              autoCorrect='off'
              autoCapitalize='none'
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.newPassword}
            />
            {formik.touched.newPassword && formik.errors.newPassword ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.newPassword}
              </div>
            ) : null}
          </label>
        </Col>
      </Row>
      <Row className='form-group'>
        <Col lg={12}>
          <label htmlFor='confirmNewPassword'>
            Confirm password
            <input
              className={`form-control ${
                formik.touched.confirmNewPassword &&
                formik.errors.confirmNewPassword
                  ? 'is-invalid'
                  : ''
              }`}
              placeholder='Confirm password'
              id='confirmNewPassword'
              name='confirmNewPassword'
              type={passwordType}
              spellCheck={false}
              autoCorrect='off'
              autoCapitalize='none'
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.confirmNewPassword}
            />
            {formik.touched.confirmNewPassword &&
            formik.errors.confirmNewPassword ? (
              <div className='invalid-feedback invalid'>
                {formik.errors.confirmNewPassword}
              </div>
            ) : null}
          </label>
        </Col>
      </Row>
      <ShowPasswordCheckbox checked={showPassword} onChange={setShowPassword} />
      <Button type='submit' variant='primary'>
        Change password
      </Button>
    </form>
  );
};

ChangePasswordForm.propTypes = {
  handleSubmit: PropTypes.func.isRequired,
};

export default ChangePasswordForm;

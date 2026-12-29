import React, { useId } from 'react';
import { Form } from 'react-bootstrap';
import PropTypes from 'prop-types';

const ShowPasswordCheckbox = ({ checked, onChange }) => {
  const id = useId();

  return (
    <Form.Check
      className='mb-3'
      id={id}
      type='checkbox'
      label='Show password'
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
};

ShowPasswordCheckbox.propTypes = {
  checked: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
};

export default ShowPasswordCheckbox;

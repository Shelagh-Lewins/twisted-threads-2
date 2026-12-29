import React, { useContext } from 'react';
import { Alert, Button } from 'react-bootstrap';
import AppContext from '../modules/appContext';

export default function PatternLoadError() {
  const { retryPattern } = useContext(AppContext);

  return (
    <Alert variant='danger'>
      Unable to load the pattern.{' '}
      <Button variant='link' onClick={retryPattern}>
        Try again
      </Button>
    </Alert>
  );
}

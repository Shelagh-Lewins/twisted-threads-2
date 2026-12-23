import React, { Component } from 'react';
import { Button } from 'reactstrap';
import PropTypes from 'prop-types';

// Keeps a rendering error in one part of the page from unmounting the whole app.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    // eslint-disable-next-line no-console
    console.error(error);
  }

  render() {
    const { children } = this.props;
    const { hasError } = this.state;

    if (!hasError) {
      return children;
    }

    return (
      <div role='alert'>
        <p>Something went wrong displaying this page.</p>
        <Button color='primary' onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
}

ErrorBoundary.propTypes = {
  children: PropTypes.node,
};

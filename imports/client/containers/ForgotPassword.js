import React, { Component } from 'react';
import { Container, Row, Col } from 'react-bootstrap';
import { connect } from 'react-redux';
import PropTypes from 'prop-types';

import { forgotPassword, forgotPasswordEmailNotSent } from '../modules/auth';
import PageWrapper from '../components/PageWrapper';
import ForgotPasswordForm from '../forms/ForgotPasswordForm';

class ForgotPassword extends Component {
  constructor() {
    super();

    // bind onClick functions to provide context
    const functionsToBind = ['onCloseFlashMessage'];

    functionsToBind.forEach((functionName) => {
      this[functionName] = this[functionName].bind(this);
    });
  }

  onCloseFlashMessage() {
    const { dispatch } = this.props;

    dispatch(forgotPasswordEmailNotSent());
  }

  handleSubmit = ({ email }) => {
    const { dispatch } = this.props;

    dispatch(
      forgotPassword({
        email,
      }),
    );
  };

  render() {
    const { dispatch, errors, forgotPasswordRequestedEmail } = this.props;

    let message = null;
    let onClick = this.onCloseFlashMessage;
    let type = null;

    if (forgotPasswordRequestedEmail) {
      message = `If an account exists for ${forgotPasswordRequestedEmail}, we'll send you an email to reset your password. Check your inbox and spam folder. Please allow a few minutes for the email to arrive.`;
      onClick = this.onCloseFlashMessage;
      type = 'success';
    }

    return (
      <PageWrapper
        dispatch={dispatch}
        errors={errors}
        message={message}
        onClick={onClick}
        type={type}
      >
        <Container>
          <Row>
            <Col lg={12}>
              <h1>Forgot your password?</h1>
              <p>
                Enter your email address and a reset password email will be sent
                to you
              </p>
              <ForgotPasswordForm handleSubmit={this.handleSubmit} />
            </Col>
          </Row>
        </Container>
      </PageWrapper>
    );
  }
}

ForgotPassword.propTypes = {
  dispatch: PropTypes.func.isRequired,
  forgotPasswordRequestedEmail: PropTypes.string,
  errors: PropTypes.objectOf(PropTypes.any).isRequired,
};

const mapStateToProps = (state) => ({
  errors: state.errors,
  forgotPasswordRequestedEmail: state.auth.forgotPasswordRequestedEmail,
});

export default connect(mapStateToProps)(ForgotPassword);

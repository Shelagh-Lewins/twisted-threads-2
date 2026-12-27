import React from 'react';
import { connect } from 'react-redux';
import PropTypes from 'prop-types';

import { getOrientationForTablet } from '../modules/pattern';

// Chart cells and controls lack keyboard activation;
// chart keyboard navigation is deferred because it needs a grid-level interaction model.
/* eslint-disable jsx-a11y/click-events-have-key-events */

export function OrientationCell(props) {
  const { handleClickOrientation, isEditing, orientation, tabletIndex } = props;

  if (!orientation) {
    return null;
  }

  let onClick;
  let role;
  let tabIndex;
  let type;

  if (handleClickOrientation && isEditing) {
    onClick = () => handleClickOrientation(tabletIndex);
    role = 'button';
    tabIndex = 0;
    type = 'button';
  }

  return (
    <span
      type={type}
      onClick={onClick}
      role={role}
      tabIndex={tabIndex}
      title={`${orientation === '/' ? 'Orientation S' : 'Orientation Z'}`}
    >
      <span className={`${orientation === '/' ? 's' : 'z'}`} />
    </span>
  );
}

OrientationCell.propTypes = {
  handleClickOrientation: PropTypes.func,
  isEditing: PropTypes.bool.isRequired,
  orientation: PropTypes.string,
  tabletIndex: PropTypes.number.isRequired,
};

function mapStateToProps(state, ownProps) {
  const { tabletIndex } = ownProps;

  return {
    orientation: getOrientationForTablet(state, tabletIndex),
  };
}

// CAUTION: the default connected export uses getOrientationForTablet which reads from
// state.pattern.* and expects a main-pattern (local) tablet index.
// Always use the named export { OrientationCell } when rendering border tablets,
// supplying orientation directly via props (as Threading.js does).
export default connect(mapStateToProps)(OrientationCell);

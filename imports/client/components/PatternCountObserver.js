import React, { Component } from 'react';
import { connect } from 'react-redux';
import { Random } from 'meteor/random';
import PropTypes from 'prop-types';
import {
  invalidatePatternCountRequest,
  setPatternCount,
} from '../modules/pattern';
import { logErrors } from '../modules/errors';
import { getPatternCountQueryKey } from '../modules/patternCount';
import { PatternCounts } from '../../modules/searchCollections';

class PatternCountObserver extends Component {
  componentDidMount() {
    this.activeRequestId = this.props.dispatch(invalidatePatternCountRequest());
    this.scheduleSubscription();
  }

  componentDidUpdate(prevProps) {
    if (
      getPatternCountQueryKey(prevProps) !==
      getPatternCountQueryKey(this.props)
    ) {
      this.stopCurrentSubscription();
      this.activeRequestId = this.props.dispatch(
        invalidatePatternCountRequest(),
      );
      this.scheduleSubscription();
    }
  }

  componentWillUnmount() {
    clearTimeout(this.subscriptionTimeout);
    this.stopCurrentSubscription();
    this.activeRequestId = this.props.dispatch(invalidatePatternCountRequest());
  }

  scheduleSubscription() {
    clearTimeout(this.subscriptionTimeout);
    // Let URL and Redux updates from one filter interaction settle together.
    this.subscriptionTimeout = setTimeout(() => {
      this.subscriptionTimeout = undefined;
      this.startSubscription();
    }, 0);
  }

  startSubscription() {
    const {
      filterHasIdlePicks,
      filterHasMissedHole,
      filterHoles,
      filterIsTwistNeutral,
      filterMaxColors,
      filterMaxTablets,
      filterMinColors,
      filterMinTablets,
      filterPatternTypes,
      filterWillRepeat,
      patternCountUserId,
      searchTerm,
    } = this.props;
    const countId = Random.id();
    const requestId = this.activeRequestId;
    const queryKey = getPatternCountQueryKey(this.props);

    this.activeCountId = countId;
    this.countObserver = PatternCounts.find(
      { _id: countId },
      { fields: { count: 1 } },
    ).observeChanges({
      added: (_id, fields) =>
        this.applyCount(countId, requestId, queryKey, fields.count),
      changed: (_id, fields) =>
        this.applyCount(countId, requestId, queryKey, fields.count),
    });

    this.subscription = Meteor.subscribe(
      'patternCount',
      {
        countId,
        filterHasIdlePicks,
        filterHasMissedHole,
        filterHoles,
        filterIsTwistNeutral,
        filterMaxColors,
        filterMaxTablets,
        filterMinColors,
        filterMinTablets,
        filterPatternTypes,
        filterWillRepeat,
        searchTerm,
        userId: patternCountUserId,
      },
      {
        onError: (error) => {
          if (this.activeRequestId === requestId) {
            this.props.dispatch(
              logErrors({
                'get pattern count': error.reason || error.message,
              }),
            );
          }
        },
      },
    );
  }

  stopCurrentSubscription() {
    this.countObserver?.stop();
    this.countObserver = undefined;
    this.subscription?.stop();
    this.subscription = undefined;
    this.activeCountId = undefined;
  }

  applyCount(countId, requestId, queryKey, count) {
    if (
      this.activeCountId !== countId ||
      this.activeRequestId !== requestId ||
      typeof count !== 'number'
    ) {
      return;
    }

    this.props.dispatch(setPatternCount(count, requestId, queryKey));
  }

  render() {
    return null;
  }
}

PatternCountObserver.propTypes = {
  dispatch: PropTypes.func.isRequired,
  filterHasIdlePicks: PropTypes.bool,
  filterHasMissedHole: PropTypes.bool,
  filterHoles: PropTypes.arrayOf(PropTypes.number),
  filterIsTwistNeutral: PropTypes.bool,
  filterMaxColors: PropTypes.number,
  filterMaxTablets: PropTypes.number,
  filterMinColors: PropTypes.number,
  filterMinTablets: PropTypes.number,
  filterPatternTypes: PropTypes.arrayOf(PropTypes.string),
  filterWillRepeat: PropTypes.bool,
  patternCountUserId: PropTypes.string,
  searchTerm: PropTypes.string.isRequired,
};

function mapStateToProps(state) {
  const {
    filterHasIdlePicks,
    filterHasMissedHole,
    filterHoles,
    filterIsTwistNeutral,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
    patternCountUserId,
  } = state.pattern;

  return {
    filterHasIdlePicks,
    filterHasMissedHole,
    filterHoles,
    filterIsTwistNeutral,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
    patternCountUserId,
  };
}

export default connect(mapStateToProps)(PatternCountObserver);

import {
  getPatternPageQuery,
  subscribeToPatternPage,
  withPatternPageErrors,
} from '../modules/patternPage';
import React, { Component } from 'react';
import { connect } from 'react-redux';
import {
  Alert,
  Button,
  Col,
  Container,
  Row,
  Spinner,
} from 'react-bootstrap';
import { withTracker } from 'meteor/react-meteor-data';
import PropTypes from 'prop-types';
import PageWrapper from '../components/PageWrapper';
import store from '../modules/store';
import { getIsLoading, setIsLoading } from '../modules/pattern';
import { PatternPreviews, Patterns, Tags } from '../../modules/collection';
import Loading from '../components/Loading';
import MainMenu from '../components/MainMenu';
import PatternFilterForm from '../forms/PatternFilterForm';
import PaginatedList from '../components/PaginatedList';
import PatternList from '../components/PatternList';
import PatternCountObserver from '../components/PatternCountObserver';
import PatternFilterStateSync from '../components/PatternFilterStateSync';

import secondaryPatternSubscriptions from '../modules/secondaryPatternSubscriptions';
import { isPatternCountCurrent } from '../modules/patternCount';

import './Home.scss';

const bodyClass = 'new-patterns';

class NewPatterns extends Component {
  componentDidMount() {
    document.body.classList.add(bodyClass);
  }

  componentWillUnmount() {
    document.body.classList.remove(bodyClass);
  }

  render() {
    const {
      currentPageNumber,
      dispatch,
      errors,
      history,
      invalidPage,
      pageError,
      countError,
      countRetry,
      onCountError,
      retryPatternPage,
      isLoading,
      patternCountIsReady,
      isResultsLoading,
      patternCount,
      patternPreviews,
      patterns,
      tags,
      users,
    } = this.props;

    return (
      <PageWrapper dispatch={dispatch} errors={errors}>
        <PatternFilterStateSync />
        <PatternCountObserver
          countRetry={countRetry}
          onCountError={onCountError}
        />
        <MainMenu />
        <div className='menu-selected-area'>
          {isLoading && <Loading />}
          <Container>
            <Row>
              <Col lg={12}>
                <h1>New patterns</h1>
              </Col>
            </Row>
          </Container>
          {!isLoading && (
            <>
              <PatternFilterForm />
              <Container>
                {!pageError && countError && (
                  <Alert variant='danger'>
                    Unable to count patterns. {countError}{' '}
                    <Button variant='link' onClick={retryPatternPage}>
                      Try again
                    </Button>
                  </Alert>
                )}
                {pageError && (
                  <Alert variant='danger'>
                    Unable to load patterns. {pageError}{' '}
                    <Button variant='link' onClick={retryPatternPage}>
                      Try again
                    </Button>
                  </Alert>
                )}
              </Container>
              <PaginatedList
                currentPageNumber={currentPageNumber}
                dispatch={dispatch}
                history={history}
                itemCount={patternCount}
                invalidPage={invalidPage}
                itemCountReady={patternCountIsReady && !countError}
                useForcePage
                resultCountLabel='pattern'
              >
                {pageError ? null : isResultsLoading ? (
                  <div
                    aria-label='Loading patterns'
                    className='d-flex justify-content-center py-5'
                    role='status'
                  >
                    <Spinner variant='secondary' />
                  </div>
                ) : (
                  <PatternList
                    dispatch={dispatch}
                    patternPreviews={patternPreviews}
                    patterns={patterns}
                    tags={tags}
                    users={users}
                  />
                )}
              </PaginatedList>
            </>
          )}
        </div>
      </PageWrapper>
    );
  }
}

NewPatterns.defaultProps = {
  currentPageNumber: 1,
};

NewPatterns.propTypes = {
  currentPageNumber: PropTypes.number,
  dispatch: PropTypes.func.isRequired,
  errors: PropTypes.objectOf(PropTypes.any).isRequired,
  // eslint doesn't realise the filters are used in Tracker
  filterHasIdlePicks: PropTypes.bool,
  filterHasMissedHole: PropTypes.bool,
  filterIsTwistNeutral: PropTypes.bool,
  filterHoles: PropTypes.arrayOf(PropTypes.number),
  filterMaxColors: PropTypes.number,
  filterMaxTablets: PropTypes.number,
  filterMinColors: PropTypes.number,
  filterMinTablets: PropTypes.number,
  filterPatternTypes: PropTypes.arrayOf(PropTypes.string),
  filterWillRepeat: PropTypes.bool,
  invalidPage: PropTypes.bool,
  pageError: PropTypes.string,
  countError: PropTypes.string,
  countRetry: PropTypes.number.isRequired,
  onCountError: PropTypes.func.isRequired,
  retryPatternPage: PropTypes.func.isRequired,
  itemsPerPage: PropTypes.number.isRequired,
  history: PropTypes.objectOf(PropTypes.any).isRequired,
  isLoading: PropTypes.bool.isRequired,
  isResultsLoading: PropTypes.bool.isRequired,
  patternCount: PropTypes.number.isRequired,
  patternCountIsReady: PropTypes.bool.isRequired,
  patternPreviews: PropTypes.arrayOf(PropTypes.any).isRequired,
  patterns: PropTypes.arrayOf(PropTypes.any).isRequired,
  searchTerm: PropTypes.string.isRequired,
  tags: PropTypes.arrayOf(PropTypes.any).isRequired,
  users: PropTypes.arrayOf(PropTypes.any).isRequired,
};

function mapStateToProps(state, ownProps) {
  const { itemsPerPage } = state.page;
  // find page number as URL query parameter, if present, in the form '/?page=1'
  const pageQuery = getPatternPageQuery(ownProps.location.search, itemsPerPage);
  const { patternSearchTerm: searchTerm } = state.pattern;

  const {
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
  } = state.pattern;

  return {
    ...pageQuery,
    errors: state.errors,
    searchTerm,
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
    isLoading: getIsLoading(state),
    itemsPerPage,
    patternCount: state.pattern.patternCount,
    patternCountIsReady: isPatternCountCurrent(state.pattern, {
      ...state.pattern,
      searchTerm,
    }),
  };
}

const Tracker = withTracker((props) => {
  const {
    dispatch,
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
    itemsPerPage,
    pageSkip,
    searchTerm,
  } = props;
  const state = store.getState();
  const isLoading = getIsLoading(state);

  Meteor.subscribe('tags');
  const pageArgs = {
    filterHasIdlePicks,
    filterHasMissedHole,
    filterIsTwistNeutral,
    filterHoles,
    filterMaxColors,
    filterMaxTablets,
    filterMinColors,
    filterMinTablets,
    filterPatternTypes,
    filterWillRepeat,
    searchTerm,
    limit: itemsPerPage,
    skip: pageSkip,
  };
  const {
    pageField,
    error: pageError,
    handle,
    callbacks,
  } = subscribeToPatternPage('newPatterns', pageArgs, props);
  const patterns = Patterns.find(
    { [pageField]: true },
    {
      sort: { createdAt: -1, _id: 1 },
    },
  ).fetch();
  const resultsReady =
    Boolean(pageError) ||
    (handle.ready() &&
      secondaryPatternSubscriptions(patterns, callbacks).ready());

  if (isLoading && resultsReady) {
    setTimeout(() => {
      dispatch(setIsLoading(false));
    }, 1);
  }

  return {
    isResultsLoading: !resultsReady,
    pageError,
    patterns,
    patternPreviews: PatternPreviews.find().fetch(),
    tags: Tags.find().fetch(),
    users: Meteor.users.find().fetch(),
  };
})(NewPatterns);

export default connect(mapStateToProps)(withPatternPageErrors(Tracker));

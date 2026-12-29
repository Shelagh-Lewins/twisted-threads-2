// detail of a single pattern

import React, { PureComponent } from 'react';
import { connect } from 'react-redux';
import { Link, useParams } from 'react-router';
import PropTypes from 'prop-types';
import { withRouter } from '../modules/routerCompat';
import PageWrapper from '../components/PageWrapper';
import {
  getCombinedNumberOfTablets,
  getNumberOfRowsForChart,
  getNumberOfTablets,
} from '../modules/pattern';
import { addRecentPattern } from '../modules/auth';
import AppContext from '../modules/appContext';
import { getLocalStorageItem } from '../modules/localStorage';
import Loading from '../components/Loading';
import PatternLoadError from '../components/PatternLoadError';
import WeavingChart from '../components/WeavingChart';
import Threading from '../components/Threading';
import Notation from '../components/Notation';
import EditBackwardsBackgroundColor from '../components/EditBackwardsBackgroundColor';
import ShowVerticalGuides from '../components/ShowVerticalGuides';
import './InteractiveWeavingChart.scss';

const bodyClass = 'interactive-weaving-chart';

class InteractiveWeavingChart extends PureComponent {
  constructor(props) {
    super(props);

    this.state = {
      selectedRowHasBeenSet: false, // ensure we only load selectedRow from database once
    };

    // bind onClick functions to provide context
    const functionsToBind = [
      'handleClickDown',
      'handleClickRow',
      'handleClickUp',
      'handleKeyUp',
      'scrollRowIntoView',
    ];

    functionsToBind.forEach((functionName) => {
      this[functionName] = this[functionName].bind(this);
    });

    this.chartRef = React.createRef();
  }

  componentDidMount() {
    document.body.classList.add(bodyClass);
    document.addEventListener('keyup', this.handleKeyUp);

    this.initializeSelectedRow();
  }

  componentDidUpdate() {
    this.initializeSelectedRow();
  }

  initializeSelectedRow() {
    const { dispatch, numberOfRows } = this.props;
    const { selectedRowHasBeenSet } = this.state;
    const { pattern } = this.context;
    const user = Meteor.user();

    if (
      !pattern ||
      numberOfRows <= 0 ||
      selectedRowHasBeenSet ||
      user === undefined
    ) {
      return;
    }

    const { _id: patternId } = pattern;
    const recentPatterns = user
      ? user.profile?.recentPatterns
      : JSON.parse(getLocalStorageItem('recentPatterns') || 'null');
    const recentPattern = Array.isArray(recentPatterns)
      ? recentPatterns.find((entry) => entry.patternId === patternId)
      : undefined;
    const savedRow = Number(recentPattern?.currentWeavingRow);
    const currentRow =
      Number.isInteger(savedRow) && savedRow > 0 && savedRow <= numberOfRows
        ? savedRow
        : 1;

    this.setState(
      {
        selectedRow: numberOfRows - currentRow,
        selectedRowHasBeenSet: true,
      },
      this.scrollRowIntoView,
    );

    if (Array.isArray(recentPatterns)) {
      dispatch(addRecentPattern({ currentWeavingRow: currentRow, patternId }));
    }
  }

  componentWillUnmount() {
    clearTimeout(this.scrollTimeout);
    document.body.classList.remove(bodyClass);
    document.removeEventListener('keyup', this.handleKeyUp);
  }

  getCurrentWeavingRow(selectedRow) {
    // get row number 1...n ascending, from index which is 0...going down the page
    const { numberOfRows } = this.props;

    return numberOfRows - selectedRow;
  }

  setSelectedRow(selectedRow) {
    const { dispatch } = this.props;
    const {
      pattern: { _id },
    } = this.context;

    this.setState({
      selectedRow,
    });

    dispatch(
      addRecentPattern({
        currentWeavingRow: this.getCurrentWeavingRow(selectedRow),
        patternId: _id,
      }),
    );
  }

  handleKeyUp(event) {
    const { history } = this.props;
    const { pattern, patternId } = this.context;
    const { selectedRow } = this.state;

    if (event.keyCode === 27 && patternId) {
      history.push(`/pattern/${patternId}`);
      return;
    }

    if (!pattern || selectedRow === undefined) return;

    // use up / down arrow to change weaving row
    switch (event.keyCode) {
      case 38: // up arrow
        this.handleClickUp();
        break;

      case 40: // down arrow
        this.handleClickDown();
        break;

      default:
        break;
    }
  }

  scrollRowIntoView() {
    // Give the selected row time to render before scrolling.
    clearTimeout(this.scrollTimeout);
    this.scrollTimeout = setTimeout(() => {
      const node = this.chartRef.current?.querySelector('li.row.selected');

      if (node) {
        node.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'center',
        });
      }
    }, 50);
  }

  handleClickDown() {
    // note that selectedRow runs from 0 at the top downward
    // and has to be adjusted to give weaving row running from 1 and the bottom upward
    const { numberOfRows } = this.props;
    const { selectedRow } = this.state;

    let newRow = selectedRow + 1;
    if (newRow >= numberOfRows) {
      this.scrollRowIntoView();
      newRow = 0;
    }

    this.setSelectedRow(newRow);
  }

  handleClickUp() {
    // note that selectedRow runs from 0 at the top downward
    // and has to be adjusted to give weaving row running from 1 and the bottom upward
    const { numberOfRows } = this.props;
    const { selectedRow } = this.state;

    let newRow = selectedRow - 1;
    if (newRow < 0) {
      this.scrollRowIntoView();
      newRow = numberOfRows - 1;
    }

    this.setSelectedRow(newRow);
  }

  handleClickRow(selectedRow) {
    const { numberOfRows } = this.props;
    const response = confirm(
      `Are you sure you want to jump to row ${numberOfRows - selectedRow}?`,
    );

    if (response === true) {
      this.setSelectedRow(selectedRow);
    }
  }

  render() {
    const {
      createdBy,
      dispatch,
      errors,
      numberOfRows,
      combinedNumberOfTablets,
    } = this.props;
    const { selectedRow } = this.state;
    const { hasPatternLoadError, isPatternLoading, pattern } = this.context;

    let content = <Loading />;

    if (hasPatternLoadError) {
      content = <PatternLoadError />;
    } else if (!isPatternLoading) {
      if (pattern) {
        const { _id, holeHandedness, holes, name, patternType } = pattern;

        const links = (
          <div className='links'>
            <Link className='btn btn-primary' to={`/pattern/${_id}`}>
              Close interactive weaving chart (Esc)
            </Link>
          </div>
        );
        if (name && name !== '') {
          content = (
            <>
              <h1>{name}</h1>
              {links}
              {pattern.patternDesign && (
                <>
                  <ShowVerticalGuides />
                  <h2>Weaving chart</h2>
                  <div ref={this.chartRef}>
                    <WeavingChart
                      combined={true}
                      createdBy={createdBy}
                      dispatch={dispatch}
                      handleClickDown={this.handleClickDown}
                      handleClickRow={this.handleClickRow}
                      handleClickUp={this.handleClickUp}
                      numberOfRows={numberOfRows}
                      numberOfTablets={combinedNumberOfTablets}
                      patternType={patternType}
                      patternId={_id}
                      printView={false}
                      selectedRow={selectedRow}
                    />
                  </div>

                  {Meteor.user() && (
                    <EditBackwardsBackgroundColor dispatch={dispatch} />
                  )}

                  {pattern.threading && patternType !== 'freehand' && (
                    <>
                      <h2 className='clearing'>Current position of threads</h2>
                      <p className='hint'>
                        The chart below shows how the threads should be arranged
                        before weaving the current row. Note that ABCD on the
                        chart refers to the position of the thread, not the
                        label on the tablet.
                      </p>
                      <Threading
                        canEdit={false}
                        combined={true}
                        dispatch={dispatch}
                        holes={holes}
                        numberOfRows={numberOfRows}
                        numberOfTablets={combinedNumberOfTablets}
                        pattern={pattern}
                        selectedRow={selectedRow}
                      />
                      <Notation
                        holeHandedness={holeHandedness}
                        holes={holes}
                      />
                    </>
                  )}
                </>
              )}
            </>
          );
        } else {
          content = (
            <p>
              Either this pattern does not exist or you do not have permission
              to view it
            </p>
          );
        }
      } else {
        content = (
          <p>
            Either this pattern does not exist or you do not have permission to
            view it
          </p>
        );
      }
    }

    return (
      <PageWrapper dispatch={dispatch} errors={errors}>
        {content}
      </PageWrapper>
    );
  }
}

InteractiveWeavingChart.contextType = AppContext;

InteractiveWeavingChart.propTypes = {
  combinedNumberOfTablets: PropTypes.number.isRequired,
  createdBy: PropTypes.string.isRequired,
  dispatch: PropTypes.func.isRequired,
  errors: PropTypes.objectOf(PropTypes.any).isRequired,
  history: PropTypes.objectOf(PropTypes.any).isRequired,
  numberOfRows: PropTypes.number.isRequired,
  numberOfTablets: PropTypes.number.isRequired,
};

function mapStateToProps(state) {
  return {
    combinedNumberOfTablets: getCombinedNumberOfTablets(state),
    createdBy: state.pattern.createdBy,
    errors: state.errors,
    numberOfRows: getNumberOfRowsForChart(state),
    numberOfTablets: getNumberOfTablets(state),
  };
}

const ConnectedInteractiveWeavingChart = withRouter(
  connect(mapStateToProps)(InteractiveWeavingChart),
);

export default function InteractiveWeavingRoute() {
  const { id } = useParams();
  return <ConnectedInteractiveWeavingChart key={id} />;
}

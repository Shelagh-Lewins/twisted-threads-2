import React, { useState } from 'react';
import { Button } from 'react-bootstrap';
import { connect } from 'react-redux';
import PropTypes from 'prop-types';
import {
  getPatternId,
  getThreadCounts,
  getThreadColorSummary,
  getTotalThreads,
  replaceColorInThreading,
} from '../modules/pattern';
import { SVGPaletteEmpty } from '../modules/svg';
import Palette from './Palette';
import './ThreadCounts.scss';

// Chart cells and controls lack keyboard activation;
// chart keyboard navigation is deferred because it needs a grid-level interaction model.
/* eslint-disable jsx-a11y/click-events-have-key-events */

function ThreadCounts(props) {
  const {
    _id,
    canEdit,
    colorBooks,
    dispatch,
    palette,
    threadColorSummary,
    threadCounts,
    totalThreads,
  } = props;

  const [isEditing, setIsEditing] = useState(false);
  const [selectedColorIndex, setSelectedColorIndex] = useState(null);

  const Wrapper = ({ children, count }) => {
    return (
      <div className='wrapper'>
        <div className='count'>{count}</div>
        {children}
      </div>
    );
  };
  Wrapper.propTypes = {
    children: PropTypes.element,
    count: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  };

  const handleClickColor = (threadColorIndex) => {
    setSelectedColorIndex(threadColorIndex);
  };

  const handleSelectNewColor = (toColorIndex) => {
    // If the target colour is already in use, ask for confirmation before merging
    if (threadCounts[toColorIndex] !== undefined) {
      const confirmationText =
        toColorIndex === -1
          ? `Empty hole is already used by ${threadCounts[toColorIndex]} threads. Are you sure you want to change ${threadCounts[selectedColorIndex]} threads to empty hole? This action cannot be undone.`
          : `Colour #${toColorIndex + 1} is already used by ${threadCounts[toColorIndex]} threads. Are you sure you want to change ${threadCounts[selectedColorIndex]} threads to this colour? This action cannot be undone.`;

      const confirmed = window.confirm(confirmationText);

      if (!confirmed) {
        return;
      }
    }
    dispatch(
      replaceColorInThreading({
        _id,
        fromColorIndex: selectedColorIndex,
        toColorIndex,
      }),
    );
    setSelectedColorIndex(toColorIndex);
  };

  const renderControls = () => (
    <div className='controls'>
      {isEditing ? (
        <Button
          variant='primary'
          onClick={() => {
            setIsEditing(false);
            setSelectedColorIndex(null);
          }}
        >
          Done
        </Button>
      ) : (
        <Button
          variant='primary'
          onClick={() => {
            const firstIndex = Object.keys(threadCounts)
              .map((key) => parseInt(key, 10))
              .sort((a, b) => threadCounts[b] - threadCounts[a])[0];
            setSelectedColorIndex(firstIndex ?? null);
            setIsEditing(true);
          }}
        >
          Edit thread colours
        </Button>
      )}
    </div>
  );

  const renderPalettePicker = () => (
    <div className='thread-counts-palette'>
      <Palette
        key={selectedColorIndex}
        _id={_id}
        colorBooks={colorBooks}
        elementId='thread-counts-palette-picker'
        initialColorIndex={selectedColorIndex}
        selectColor={handleSelectNewColor}
      />
    </div>
  );

  const renderColorCount = (colorValue, count, threadColorIndex, key) => (
    <Wrapper count={count} key={`thread-count-${key}`}>
      <div
        className={`thread-count color${isEditing ? ' clickable' : ''}${
          isEditing && selectedColorIndex === threadColorIndex
            ? ' selected-for-remap'
            : ''
        }`}
        style={{ backgroundColor: colorValue }}
        onClick={
          isEditing ? () => handleClickColor(threadColorIndex) : undefined
        }
        role={isEditing ? 'button' : undefined}
        tabIndex={isEditing ? '0' : undefined}
      />
    </Wrapper>
  );

  const renderEmptyHoleCount = (count) => (
    <Wrapper count={count} key='thread-count-empty-hole'>
      <div
        className={`thread-count empty-hole${isEditing ? ' clickable' : ''}${
          selectedColorIndex === -1 ? ' selected-for-remap' : ''
        }`}
        title={
          isEditing
            ? 'Click to remap empty holes to a colour'
            : `Empty holes: ${count}`
        }
        onClick={isEditing ? () => handleClickColor(-1) : undefined}
        role={isEditing ? 'button' : undefined}
        tabIndex={isEditing ? '0' : undefined}
      >
        <SVGPaletteEmpty stroke='#000' />
      </div>
    </Wrapper>
  );

  const renderColors = () => {
    const colorRows = isEditing
      ? Object.keys(threadCounts)
          .map((index) => Number(index))
          .filter((index) => Number.isInteger(index) && index >= 0)
          .map((threadColorIndex) => ({
            colorValue: palette[threadColorIndex],
            count: threadCounts[threadColorIndex],
            key: `palette-${threadColorIndex}`,
            threadColorIndex,
          }))
      : threadColorSummary.map(({ hex, threadCount }) => ({
          colorValue: hex,
          count: threadCount,
          key: `hex-${hex}`,
          threadColorIndex: null,
        }));

    if (threadCounts['-1'] !== undefined) {
      colorRows.push({
        count: threadCounts['-1'],
        isEmptyHole: true,
        key: 'empty-hole',
      });
    }

    return colorRows
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
      .map((row) =>
        row.isEmptyHole
          ? renderEmptyHoleCount(row.count)
          : renderColorCount(
              row.colorValue,
              row.count,
              row.threadColorIndex,
              row.key,
            ),
      );
  };

  return (
    <div className={`thread-counts ${isEditing ? 'editing' : ''}`}>
      {canEdit && renderControls()}
      <div className='content'>
        <div className='swatches-row'>
          <Wrapper count={'\u200B'}>
            <span className='text'>Thread counts:</span>
          </Wrapper>
          {renderColors()}
        </div>
        {isEditing && (
          <p>
            Warning: to swap two colours, first change one of them to an unused
            colour. Otherwise the two will be merged.
          </p>
        )}
        {isEditing && renderPalettePicker()}
      </div>
      <div>
        <p>Total number of threads: {totalThreads}</p>
        <p>Number of colours: {threadColorSummary.length}</p>
      </div>
    </div>
  );
}

function mapStateToProps(state) {
  return {
    _id: getPatternId(state),
    palette: state.pattern.palette,
    threadCounts: getThreadCounts(state),
    threadColorSummary: getThreadColorSummary(state),
    totalThreads: getTotalThreads(state),
  };
}

ThreadCounts.defaultProps = {
  _id: undefined,
  canEdit: false,
  colorBooks: [],
  dispatch: undefined,
  palette: undefined,
};

ThreadCounts.propTypes = {
  _id: PropTypes.string,
  canEdit: PropTypes.bool,
  colorBooks: PropTypes.arrayOf(PropTypes.any),
  dispatch: PropTypes.func,
  palette: PropTypes.arrayOf(PropTypes.string),
  threadColorSummary: PropTypes.arrayOf(
    PropTypes.shape({
      hex: PropTypes.string.isRequired,
      threadCount: PropTypes.number.isRequired,
    }),
  ).isRequired,
  threadCounts: PropTypes.objectOf(PropTypes.any).isRequired,
  totalThreads: PropTypes.number.isRequired,
};

export default connect(mapStateToProps)(ThreadCounts);

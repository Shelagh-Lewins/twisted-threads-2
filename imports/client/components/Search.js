import React, { PureComponent } from 'react';
import { connect } from 'react-redux';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Button, Form } from 'react-bootstrap';
import { Combobox } from 'react-widgets';
import { withTracker } from 'meteor/react-meteor-data';
import PropTypes from 'prop-types';
import './Search.scss';
import { ReactiveVar } from 'meteor/reactive-var';
import store from '../modules/store';
import {
  getPatternSearchLimit,
  getSearchTerm,
  getSetSearchLimit,
  getUserSearchLimit,
  searchStart,
  setIsSearching,
  setSearchTerm,
  showMorePatterns,
  showMoreUsers,
  showMoreSets,
  clearSearchResults,
} from '../modules/search';
import 'react-widgets/styles.css';
import {
  SearchPatterns,
  SearchSets,
  SearchUsers,
} from '../../modules/searchCollections';
import {
  iconColors,
  NUMBER_OF_THUMBNAILS_IN_SET,
  SEARCH_MORE,
} from '../../modules/parameters';
import SetPreview from './SetPreview';

import getPatternPreviewAddress from '../modules/getPatternPreviewAddress';
import { PatternPreviews } from '../../modules/collection';

import getUserpicStyle from '../modules/getUserpicStyle';
import secondaryPatternSubscriptions from '../modules/secondaryPatternSubscriptions';
import './Userpic.scss';
import classNames from 'classnames';

function GroupHeading({ group }) {
  let text;
  switch (group) {
    case 'pattern':
      text = 'Patterns';
      break;
    case 'user':
      text = 'Users';
      break;
    case 'set':
      text = 'Sets';
      break;
    case 'noSearchResults':
      text = 'Results';
      break;
    default:
      text = '';
  }
  return <span className='group-header'>{text}</span>;
}

GroupHeading.propTypes = {
  group: PropTypes.string.isRequired,
};

class Search extends PureComponent {
  constructor(props) {
    super(props);

    this.state = {
      open: false,
      cacheDate: new Date(),
    };

    this.searchBoxRef = React.createRef();

    // bind onClick functions to provide context
    const functionsToBind = [
      'handleClickOutside',
      'onChangeInput',
      'onSelect',
      'toggleOpen',
    ];

    functionsToBind.forEach((functionName) => {
      this[functionName] = this[functionName].bind(this);
    });
  }

  componentDidMount() {
    document.addEventListener('mousedown', this.handleClickOutside);
  }

  componentDidUpdate(prevProps) {
    const { searchTerm, isSearching } = this.props;
    const { open } = this.state;

    // Open dropdown after every search completes, not just the first
    if (prevProps.isSearching && !isSearching && searchTerm !== '') {
      if (!open) {
        this.setState({ open: true }, () => {
          // Focus the Combobox input for accessibility
          setTimeout(() => {
            if (this.searchBoxRef.current) {
              const comboboxInput =
                this.searchBoxRef.current.querySelector('.rw-combobox-input');
              if (comboboxInput) comboboxInput.focus();
            }
          }, 0);
        });
      }
    }
  }

  componentWillUnmount() {
    document.removeEventListener('mousedown', this.handleClickOutside);
  }

  toggleOpen = () => {
    const { open } = this.state;
    this.setState(
      (prevState) => ({ open: !prevState.open }),
      () => {
        // If opening, focus the Combobox input for accessibility
        if (!open) {
          // Delay to ensure Combobox is rendered
          setTimeout(() => {
            if (this.searchBoxRef.current) {
              const comboboxInput =
                this.searchBoxRef.current.querySelector('.rw-combobox-input');
              if (comboboxInput) comboboxInput.focus();
            }
          }, 0);
        }
      },
    );
  };

  onChangeInput = (event) => {
    const { dispatch } = this.props;
    const { value } = event.target;

    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
    }

    if (!value || value === '') {
      this.setState({ open: false });
      dispatch(setIsSearching(false));
      dispatch(clearSearchResults());
      dispatch(setSearchTerm(''));
      return;
    }

    this.searchTimeout = setTimeout(() => {
      dispatch(searchStart(value));
    }, 500);
  };

  onSelect = (value) => {
    const { dispatch, history, searchTerm } = this.props;

    const { __originalId: _id, type } = value;
    let url;

    switch (type) {
      case 'pattern':
        this.toggleOpen();
        url = `/pattern/${_id}`;
        break;

      case 'user':
        this.toggleOpen();
        url = `/user/${_id}`;
        break;

      case 'set':
        this.toggleOpen();
        url = `/set/${_id}`;
        break;

      case 'searchAllPatterns':
        this.toggleOpen();
        url = `/all-patterns?search=${encodeURIComponent(searchTerm.trim())}`;
        break;

      case 'showMorePatterns':
        dispatch(showMorePatterns());
        Search.updateMe.set(true);
        break;

      case 'showMoreUsers':
        dispatch(showMoreUsers());
        Search.updateMe.set(true);
        break;

      case 'showMoreSets':
        dispatch(showMoreSets());
        Search.updateMe.set(true);
        break;

      default:
        break;
    }
    if (url) {
      history.push(url);
    }
  };

  handleClickOutside(event) {
    const node = this.searchBoxRef.current;
    if (!node) return;

    const listNode = node.querySelector('.rw-list');
    const toggleNode = node.querySelector('.toggle-results');

    // if the user clicks outside the toggle button
    // and the results list
    // close the search results
    if (
      listNode &&
      !toggleNode.contains(event.target) &&
      !listNode.contains(event.target)
    ) {
      this.setState({ open: false });
    }
  }

  // custom input and button prevents the selected item from being written to the input
  renderSearchInput = () => {
    const { isSearching } = this.props;
    const iconClass = isSearching ? 'fa-spin' : '';
    const iconName = isSearching ? 'spinner' : 'search';

    return (
      <div className='search-controls'>
        <Form.Control onChange={this.onChangeInput} type='text' />
        <Button
          className='toggle-results'
          type='button'
          variant='secondary'
          onClick={this.toggleOpen}
          title='toggle results'
        >
          <FontAwesomeIcon
            className={iconClass}
            icon={['fas', iconName]}
            style={{ color: iconColors.default }}
            size='1x'
          />
        </Button>
      </div>
    );
  };

  render() {
    const { isSearching, searchResults, searchTerm } = this.props;

    const { open } = this.state;

    const patternPreviews = this.props.patternPreviews || [];

    const ListItem = ({ item }) => {
      const { _id, name, numberOfTablets, patterns, username, type } = item;

      let element;

      switch (type) {
        case 'pattern': {
          const patternPreview = patternPreviews.find(
            (patternPreview) => patternPreview.patternId === _id,
          );

          const cacheDate = this.state.cacheDate;
          const patternPreviewAddress = getPatternPreviewAddress(
            patternPreview,
            cacheDate,
          );

          element = (
            <span className='search-result-pattern'>
              <span
                className='main-icon'
                style={{
                  backgroundImage: `url(${patternPreviewAddress})`,
                }}
              />

              <div>
                <span className='name' title={name}>
                  {name}
                </span>
                <span
                  className='tablets-count'
                  title={`${numberOfTablets} tablets`}
                >
                  <span
                    className='icon'
                    style={{
                      backgroundImage: `url(${Meteor.absoluteUrl(
                        '/images/tablet_count.svg',
                      )})`,
                    }}
                  />
                  {numberOfTablets}
                </span>
                <span className='created-by' title={`Created by ${username}`}>
                  <span
                    className='icon'
                    style={{
                      backgroundImage: `url(${Meteor.absoluteUrl(
                        '/images/created_by.png',
                      )})`,
                    }}
                  />
                  <span className='text'>{username}</span>
                </span>
              </div>
            </span>
          );
          break;
        }
        case 'user':
          element = (
            <span className='search-result-user'>
              <span
                className={`${getUserpicStyle(_id)} main-icon icon`}
                style={{
                  backgroundImage: `url(${Meteor.absoluteUrl(
                    '/images/user_profile.png',
                  )})`,
                }}
              />
              <div>
                <span className='name'>{name}</span>
              </div>
            </span>
          );
          break;
        case 'set': {
          // find the number of visible patterns in the set
          const numberOfPatterns =
            item.createdBy === Meteor.userId()
              ? patterns.length
              : item.publicPatternsCount;

          // Build patternPreviewAddresses for the set (up to NUMBER_OF_THUMBNAILS_IN_SET)

          const cacheDate = this.state.cacheDate;

          const patternPreviewAddresses = (patterns || [])
            .slice(0, NUMBER_OF_THUMBNAILS_IN_SET)
            .map((pattern) => {
              if (!pattern) {
                return undefined;
              }
              const patternPreview = patternPreviews.find(
                (preview) => preview.patternId === pattern._id,
              );

              if (patternPreview) {
                return getPatternPreviewAddress(patternPreview, cacheDate);
              }
              return undefined;
            });

          element = (
            <span className='search-result-set'>
              <span className='main-icon'>
                <SetPreview
                  patternPreviewAddresses={patternPreviewAddresses}
                  patterns={patterns || []}
                />
              </span>
              <div>
                <span className='name' title={name}>
                  {name}
                </span>
                <span
                  className='patterns-count'
                  title={`Patterns in set: ${numberOfPatterns}`}
                >
                  <span
                    className='icon'
                    style={{
                      backgroundImage: `url(${Meteor.absoluteUrl(
                        '/images/logo.png',
                      )})`,
                    }}
                  />
                  {numberOfPatterns}
                </span>
                <span className='created-by' title={`Created by ${username}`}>
                  <span
                    className='icon'
                    style={{
                      backgroundImage: `url(${Meteor.absoluteUrl(
                        '/images/created_by.png',
                      )})`,
                    }}
                  />
                  {username}
                </span>
              </div>
            </span>
          );
          break;
        }
        case 'showMorePatterns':
          element = (
            <span className='show-more-patterns'>
              <FontAwesomeIcon
                icon={['fas', 'search']}
                style={{ color: iconColors.default }}
                size='1x'
              />
              Show more patterns...
            </span>
          );
          break;
        case 'showMoreUsers':
          element = (
            <span className='show-more-users'>
              <FontAwesomeIcon
                icon={['fas', 'search']}
                style={{ color: iconColors.default }}
                size='1x'
              />
              Show more users...
            </span>
          );
          break;
        case 'showMoreSets':
          element = (
            <span className='show-more-sets'>
              <FontAwesomeIcon
                icon={['fas', 'search']}
                style={{ color: iconColors.default }}
                size='1x'
              />
              Show more sets...
            </span>
          );
          break;
        case 'searchAllPatterns':
          element = (
            <span className='show-more-patterns'>
              <FontAwesomeIcon
                icon={['fas', 'search']}
                style={{ color: iconColors.default }}
                size='1x'
              />
              Search all patterns for &quot;{name}&quot;
            </span>
          );
          break;
        case 'noSearchResults':
          element = (
            <span className='show-more-patterns'>
              No patterns, users, or sets match this search.
            </span>
          );
          break;
        default:
          element = <span className='default'>{name}</span>;
          break;
      }
      return element;
    };

    let message = 'Enter a search term...';

    if (isSearching) {
      message = 'Searching...';
    } else if (searchTerm && searchTerm !== '') {
      message = `no results found for ${searchTerm}`;
    }

    return (
      <div className='search-box' ref={this.searchBoxRef}>
        <div
          className={classNames('full-screen-overlay', {
            visible: open,
          })}
        />
        {this.renderSearchInput()}
        <Combobox
          busy={isSearching}
          data={searchResults}
          groupBy={(item) =>
            item.type === 'searchAllPatterns' ? 'pattern' : item.type
          }
          renderListGroup={GroupHeading}
          renderListItem={ListItem}
          messages={{
            emptyList: message,
          }}
          // onChange and onToggle are required by Combobox but not used
          onChange={() => {}}
          open={open}
          onSelect={this.onSelect}
          onToggle={() => {}}
          textField='name'
          dataKey='_id'
        />
      </div>
    );
  }
}

// force withTracker to update when 'show more' is clicked
Search.updateMe = new ReactiveVar(false);

Search.propTypes = {
  dispatch: PropTypes.func.isRequired,
  hasSearchTerm: PropTypes.bool.isRequired,
  history: PropTypes.objectOf(PropTypes.any).isRequired,
  isSearching: PropTypes.bool.isRequired,
  patternPreviews: PropTypes.arrayOf(PropTypes.any).isRequired,
  searchResults: PropTypes.arrayOf(PropTypes.any).isRequired,
  searchTerm: PropTypes.string.isRequired,
};

const Tracker = withTracker(({ dispatch }) => {
  // force the results list to update when the user clicks "more..."
  // eslint-disable-next-line no-unused-vars
  const trigger = Search.updateMe.get();

  const state = store.getState();
  const searchTerm = getSearchTerm(state);
  const isSearching = state.search.isSearching;
  const patternSearchLimit = getPatternSearchLimit(state);
  const userSearchLimit = getUserSearchLimit(state);
  const setSearchLimit = getSetSearchLimit(state);
  let patternsResults = [];
  let usersResults = [];
  let setsResults = [];
  let allPatternIds = [];

  if (searchTerm) {
    const patternsLimit = patternSearchLimit + SEARCH_MORE;
    const usersLimit = userSearchLimit + SEARCH_MORE;
    const setsLimit = setSearchLimit + SEARCH_MORE;

    // subscribe to server publications (reactive)
    const patternsHandle = Meteor.subscribe(
      'search.patterns',
      searchTerm,
      patternsLimit,
    );
    const usersHandle = Meteor.subscribe(
      'search.users',
      searchTerm,
      usersLimit,
    );
    const setsHandle = Meteor.subscribe('search.sets', searchTerm, setsLimit);

    // patterns
    const patternsCursor = SearchPatterns.find({}, { sort: { nameSort: 1 } });
    let fetchedPatterns = patternsCursor.fetch();
    fetchedPatterns = fetchedPatterns.map((p) => ({
      ...p,
      type: 'pattern',
      __originalId: p._id,
    }));

    const numberOfPatterns = fetchedPatterns.length;
    const displayedPatterns = fetchedPatterns.slice(0, patternSearchLimit);
    if (numberOfPatterns > patternSearchLimit) {
      displayedPatterns.push({
        name: 'Show more patterns',
        type: 'showMorePatterns',
      });
    }

    patternsResults = displayedPatterns;

    // users
    const usersCursor = SearchUsers.find({}, { sort: { username: 1 } });
    let fetchedUsers = usersCursor.fetch();
    fetchedUsers = fetchedUsers.map((u) => ({
      _id: u._id,
      name: u.username,
      username: u.username,
      type: 'user',
      __originalId: u._id,
    }));

    const numberOfUsers = fetchedUsers.length;
    const displayedUsers = fetchedUsers.slice(0, userSearchLimit);
    if (numberOfUsers > userSearchLimit) {
      displayedUsers.push({ name: 'Show more users', type: 'showMoreUsers' });
    }

    usersResults = displayedUsers;

    // sets
    const setsCursor = SearchSets.find({}, { sort: { nameSort: 1 } });
    let fetchedSets = setsCursor.fetch();
    fetchedSets = fetchedSets.map((s) => ({
      ...s,
      type: 'set',
      __originalId: s._id,
    }));

    const numberOfSets = fetchedSets.length;
    const displayedSets = fetchedSets.slice(0, setSearchLimit);
    if (numberOfSets > setSearchLimit) {
      displayedSets.push({ name: 'Show more sets', type: 'showMoreSets' });
    }
    setsResults = displayedSets;

    // Build deduped list of all pattern IDs needed for previews (from patterns and sets)
    const patternIdsFromPatterns = fetchedPatterns.map((p) => p._id);
    const patternIdsFromSets = fetchedSets.flatMap((set) =>
      Array.isArray(set.patterns)
        ? set.patterns.map((pat) => pat._id).filter(Boolean)
        : [],
    );
    allPatternIds = Array.from(
      new Set([...patternIdsFromPatterns, ...patternIdsFromSets]),
    ).filter((id) => typeof id === 'string' && !!id);

    // Subscribe to previews and users for all these patterns
    const allPatternsForSubscription = [
      ...fetchedPatterns,
      ...fetchedSets.flatMap((set) =>
        Array.isArray(set.patterns) ? set.patterns : [],
      ),
    ];
    const secondaryHandles = secondaryPatternSubscriptions(
      allPatternsForSubscription,
    );

    // If all subscriptions are ready, stop the spinner
    if (
      patternsHandle.ready() &&
      usersHandle.ready() &&
      setsHandle.ready() &&
      secondaryHandles.ready()
    ) {
      dispatch(setIsSearching(false));
    }
  }
  Search.updateMe.set('false');

  const searchActions = searchTerm.trim()
    ? [
        {
          _id: 'search-all-patterns',
          name: searchTerm.trim(),
          type: 'searchAllPatterns',
        },
      ]
    : [];
  const noSearchResults =
    searchTerm.trim() &&
    !isSearching &&
    patternsResults.length === 0 &&
    usersResults.length === 0 &&
    setsResults.length === 0
      ? [
          {
            _id: 'search-no-results',
            name: 'No matches',
            type: 'noSearchResults',
          },
        ]
      : [];

  // Only fetch patternPreviews for all patterns needed for both patterns and sets
  const patternPreviews = PatternPreviews.find({
    patternId: { $in: allPatternIds },
  }).fetch();

  return {
    searchResults: searchActions
      .concat(patternsResults)
      .concat(usersResults)
      .concat(setsResults)
      .concat(noSearchResults),
    hasSearchTerm: !!searchTerm,
    isSearching,
    patternPreviews,
    searchTerm,
  };
})(Search);

export default connect()(Tracker);

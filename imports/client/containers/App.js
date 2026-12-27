import React, { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
  BrowserRouter as Router,
  Route,
  Routes,
  Outlet,
  matchPath,
} from 'react-router';
import { connect, Provider } from 'react-redux';
import { Roles } from 'meteor/roles';

// fontawesome
import { library } from '@fortawesome/fontawesome-svg-core';
import {
  faBookOpen,
  faQuestionCircle,
  faClone,
  faExclamationTriangle,
  faFileDownload,
  faFileUpload,
  faInfoCircle,
  faLock,
  faLockOpen,
  faPencilAlt,
  faPlus,
  faSearch,
  faSpinner,
  faTrash,
} from '@fortawesome/free-solid-svg-icons'; // import the icons you want
import { withTracker } from 'meteor/react-meteor-data';
import {
  ColorBooks,
  PatternImages,
  Patterns,
  Sets,
  Tags,
} from '../../modules/collection';
import store from '../modules/store';
import {
  getNumberOfColorBooks,
  getNumberOfPatternImages,
  getNumberOfPatterns,
  getUserRoles,
  setMaintenanceMode,
  setVersion,
  setNumberOfColorBooks,
  setNumberOfPatternImages,
  setNumberOfPatterns,
  setUserRoles,
  setWeavingBackwardsBackgroundColor,
} from '../modules/auth';
import {
  clearPatternData,
  getPatternId,
  hasPendingPatternEdits,
  setIsLoading,
  savePatternData,
  setPatternId,
} from '../modules/pattern';
import { getPatternLayoutRevision } from '../../modules/patternLayout';
import { clearAllEditModes } from '../modules/editingUtils';
import AppContext from '../modules/appContext';
import { RoutedPage, withRouter } from '../modules/routerCompat';
import Navbar from '../components/Navbar';
import Login from './Login';
import Register from './Register';
import Welcome from './Welcome';
import Account from './Account';
import ChangePassword from './ChangePassword';
import VerifyEmail from './VerifyEmail';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';
import Home from './Home';
import RecentPatterns from './RecentPatterns';
import AllPatterns from './AllPatterns';
import NewPatterns from './NewPatterns';
import People from './People';
import About from './About';
import FAQPage from './FAQPage';
import Pattern from './Pattern';
import Set from './Set';
import User from './User';
import InteractiveWeavingChart from './InteractiveWeavingChart';
import WeavingPrintView from './PrintView';
import {
  DEFAULT_WEAVING_BACKWARDS_BACKGROUND_COLOR,
  MOBILE_BREAKPOINT,
} from '../../modules/parameters';
import './App.scss';

library.add(
  faBookOpen,
  faQuestionCircle,
  faClone,
  faExclamationTriangle,
  faFileDownload,
  faFileUpload,
  faInfoCircle,
  faLock,
  faLockOpen,
  faPencilAlt,
  faPlus,
  faSearch,
  faSpinner,
  faTrash,
); // and add them to your library

const PrintViewContainer = () => (
  <div className='app-container'>
    <RoutedPage component={WeavingPrintView} />
  </div>
);

// !!! When a new route is added, it must be explicitly allowed in the nginx conf file on the server !!!
// /etc/nginx/sites-enabled/twistedthreads.conf
// otherwise direct navigation to the route will be blocked
const DefaultContainer = () => (
  <div className='app-container'>
    <Navbar />
    <div className='main-container'>
      <Outlet />
    </div>
  </div>
);

function App() {
  return (
    <Provider store={store}>
      <Router useTransitions={false}>
        <DatabaseProvider>
          <Routes>
            <Route
              path='/pattern/:id/print-view'
              element={<PrintViewContainer />}
            />
            <Route element={<DefaultContainer />}>
              <Route path='/login' element={<RoutedPage component={Login} />} />
              <Route
                path='/register'
                element={<RoutedPage component={Register} />}
              />
              <Route
                path='/welcome'
                element={<RoutedPage component={Welcome} />}
              />
              <Route
                path='/account'
                element={<RoutedPage component={Account} />}
              />
              <Route
                path='/verify-email/:token'
                element={<RoutedPage component={VerifyEmail} />}
              />
              <Route
                path='/change-password'
                element={<RoutedPage component={ChangePassword} />}
              />
              <Route
                path='/forgot-password'
                element={<RoutedPage component={ForgotPassword} />}
              />
              <Route
                path='/reset-password/:token'
                element={<RoutedPage component={ResetPassword} />}
              />
              <Route path='/' element={<RoutedPage component={Home} />} />
              <Route
                path='/recent-patterns'
                element={<RoutedPage component={RecentPatterns} />}
              />
              <Route
                path='/new-patterns'
                element={<RoutedPage component={NewPatterns} />}
              />
              <Route
                path='/all-patterns'
                element={<RoutedPage component={AllPatterns} />}
              />
              <Route path='/people' element={<RoutedPage component={People} />} />
              <Route path='/about' element={<RoutedPage component={About} />} />
              <Route path='/faq' element={<RoutedPage component={FAQPage} />} />
              <Route
                path='/pattern/:id'
                element={<RoutedPage component={Pattern} />}
              />
              <Route
                path='/pattern/:id/design'
                element={
                  <RoutedPage component={Pattern} params={{ tab: 'design' }} />
                }
              />
              <Route
                path='/pattern/:id/info'
                element={
                  <RoutedPage component={Pattern} params={{ tab: 'info' }} />
                }
              />
              <Route
                path='/pattern/:id/weaving'
                element={<RoutedPage component={InteractiveWeavingChart} />}
              />
              <Route
                path='/set/:id'
                element={<RoutedPage component={Set} />}
              />
              <Route
                path='/user/:id'
                element={<RoutedPage component={User} />}
              />
              <Route
                path='/user/:id/profile'
                element={
                  <RoutedPage component={User} params={{ tab: 'profile' }} />
                }
              />
              <Route
                path='/user/:id/patterns'
                element={
                  <RoutedPage component={User} params={{ tab: 'patterns' }} />
                }
              />
              <Route
                path='/user/:id/colorbooks'
                element={
                  <RoutedPage component={User} params={{ tab: 'colorbooks' }} />
                }
              />
              <Route
                path='/user/:id/sets'
                element={
                  <RoutedPage component={User} params={{ tab: 'sets' }} />
                }
              />
              <Route path='*' element={null} />
            </Route>
          </Routes>
        </DatabaseProvider>
      </Router>
    </Provider>
  );
}

export const withDatabase = withTracker((props) => {
  const { dispatch, location } = props;
  let pattern;
  let patternIdParam;

  Meteor.call('auth.getMaintenanceMode', (err, response) => {
    if (response) {
      dispatch(setMaintenanceMode(true));
    }
  });

  Meteor.call('auth.getVersion', (err, response) => {
    dispatch(setVersion(response));
  });

  // provide information about the user
  const state = store.getState();

  // check for login, logout, change of email verifiction status. Update record of user in state.auth if there is a change.
  const MeteorUserId = Meteor.user() ? Meteor.user()._id : undefined; // Meteor.userId() can load before Meteor.user(), causing a double update

  let numberOfColorBooks = 0;
  let numberOfPatternImages = 0;

  // sometimes when you click the verification link in an email getRolesForUser throws an error
  // the new role assignment temporarily lacks the required 'inheritedRoles' field
  // This seems to happen consistently in Chrome but only if there is already another browser window open to the right of the email browser window. I can only guess it is some strange timing issue
  // the db problem appears to correct itself on the next update
  // try / catch appears to allow things to work
  try {
    const userRoles = Roles.getRolesForUser(MeteorUserId);
    if (JSON.stringify(userRoles) !== JSON.stringify(getUserRoles(state))) {
      dispatch(setUserRoles(userRoles));
    }
  } catch (err) {
    console.log('*** err in App.js, Roles.getRolesForUser', err);
  }

  // update user information that would not otherwise be reactive
  if (Meteor.user()) {
    // change in the database must trigger a change in the numbers in the Redux store
    // check for change in number of patterns the user has created
    // used to check whether they can create a new pattern
    if (Meteor.userId()) {
      Meteor.call(
        'pattern.getPatternCount',
        {
          userId: Meteor.userId(),
        },
        (error, result) => {
          if (error) {
            console.log(
              'App.js, error calling method pattern.getPatternCount',
              error,
            );
          }

          if (result !== getNumberOfPatterns(state)) {
            dispatch(setNumberOfPatterns(result));
          }
        },
      );
    }

    // check for change in the number of color books the user has created
    numberOfColorBooks = ColorBooks.find({
      createdBy: Meteor.userId(),
    }).count();

    if (numberOfColorBooks !== getNumberOfColorBooks(state)) {
      dispatch(setNumberOfColorBooks(numberOfColorBooks));
    }
  }

  // set background colour for backwards turning on weaving chart
  if (Meteor.user() && Meteor.user().weavingBackwardsBackgroundColor) {
    dispatch(
      setWeavingBackwardsBackgroundColor(
        Meteor.user().weavingBackwardsBackgroundColor,
      ),
    );
  } else {
    dispatch(
      setWeavingBackwardsBackgroundColor(
        DEFAULT_WEAVING_BACKWARDS_BACKGROUND_COLOR,
      ),
    );
  }

  // provide information for any pattern page
  // using context allows us to send data to the page component and the Navbar with a single subscription
  if (location) {
    const { pathname } = location;

    Meteor.subscribe('setsForUser', Meteor.userId());

    // Navbar always needs to know about the user's sets
    // pattern list pages need to know about tags
    const values = {
      allTags: [],
      sets: [],
    };

    Meteor.subscribe('setsForUser', Meteor.userId());

    values.sets = Sets.find().fetch();

    const matchPattern = matchPath({
      path: '/pattern/:id',
      end: false,
    }, pathname);

    if (matchPattern) {
      // on any pattern route, page component and Navbar need pattern data
      patternIdParam = matchPattern.params.id;

      if (patternIdParam) {
        dispatch(setPatternId(patternIdParam));

        // happens if user copies a pattern
        if (patternIdParam !== getPatternId(state)) {
          dispatch(setIsLoading(true));
          dispatch(clearPatternData()); // force chart data to be rebuilt
        }

        const handle = Meteor.subscribe('pattern', patternIdParam, {
          onReady: () => {
            pattern = Patterns.findOne({ _id: patternIdParam });

            // check pattern is found
            if (pattern) {
              const { createdBy } = pattern;

              Meteor.subscribe('users', [createdBy]);
              Meteor.subscribe('colorBooks', createdBy);
              Meteor.subscribe('patternImages', pattern._id);
              Meteor.subscribe('tags');
            }
          },
        });

        numberOfPatternImages = PatternImages.find({
          patternId: patternIdParam,
        }).count();

        if (numberOfPatternImages !== getNumberOfPatternImages(state)) {
          dispatch(setNumberOfPatternImages(numberOfPatternImages));
        }

        // we must find pattern here or the tracker doesn't update when the subscription is loaded
        pattern = Patterns.findOne({ _id: patternIdParam });

        if (pattern) {
          values.colorBooks = ColorBooks.find(
            { createdBy: pattern.createdBy },
            {
              sort: { nameSort: 1 },
            },
          ).fetch();
          values.createdByUser = Meteor.users.findOne({
            _id: pattern.createdBy,
          });
          values.pattern = pattern;
          values.patternImages = PatternImages.find({
            patternId: pattern._id,
          }).fetch();
          values.allTags = Tags.find().fetch();

          // make sure full individual pattern data are loaded and the user who owns it
          // if you navigate from a user page, the pattern summary detail will already by loaded
          // but not the full details, causing an error
          // only dispatch the action if there will be a change
          // which can be because of switching to a different pattern
          if (handle.ready()) {
            const currentPatternState = store.getState().pattern;
            const patternDataIsCurrent =
              currentPatternState.patternDataReady &&
              currentPatternState.loadedPatternId === patternIdParam;

            // Other pages also update isLoading, so use the chart data's identity.
            if (!patternDataIsCurrent) {
              // once the data are loaded, build the charts
              dispatch(savePatternData(pattern));
              clearAllEditModes(dispatch);
            } else if (
              !hasPendingPatternEdits(patternIdParam) &&
              getPatternLayoutRevision(pattern) !==
                getPatternLayoutRevision(currentPatternState)
            ) {
              dispatch(savePatternData(pattern));
            }

            // everything is ready to render
            dispatch(setIsLoading(false));
          } else {
            dispatch(setIsLoading(true));
          }
        } else if (handle.ready()) {
          // pattern doesn't exist or isn't visible to user
          dispatch(setIsLoading(false));
        }
        values.patternId = patternIdParam; // passed separately in case pattern isn't found
      }
    }

    //values.isLoadingUser = !Accounts.loginServicesConfigured(); // broken in Meteor 2.9 https://github.com/meteor/meteor/issues/12375
    values.isLoadingUser = Accounts._loginServicesHandle === 'undefined'; // attempt at a workaround, to detect that Accounts is ready

    return values;
  }
});

// put the database data into the provider as 'value', a magic property name
function ProviderInner({
  allTags,
  children,
  colorBooks,
  createdByUser,
  isLoadingUser,
  pattern,
  patternId,
  patternImages,
  sets,
}) {
  // isMobile state and debounced resize handler
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < MOBILE_BREAKPOINT;
    }
    return false;
  });

  useEffect(() => {
    let timeoutId = null;
    const handleResize = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
      }, 100);
    };
    window.addEventListener('resize', handleResize);
    // Set initial value in case of resize after mount
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  return (
    <AppContext.Provider
      value={{
        allTags,
        colorBooks,
        createdByUser,
        isLoadingUser,
        pattern,
        patternId,
        patternImages,
        sets,
        isMobile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

// all props are optional because they vary with route
ProviderInner.propTypes = {
  allTags: PropTypes.arrayOf(PropTypes.any).isRequired,
  children: PropTypes.oneOfType([
    PropTypes.element,
    PropTypes.arrayOf(PropTypes.element),
    PropTypes.node,
  ]).isRequired,
  colorBooks: PropTypes.arrayOf(PropTypes.any),
  createdByUser: PropTypes.objectOf(PropTypes.any),
  isLoadingUser: PropTypes.bool,
  pattern: PropTypes.objectOf(PropTypes.any),
  patternId: PropTypes.string,
  patternImages: PropTypes.arrayOf(PropTypes.any),
  sets: PropTypes.arrayOf(PropTypes.any),
  // isMobile is managed by ProviderInner
  // not passed as a prop by a parent componet
  // so it's not in propTypes
};

// withRouter gives us location
// connect gives us dispatch
export const DatabaseProvider = withRouter(
  connect()(withDatabase(ProviderInner)),
);
export const DatabaseConsumer = AppContext.Consumer;

export default App;

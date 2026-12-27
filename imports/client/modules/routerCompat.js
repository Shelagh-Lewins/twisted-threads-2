import React, { useMemo } from 'react';
import PropTypes from 'prop-types';
import {
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from './reactRouter';

export function useRouterHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  const action = useNavigationType();

  return useMemo(
    () => ({
      action,
      location,
      push: (to) => navigate(to),
      replace: (to) => navigate(to, { replace: true }),
    }),
    [action, location, navigate],
  );
}

function useRouterProps() {
  const location = useLocation();
  const params = useParams();

  return {
    history: useRouterHistory(),
    location,
    match: { params },
  };
}

export function withRouter(Component) {
  function WithRouter(props) {
    const routerProps = useRouterProps();
    return <Component {...props} {...routerProps} />;
  }

  WithRouter.displayName = `withRouter(${Component.displayName || Component.name || 'Component'})`;
  return WithRouter;
}

export function RoutedPage({ component: Component, params = {} }) {
  const routerProps = useRouterProps();
  return (
    <Component
      {...routerProps}
      match={{
        ...routerProps.match,
        params: { ...routerProps.match.params, ...params },
      }}
    />
  );
}

RoutedPage.propTypes = {
  component: PropTypes.elementType.isRequired,
  params: PropTypes.objectOf(PropTypes.string),
};

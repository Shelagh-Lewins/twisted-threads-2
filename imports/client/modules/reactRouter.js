// Meteor leaves import.meta in the ESM build, so use React Router's CommonJS entry.
export {
  BrowserRouter,
  Link,
  matchPath,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from 'react-router/dist/development/index.js';

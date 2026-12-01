import { Navigate, Outlet, useLocation } from 'react-router'
import { hasValidConsent } from '../writer'

// Pages behind this wrapper need a valid consent; otherwise the writer is sent to the consent screen,
// which returns them to the requested page (router state "from", with its query string) after acceptance.
export default function RequireConsent() {
  const { pathname, search } = useLocation()
  return hasValidConsent() ? <Outlet /> : <Navigate to="/" replace state={{ from: pathname + search }} />
}

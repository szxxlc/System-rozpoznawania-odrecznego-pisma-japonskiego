import { Navigate, Outlet } from 'react-router'
import { hasValidConsent } from '../writer'

// Pages behind this wrapper need a valid consent; otherwise the writer is sent to the consent screen.
export default function RequireConsent() {
  return hasValidConsent() ? <Outlet /> : <Navigate to="/" replace />
}

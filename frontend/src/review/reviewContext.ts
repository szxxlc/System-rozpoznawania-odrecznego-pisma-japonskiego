import { useOutletContext } from 'react-router'

export type ReviewContext = {
  token: string
  /** Forget the token (optionally explaining why on the login form). */
  logout: (message?: string) => void
}

export const useReviewContext = () => useOutletContext<ReviewContext>()

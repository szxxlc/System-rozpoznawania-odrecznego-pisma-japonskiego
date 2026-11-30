import { createBrowserRouter, type RouteObject } from 'react-router'
import Layout from './components/Layout'
import RequireConsent from './components/RequireConsent'
import ConsentPage from './pages/ConsentPage'
import NotFoundPage from './pages/NotFoundPage'
import ResultPage from './pages/ResultPage'
import WritingPage from './pages/WritingPage'
import ReviewDetail from './review/ReviewDetail'
import ReviewLayout from './review/ReviewLayout'
import ReviewList from './review/ReviewList'

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <ConsentPage /> },
      {
        element: <RequireConsent />,
        children: [
          { path: '/write', element: <WritingPage mode="exercise" /> },
          { path: '/collect', element: <WritingPage mode="collection" /> },
          { path: '/result', element: <ResultPage /> },
        ],
      },
      // Reviewer panel: not linked from the navigation and protected by a token, not by consent.
      {
        path: '/review',
        element: <ReviewLayout />,
        children: [
          { index: true, element: <ReviewList /> },
          { path: ':sampleId', element: <ReviewDetail /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)

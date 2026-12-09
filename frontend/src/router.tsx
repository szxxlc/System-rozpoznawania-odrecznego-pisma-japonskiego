import { createBrowserRouter, type RouteObject } from 'react-router'
import Layout from './components/Layout'
import RequireConsent from './components/RequireConsent'
import FixedLanguage from './i18n/FixedLanguage'
import CollectionPage from './pages/CollectionPage'
import ConsentPage from './pages/ConsentPage'
import NotFoundPage from './pages/NotFoundPage'
import ResultPage from './pages/ResultPage'
import WritingPage from './pages/WritingPage'
import ReviewDetail from './review/ReviewDetail'
import ReviewExport from './review/ReviewExport'
import ReviewLayout from './review/ReviewLayout'
import ReviewList from './review/ReviewList'
import ReviewQuick from './review/ReviewQuick'

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <ConsentPage /> },
      {
        element: <RequireConsent />,
        children: [
          { path: '/write', element: <WritingPage /> },
          { path: '/collect', element: <CollectionPage /> },
          { path: '/result', element: <ResultPage /> },
        ],
      },
      // Reviewer panel: not linked from the navigation and protected by a token, not by consent.
      // It stays Polish whatever the participant language is (shared components follow the pinned language).
      {
        path: '/review',
        element: (
          <FixedLanguage lang="pl">
            <ReviewLayout />
          </FixedLanguage>
        ),
        children: [
          { index: true, element: <ReviewList /> },
          { path: 'export', element: <ReviewExport /> },
          { path: 'quick', element: <ReviewQuick /> },
          { path: ':sampleId', element: <ReviewDetail /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)

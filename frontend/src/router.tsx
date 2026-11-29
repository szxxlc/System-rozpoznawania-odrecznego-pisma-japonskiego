import { createBrowserRouter, type RouteObject } from 'react-router'
import Layout from './components/Layout'
import ConsentPage from './pages/ConsentPage'
import NotFoundPage from './pages/NotFoundPage'
import ResultPage from './pages/ResultPage'
import WritePage from './pages/WritePage'

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <ConsentPage /> },
      { path: '/write', element: <WritePage /> },
      { path: '/result', element: <ResultPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)

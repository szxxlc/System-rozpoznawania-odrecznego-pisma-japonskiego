import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, type InitialEntry } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { vi } from 'vitest'
import { dictionaries } from './i18n/context'
import LanguageProvider from './i18n/LanguageProvider'
import { storeLanguage, type Lang } from './i18n/language'
import { routes } from './router'

// Shared by the page tests: pointer events on the canvas, a fetch mock and the router.
export const pointer = (extra: PointerEventInit = {}): PointerEventInit => ({
  pointerId: 1,
  pointerType: 'mouse',
  isPrimary: true,
  button: 0,
  pressure: 0.5,
  clientX: 50,
  clientY: 60,
  ...extra,
})

// The tests default to Polish; pass `lang` to start the app in another language.
export function renderAt(entry: InitialEntry, lang: Lang = 'pl') {
  storeLanguage(lang)
  render(
    <LanguageProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [entry] })} />
    </LanguageProvider>,
  )
}

// The provider keeps <html lang> in step with the current language, so the label follows it.
// Renders a single component under the language provider (the pages go through renderAt).
export function renderIn(ui: ReactElement, lang: Lang = 'pl') {
  storeLanguage(lang)
  return render(ui, { wrapper: LanguageProvider })
}

// The provider keeps <html lang> in step with the current language, so the label follows it.
export function drawStroke() {
  const canvas = screen.getByLabelText(dictionaries[document.documentElement.lang as Lang].common.writingAreaAria)
  fireEvent.pointerDown(canvas, pointer())
  fireEvent.pointerMove(canvas, pointer({ clientX: 90, clientY: 100 }))
  fireEvent.pointerUp(canvas, pointer({ clientX: 90, clientY: 100 }))
}


export type Reply = number | 'network'

function answer(next: Reply) {
  return next === 'network'
    ? Promise.reject(new TypeError('network'))
    : Promise.resolve({ status: next, json: () => Promise.resolve({}) })
}

// Fetch mock answering sample submissions with the given statuses in turn ('network' rejects instead).
// Consent recordings are answered by `consentReplies` the same way (201 by default). Other calls (the
// footer's health check) always fail, so they do not use up the replies.
export function mockFetch(replies: Reply[] | Reply, consentReplies: Reply[] | Reply = 201) {
  const queues = { '/api/samples': [replies].flat(), '/api/consents': [consentReplies].flat() }
  const fn = vi.fn((url: string) => {
    const queue = queues[url as keyof typeof queues]
    if (!queue) return Promise.reject(new TypeError('network'))
    return answer(queue.length > 1 ? queue.shift()! : queue[0])
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

// The footer also calls the health endpoint, so look at sample submissions only.
export const submissions = (fn: ReturnType<typeof mockFetch>) =>
  (fn.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url === '/api/samples')
export const consentPosts = (fn: ReturnType<typeof mockFetch>) =>
  (fn.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url === '/api/consents')
export const sentBodies = (fn: ReturnType<typeof mockFetch>) => submissions(fn).map(([, init]) => JSON.parse(init.body as string))

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../router'
import { acceptConsent, withdrawConsent } from '../writer'

const pointer = (extra: PointerEventInit = {}): PointerEventInit => ({
  pointerId: 1,
  pointerType: 'mouse',
  isPrimary: true,
  button: 0,
  pressure: 0.5,
  clientX: 50,
  clientY: 60,
  ...extra,
})

function renderAt(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

function drawStroke() {
  const canvas = screen.getByLabelText('Pole do pisania znaku')
  fireEvent.pointerDown(canvas, pointer())
  fireEvent.pointerMove(canvas, pointer({ clientX: 90, clientY: 100 }))
  fireEvent.pointerUp(canvas, pointer({ clientX: 90, clientY: 100 }))
}

const prompt = () => screen.getByRole('heading', { level: 1 }).nextElementSibling!.textContent

// Fetch mock answering sample submissions with the given statuses in turn ('network' rejects instead).
// Other calls (the footer's health check) always fail, so they do not use up the replies.
function mockFetch(...replies: (number | 'network')[]) {
  const fn = vi.fn((url: string) => {
    if (url !== '/api/samples') return Promise.reject(new TypeError('network'))
    const next = replies.length > 1 ? replies.shift()! : replies[0]
    return next === 'network'
      ? Promise.reject(new TypeError('network'))
      : Promise.resolve({ status: next, json: () => Promise.resolve({}) })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

// The footer also calls the health endpoint, so look at sample submissions only.
const submissions = (fn: ReturnType<typeof mockFetch>) =>
  (fn.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url === '/api/samples')
const sentBodies = (fn: ReturnType<typeof mockFetch>) => submissions(fn).map(([, init]) => JSON.parse(init.body as string))

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  withdrawConsent()
  acceptConsent({ handedness: 'right', japanese_level: 'none' })
})

describe('WritingPage', () => {
  it('exercise mode shows the romaji prompt but no glyph or stroke order', () => {
    renderAt('/write')
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
    expect(prompt()).toMatch(/^Napisz znak: [a-z]+ \((hiragana|katakana)\)$/)
    expect(screen.queryByRole('img', { name: /Wzorzec znaku/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /kolejność kresek/ })).not.toBeInTheDocument()
  })

  it('collection mode shows the template and the stroke order toggle', () => {
    renderAt('/collect')
    expect(screen.getByRole('heading', { name: 'Przepisz znak' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Wzorzec znaku/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pokaż kolejność kresek' })).toBeInTheDocument()
  })

  it('disables Wyślij until something is drawn', () => {
    renderAt('/write')
    expect(screen.getByRole('button', { name: 'Wyślij' })).toBeDisabled()
    drawStroke()
    expect(screen.getByRole('button', { name: 'Wyślij' })).toBeEnabled()
  })

  it('sends the sample and opens the result with the mode', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/collect')
    drawStroke()
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))

    expect(await screen.findByRole('heading', { name: 'Próbka zapisana' })).toBeInTheDocument()
    const [body] = sentBodies(fetchMock)
    expect(body.task.mode).toBe('collection')
    expect(body.task.reference_glyph_shown).toBe(true)
    expect(body.device.pointer_type).toBe('mouse')
    expect(screen.getByRole('link', { name: 'Następny znak' })).toHaveAttribute('href', '/collect')
  })

  it('after a network error shows an alert and retries with the identical body', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch('network', 201)
    renderAt('/write')
    drawStroke()
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nie udało się wysłać – sprawdź połączenie i spróbuj ponownie.',
    )

    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    await screen.findByRole('heading', { name: 'Próbka zapisana' })
    const [first, second] = sentBodies(fetchMock)
    expect(second).toEqual(first)
    expect(first.task.mode).toBe('exercise')
    expect(first.task.reference_glyph_shown).toBe(false)
  })

  it('uses a new sample_id when the drawing changed after a failure', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(500, 201)
    renderAt('/write')
    drawStroke()
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Coś poszło nie tak po stronie serwera')

    fireEvent.pointerDown(screen.getByLabelText('Pole do pisania znaku'), pointer({ clientX: 10, clientY: 10 }))
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    await waitFor(() => expect(submissions(fetchMock)).toHaveLength(2))
    const [first, second] = sentBodies(fetchMock)
    expect(second.sample_id).not.toBe(first.sample_id)
    expect(second.strokes).toHaveLength(2)
  })

  it('uses a new sample_id when retrying after a conflict', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(409, 201)
    renderAt('/write')
    drawStroke()
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    await screen.findByRole('heading', { name: 'Próbka zapisana' })
    const [first, second] = sentBodies(fetchMock)
    expect(second.sample_id).not.toBe(first.sample_id)
  })

  it('shows messages for too large and invalid samples', async () => {
    const user = userEvent.setup()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch(413, 422)
    renderAt('/write')
    drawStroke()
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Zapis jest za duży – wyczyść pole i napisz znak ponownie.',
    )
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Próbka ma niepoprawny format.'))
    expect(error).toHaveBeenCalled()
  })

  it('Pomiń znak draws another character and clears the canvas state', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/write')
    drawStroke()
    const before = prompt()
    await user.click(screen.getByRole('button', { name: 'Pomiń znak' }))
    expect(prompt()).not.toBe(before)
    expect(screen.getByRole('button', { name: 'Wyślij' })).toBeDisabled()
    expect(submissions(fetchMock)).toHaveLength(0)
  })
})

describe('ResultPage', () => {
  it('without a saved sample offers both modes', () => {
    renderAt('/result')
    const page = within(screen.getByRole('main'))
    expect(page.getByRole('link', { name: 'Ćwiczenie' })).toHaveAttribute('href', '/write')
    expect(page.getByRole('link', { name: 'Zbieranie danych' })).toHaveAttribute('href', '/collect')
  })
})

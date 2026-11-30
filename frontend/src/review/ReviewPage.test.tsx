import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { classes } from '../classes'
import { routes } from '../router'
import type { ReviewDetail, ReviewItem } from './reviewApi'

const idOf = (character: string) => classes.find((c) => c.character === character)!.id
const A = idOf('あ')
const O = idOf('お')
const KA = idOf('か')

const item = (n: number, changes: Partial<ReviewItem> = {}): ReviewItem => ({
  sample_id: `s${n}`,
  received_at: '2026-11-30T10:00:00Z',
  expected_class_id: A,
  expected_character: 'あ',
  mode: 'collection',
  pointer_type: 'mouse',
  predicted_class_id: O,
  predicted_character: 'お',
  ai_marked_correct: false,
  user_final_marked_correct: true,
  status: 'unreviewed',
  verified_class_id: null,
  usable_for_training: false,
  reviewer: null,
  ...changes,
})

const detail = (changes: Partial<ReviewDetail> = {}): ReviewDetail => ({
  schema_version: '1.0.0',
  sample_id: 's1',
  session_id: 'x',
  writer_id: 'w',
  created_at: '2026-11-30T09:59:00Z',
  app_version: '0.0.0',
  class_set_version: 'kana92-v1',
  consent_version: '2',
  task: { expected_class_id: A, expected_character: 'あ', mode: 'collection', reference_glyph_shown: true },
  device: { pointer_type: 'touch', user_agent: null, platform: null },
  canvas: { width_css_px: 360, height_css_px: 360, device_pixel_ratio: 1 },
  strokes: [{ points: [{ x: 10, y: 10, t: 0 }] }],
  clear_count: 0,
  inference: {
    model_version: 'mock',
    predicted_class_id: O,
    predicted_character: 'お',
    score: 0.9,
    top_k: [{ class_id: O, score: 0.9 }],
    created_at: '2026-11-30T10:00:00Z',
  },
  feedback: { ai_marked_correct: false, user_final_marked_correct: true, created_at: '2026-11-30T10:00:00Z' },
  received_at: '2026-11-30T10:00:00Z',
  history: [],
  ...changes,
})

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown }

function mockApi(handler: Handler) {
  const fn = vi.fn((url: string, init?: RequestInit) => {
    const { status, body } = url === '/api/health' ? { status: 200, body: { status: 'ok' } } : handler(url, init)
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) })
  })
  vi.stubGlobal('fetch', fn)
  const calls = () => fn.mock.calls.filter(([url]) => url !== '/api/health') as unknown as [string, RequestInit?][]
  return { calls }
}

function renderAt(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

const login = async (user: ReturnType<typeof userEvent.setup>, token = 'secret') => {
  await user.type(screen.getByLabelText('Token recenzenta'), token)
  await user.click(screen.getByRole('button', { name: 'Zaloguj' }))
}

describe('review panel', () => {
  beforeEach(() => sessionStorage.clear())

  it('asks for a token without consent, stores it per tab and logs out', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi(() => ({ status: 200, body: { total: 0, items: [] } }))
    renderAt('/review')
    expect(screen.getByRole('heading', { name: 'Panel recenzji' })).toBeInTheDocument()
    expect(calls()).toHaveLength(0)

    await login(user)

    expect(await screen.findByText('Liczba próbek: 0')).toBeInTheDocument()
    expect(sessionStorage.getItem('momo.reviewer.v1')).toBe('secret')
    expect(calls()[0][1]?.headers).toMatchObject({ Authorization: 'Bearer secret' })

    await user.click(screen.getByRole('button', { name: 'Wyloguj' }))
    expect(screen.getByLabelText('Token recenzenta')).toBeInTheDocument()
    expect(sessionStorage.getItem('momo.reviewer.v1')).toBeNull()
  })

  it('returns to the login form when the server rejects the token', async () => {
    sessionStorage.setItem('momo.reviewer.v1', 'old')
    mockApi(() => ({ status: 401, body: { detail: 'invalid reviewer token' } }))
    renderAt('/review')

    expect(await screen.findByText('Nieprawidłowy token recenzenta.')).toBeInTheDocument()
    expect(screen.getByLabelText('Token recenzenta')).toBeInTheDocument()
    expect(sessionStorage.getItem('momo.reviewer.v1')).toBeNull()
  })

  it('says so when the panel is disabled on the server', async () => {
    sessionStorage.setItem('momo.reviewer.v1', 'any')
    mockApi(() => ({ status: 404, body: { detail: 'not found' } }))
    renderAt('/review')

    expect(await screen.findByRole('alert')).toHaveTextContent('wyłączony')
  })

  describe('list', () => {
    beforeEach(() => sessionStorage.setItem('momo.reviewer.v1', 'secret'))

    it('shows the samples in a table with the total', async () => {
      mockApi(() => ({
        status: 200,
        body: {
          total: 2,
          items: [
            item(1, { status: 'verified', verified_class_id: KA, usable_for_training: true, reviewer: 'anna' }),
            item(2, { predicted_class_id: null, predicted_character: null, ai_marked_correct: null, user_final_marked_correct: null }),
          ],
        },
      }))
      renderAt('/review')

      expect(await screen.findByText('Liczba próbek: 2')).toBeInTheDocument()
      const rows = screen.getAllByRole('row')
      expect(rows).toHaveLength(3)
      const first = within(rows[1])
      expect(first.getByText('あ (a)')).toBeInTheDocument()
      expect(first.getByText('お (o)')).toBeInTheDocument()
      expect(first.getByText('zweryfikowana')).toBeInTheDocument()
      expect(first.getByText('か (ka)')).toBeInTheDocument()
      expect(first.getByText('anna')).toBeInTheDocument()
      expect(within(rows[2]).getByText('niezweryfikowana')).toBeInTheDocument()
    })

    it('builds the query from the filters', async () => {
      const user = userEvent.setup()
      const { calls } = mockApi(() => ({ status: 200, body: { total: 0, items: [] } }))
      renderAt('/review')
      await screen.findByText('Liczba próbek: 0')

      await user.selectOptions(screen.getByLabelText('Znak zadany'), 'あ (a)')
      await user.selectOptions(screen.getByLabelText('Znak rozpoznany'), 'お (o)')
      await user.selectOptions(screen.getByLabelText('Zmiana oceny przez użytkownika'), 'tak')
      await user.selectOptions(screen.getByLabelText('Urządzenie'), 'dotyk')
      await user.selectOptions(screen.getByLabelText('Tryb'), 'ćwiczenie')
      await user.selectOptions(screen.getByLabelText('Status'), 'odrzucona')

      await vi.waitFor(() => {
        const query = new URLSearchParams(calls().at(-1)![0].split('?')[1])
        expect(Object.fromEntries(query)).toEqual({
          expected_class_id: String(A),
          predicted_class_id: String(O),
          user_changed: 'true',
          pointer_type: 'touch',
          mode: 'exercise',
          status: 'rejected',
          limit: '50',
          offset: '0',
        })
      })
    })

    it('starts from the filters in the address and loads more on demand', async () => {
      const user = userEvent.setup()
      const { calls } = mockApi((url) =>
        url.includes('offset=0')
          ? { status: 200, body: { total: 2, items: [item(1)] } }
          : { status: 200, body: { total: 2, items: [item(2)] } },
      )
      renderAt('/review?status=verified')

      expect(await screen.findByLabelText('Status')).toHaveValue('verified')
      await screen.findByText('Liczba próbek: 2')
      expect(screen.getAllByRole('row')).toHaveLength(2)

      await user.click(screen.getByRole('button', { name: 'Więcej' }))

      await vi.waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3))
      expect(calls().at(-1)![0]).toBe('/api/review/samples?status=verified&limit=50&offset=1')
      expect(screen.queryByRole('button', { name: 'Więcej' })).not.toBeInTheDocument()
    })

    it('opens a sample and goes back to the same filters', async () => {
      const user = userEvent.setup()
      mockApi((url) =>
        url.startsWith('/api/review/samples/')
          ? { status: 200, body: detail() }
          : { status: 200, body: { total: 1, items: [item(1)] } },
      )
      renderAt('/review?mode=collection')

      await user.click(await screen.findByRole('link', { name: /2026/ }))
      expect(await screen.findByRole('heading', { name: 'Historia decyzji' })).toBeInTheDocument()

      await user.click(screen.getByRole('link', { name: '← Wróć do listy' }))
      expect(await screen.findByLabelText('Tryb')).toHaveValue('collection')
    })
  })

  describe('detail', () => {
    beforeEach(() => sessionStorage.setItem('momo.reviewer.v1', 'secret'))

    it('shows the sample context, the replay and the history', async () => {
      const review = { status: 'verified', verified_class_id: KA, usable_for_training: true, reviewer: 'anna', reviewed_at: '2026-11-30T11:00:00Z', notes: 'ok' } as const
      mockApi(() => ({
        status: 200,
        body: detail({ review, history: [{ reviewer: 'anna', created_at: '2026-11-30T11:00:00Z', review }] }),
      }))
      renderAt('/review/s1')

      expect(await screen.findByRole('img', { name: 'Zapis próbki' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Odtwórz' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Wzorzec znaku あ (a)' })).toBeInTheDocument()
      expect(screen.getByText(/お \(o\) – wynik 0\.90/)).toBeInTheDocument()
      expect(screen.getByText('dotyk')).toBeInTheDocument()
      expect(screen.getByText('Aktualny status: zweryfikowana (anna)')).toBeInTheDocument()
      expect(screen.getByRole('listitem')).toHaveTextContent('anna: zweryfikowana jako か (ka), do treningu (ok)')
      expect(screen.getByLabelText('Faktycznie napisany znak')).toHaveValue(String(KA))
    })

    it('posts a verification with another class and reloads the sample', async () => {
      const user = userEvent.setup()
      let stored: ReviewDetail = detail()
      const { calls } = mockApi((_url, init) => {
        if (init?.method === 'POST') {
          const body = JSON.parse(init.body as string)
          const review = { ...body, reviewer: 'anna', reviewed_at: '2026-11-30T11:00:00Z' }
          stored = detail({ review, history: [{ reviewer: 'anna', created_at: review.reviewed_at, review }] })
          return { status: 200, body: review }
        }
        return { status: 200, body: stored }
      })
      renderAt('/review/s1')

      const select = await screen.findByLabelText('Faktycznie napisany znak')
      expect(select).toHaveValue(String(A)) // defaults to the expected class
      expect(screen.getByLabelText('Przydatna do treningu')).toBeChecked()
      await user.selectOptions(select, 'か (ka)')
      await user.type(screen.getByLabelText('Notatki'), 'wygląda jak か')
      await user.click(screen.getByRole('button', { name: 'Zweryfikuj' }))

      expect(await screen.findByText('Aktualny status: zweryfikowana (anna)')).toBeInTheDocument()
      const post = calls().find(([, init]) => init?.method === 'POST')!
      expect(post[0]).toBe('/api/review/samples/s1')
      expect(JSON.parse(post[1]!.body as string)).toEqual({
        status: 'verified',
        verified_class_id: KA,
        usable_for_training: true,
        notes: 'wygląda jak か',
      })
      expect(screen.getByRole('listitem')).toHaveTextContent('anna: zweryfikowana jako か (ka)')
    })

    it('rejects and reverts with the matching payloads', async () => {
      const user = userEvent.setup()
      const { calls } = mockApi((_url, init) =>
        init?.method === 'POST' ? { status: 200, body: {} } : { status: 200, body: detail() },
      )
      renderAt('/review/s1')

      await user.click(await screen.findByRole('button', { name: 'Odrzuć' }))
      await vi.waitFor(() => expect(calls().filter(([, i]) => i?.method === 'POST')).toHaveLength(1))
      await user.click(await screen.findByRole('button', { name: 'Cofnij do niezweryfikowanej' }))
      await vi.waitFor(() => expect(calls().filter(([, i]) => i?.method === 'POST')).toHaveLength(2))

      const bodies = calls()
        .filter(([, i]) => i?.method === 'POST')
        .map(([, i]) => JSON.parse(i!.body as string))
      expect(bodies[0]).toEqual({ status: 'rejected', verified_class_id: null, usable_for_training: false, notes: null })
      expect(bodies[1]).toEqual({ status: 'unreviewed', verified_class_id: null, usable_for_training: false, notes: null })
    })

    it('shows the server messages when a decision is refused', async () => {
      const user = userEvent.setup()
      mockApi((_url, init) =>
        init?.method === 'POST'
          ? { status: 422, body: { detail: ['review/verified_class_id: unknown class'] } }
          : { status: 200, body: detail() },
      )
      renderAt('/review/s1')

      await user.click(await screen.findByRole('button', { name: 'Zweryfikuj' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('review/verified_class_id: unknown class')
      expect(screen.getByRole('button', { name: 'Zweryfikuj' })).toBeEnabled()
    })

    it('reports a missing sample', async () => {
      mockApi(() => ({ status: 404, body: { detail: 'sample not found' } }))
      renderAt('/review/nope')

      expect(await screen.findByRole('alert')).toHaveTextContent('Nie znaleziono próbki.')
    })
  })
})

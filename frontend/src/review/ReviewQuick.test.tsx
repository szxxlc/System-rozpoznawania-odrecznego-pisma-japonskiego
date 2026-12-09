import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { classes } from '../classes'
import { routes } from '../router'
import type { ReviewDetail, ReviewItem } from './reviewApi'

const idOf = (character: string) => classes.find((c) => c.character === character)!.id
const A = idOf('あ')
const O = idOf('お')
const KA = idOf('か')
const SPEED_KEY = 'momo.reviewer.speed.v1'

const item = (id: string, expected: number, changes: Partial<ReviewItem> = {}): ReviewItem => ({
  sample_id: id,
  received_at: '2026-11-30T10:00:00Z',
  expected_class_id: expected,
  expected_character: classes[expected].character,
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

const detailOf = (it: ReviewItem): ReviewDetail =>
  ({
    sample_id: it.sample_id,
    task: { expected_class_id: it.expected_class_id },
    canvas: { width_css_px: 360, height_css_px: 360, device_pixel_ratio: 1 },
    strokes: [{ points: [{ x: 10, y: 10, t: 0 }, { x: 100, y: 100, t: 50 }] }],
    history: [],
  }) as unknown as ReviewDetail

type Server = { calls: () => [string, RequestInit?][]; decisions: () => { id: string; body: Record<string, unknown> }[] }

// Fake review server: the queue is the unreviewed items in order, a decision removes (or, when unreviewed, restores) one.
function mockServer(initial: ReviewItem[], postStatus = 200, postDetail?: string, pageSize = Infinity): Server {
  const all = [...initial]
  const unreviewed = new Set(all.map((i) => i.sample_id))
  const queue = () => all.filter((i) => unreviewed.has(i.sample_id))
  const fn = vi.fn((url: string, init?: RequestInit) => {
    let status = 200
    let body: unknown = {}
    const path = url.split('?')[0]
    if (url === '/api/health') body = { status: 'ok' }
    else if (path === '/api/review/samples') {
      const offset = Number(new URLSearchParams(url.split('?')[1]).get('offset') ?? 0)
      body = { total: queue().length, items: queue().slice(offset, offset + pageSize) }
    } else if (path === '/api/review/queue/groups') {
      const counts = new Map<number, number>()
      for (const i of queue()) counts.set(i.expected_class_id, (counts.get(i.expected_class_id) ?? 0) + 1)
      body = { groups: [...counts].map(([expected_class_id, count]) => ({ expected_class_id, count })), total: queue().length }
    } else if (init?.method === 'POST') {
      status = postStatus
      body = postDetail ? { detail: postDetail } : {}
      const id = decodeURIComponent(path.split('/').pop()!)
      if (status === 200) {
        if (JSON.parse(init.body as string).status === 'unreviewed') unreviewed.add(id)
        else unreviewed.delete(id)
      }
    } else {
      body = detailOf(all.find((i) => url.endsWith(`/${i.sample_id}`))!)
    }
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) })
  })
  vi.stubGlobal('fetch', fn)
  const calls = () => fn.mock.calls.filter(([url]) => url !== '/api/health') as unknown as [string, RequestInit?][]
  const decisions = () =>
    calls()
      .filter(([, init]) => init?.method === 'POST')
      .map(([url, init]) => ({ id: url.split('/').pop()!, body: JSON.parse(init!.body as string) }))
  return { calls, decisions }
}

const three = () => [item('s1', A), item('s2', A), item('s3', KA)]

function renderQuick() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/review/quick'] })} />)
}

const counter = (text: string) => screen.findByText(text)
const setup = () => userEvent.setup()

describe('quick review', () => {
  beforeEach(() => {
    sessionStorage.setItem('momo.reviewer.v1', 'secret')
    localStorage.clear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is linked from the review navigation', async () => {
    mockServer([])
    renderQuick()
    expect(await screen.findByRole('link', { name: 'Szybka weryfikacja' })).toHaveAttribute('href', '/review/quick')
  })

  it('shows an empty queue message', async () => {
    mockServer([])
    renderQuick()
    expect(await screen.findByText('Brak niezweryfikowanych próbek do oceny.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBeDisabled()
  })

  it('goes through the characters group by group with the counters', async () => {
    const user = setup()
    const server = mockServer(three())
    renderQuick()

    expect(await counter('1 z 2 w tej grupie / 3 łącznie')).toBeInTheDocument()
    expect(screen.getByText('あ (a)', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText('お (o)', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText('mysz', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText('zbieranie danych', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByAltText('Kolejność kresek znaku あ')).toBeInTheDocument()
    const query = new URLSearchParams(server.calls()[0][0].split('?')[1])
    expect(Object.fromEntries(query)).toMatchObject({ status: 'unreviewed', sort: 'class' })

    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(await counter('2 z 2 w tej grupie / 3 łącznie')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(await counter('1 z 1 w tej grupie / 3 łącznie')).toBeInTheDocument()
    expect(screen.getByText('か (ka)', { selector: 'dd' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(await screen.findByText('Brak niezweryfikowanych próbek do oceny.')).toBeInTheDocument()
    expect(screen.getByText('Ocenione w tej sesji: 3')).toBeInTheDocument()
  })

  it('sends the three decisions with the right bodies', async () => {
    const user = setup()
    const server = mockServer([item('s1', A), item('s2', A), item('s3', A), item('s4', A)])
    renderQuick()
    await counter('1 z 4 w tej grupie / 4 łącznie')

    await user.click(screen.getByRole('button', { name: 'OK' }))
    await counter('2 z 4 w tej grupie / 4 łącznie')
    await user.click(screen.getByRole('button', { name: 'nieczytelny' }))
    await user.click(screen.getByRole('button', { name: 'Odrzuć' }))
    await counter('3 z 4 w tej grupie / 4 łącznie')
    await user.click(screen.getByRole('button', { name: 'Odrzuć' })) // the reason was reset
    await counter('4 z 4 w tej grupie / 4 łącznie')
    await user.click(screen.getByRole('button', { name: 'Inny znak' }))
    await user.click(screen.getByRole('button', { name: /^か/ }))
    await screen.findByText('Brak niezweryfikowanych próbek do oceny.')

    expect(server.decisions()).toEqual([
      { id: 's1', body: { status: 'verified', verified_class_id: A, usable_for_training: true, notes: null } },
      { id: 's2', body: { status: 'rejected', verified_class_id: null, usable_for_training: false, notes: 'nieczytelny' } },
      { id: 's3', body: { status: 'rejected', verified_class_id: null, usable_for_training: false, notes: null } },
      { id: 's4', body: { status: 'verified', verified_class_id: KA, usable_for_training: true, notes: null } },
    ])
  })

  it('finds a character in the picker by romaji and by the character itself', async () => {
    const user = setup()
    mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')

    await user.click(screen.getByRole('button', { name: 'Inny znak' }))
    const dialog = screen.getByRole('dialog', { name: 'Wybór znaku' })
    expect(screen.getByLabelText('Znak (romaji lub sam znak)')).toHaveFocus()
    const picks = () => screen.getAllByRole('button').filter((b) => dialog.contains(b) && b.textContent !== 'Anuluj')

    await user.type(screen.getByLabelText('Znak (romaji lub sam znak)'), 'ka')
    expect(picks().map((b) => b.textContent)).toContain('か ka')
    expect(picks().length).toBeLessThan(92)
    await user.clear(screen.getByLabelText('Znak (romaji lub sam znak)'))
    await user.type(screen.getByLabelText('Znak (romaji lub sam znak)'), 'お')
    expect(picks().map((b) => b.textContent)).toEqual(['お o'])
    await user.type(screen.getByLabelText('Znak (romaji lub sam znak)'), 'x')
    expect(screen.getByText('Brak pasujących znaków.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Anuluj' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('undoes several decisions in turn and puts the samples back', async () => {
    const user = setup()
    const server = mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')
    await user.click(screen.getByRole('button', { name: 'OK' }))
    await counter('2 z 2 w tej grupie / 3 łącznie')
    await user.click(screen.getByRole('button', { name: 'Odrzuć' }))
    await counter('1 z 1 w tej grupie / 3 łącznie')

    await user.click(screen.getByRole('button', { name: 'Cofnij' }))
    expect(await counter('2 z 2 w tej grupie / 3 łącznie')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cofnij' }))
    expect(await counter('1 z 2 w tej grupie / 3 łącznie')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBeDisabled()

    const undo = { status: 'unreviewed', verified_class_id: null, usable_for_training: false, notes: null }
    expect(server.decisions().slice(2)).toEqual([
      { id: 's2', body: undo },
      { id: 's1', body: undo },
    ])
  })

  it('has keyboard shortcuts for the decisions, undo, replay and speed', async () => {
    const user = setup()
    const raf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    const server = mockServer([item('s1', A), item('s2', A), item('s3', A), item('s4', A), item('s5', A)])
    renderQuick()
    await counter('1 z 5 w tej grupie / 5 łącznie')
    await waitFor(() => expect(raf).toHaveBeenCalledTimes(1)) // the replay starts by itself

    await user.keyboard(' ')
    await waitFor(() => expect(raf).toHaveBeenCalledTimes(2))
    await user.keyboard('4')
    expect(screen.getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{ArrowRight}')
    await counter('2 z 5 w tej grupie / 5 łącznie')
    await user.keyboard('{ArrowLeft}')
    await counter('3 z 5 w tej grupie / 5 łącznie')
    await user.keyboard('{Enter}')
    await counter('4 z 5 w tej grupie / 5 łącznie')
    await user.keyboard('{Backspace}')
    await counter('5 z 5 w tej grupie / 5 łącznie')
    await user.keyboard('z')
    await counter('4 z 5 w tej grupie / 5 łącznie')
    await user.keyboard('i')
    expect(screen.getByRole('dialog', { name: 'Wybór znaku' })).toBeInTheDocument()

    expect(server.decisions().map((d) => [d.id, d.body.status])).toEqual([
      ['s1', 'verified'],
      ['s2', 'rejected'],
      ['s3', 'verified'],
      ['s4', 'rejected'],
      ['s4', 'unreviewed'],
    ])
  })

  it('ignores the shortcuts while typing and while the picker is open', async () => {
    const user = setup()
    const server = mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')

    await user.type(screen.getByLabelText('Kod uczestnika (kilka po przecinku)'), 'iz1 {Backspace}{Enter}')
    expect(server.decisions()).toEqual([])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(document.body) // leave the field
    await user.keyboard('i')
    await user.keyboard('{ArrowRight}z{Backspace}')
    expect(server.decisions()).toEqual([])
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Znak (romaji lub sam znak)'), 'zi')
    expect(screen.getByLabelText('Znak (romaji lub sam znak)')).toHaveValue('zi')
    expect(server.decisions()).toEqual([])
  })

  it('remembers the replay speed', async () => {
    const user = setup()
    mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')
    expect(screen.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: '2×' }))
    expect(localStorage.getItem(SPEED_KEY)).toBe('2')
  })

  it('starts with the stored speed', async () => {
    localStorage.setItem(SPEED_KEY, '4')
    mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')
    expect(screen.getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('filters the queue by mode, device and participant codes', async () => {
    const user = setup()
    const server = mockServer(three())
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')

    await user.selectOptions(screen.getByLabelText('Tryb'), 'ćwiczenie')
    await user.selectOptions(screen.getByLabelText('Urządzenie'), 'rysik')
    await user.type(screen.getByLabelText('Kod uczestnika (kilka po przecinku)'), 'A1B2, C3D4')
    await user.click(screen.getByRole('button', { name: 'Zastosuj filtry' }))

    await waitFor(() => {
      const listCalls = server.calls().filter(([url]) => url.startsWith('/api/review/samples?'))
      const query = new URLSearchParams(listCalls.at(-1)![0].split('?')[1])
      expect(Object.fromEntries(query)).toMatchObject({ mode: 'exercise', pointer_type: 'pen', writer: 'A1B2, C3D4', status: 'unreviewed' })
    })
    const groups = server.calls().filter(([url]) => url.startsWith('/api/review/queue/groups')).at(-1)![0]
    expect(new URLSearchParams(groups.split('?')[1]).get('writer')).toBe('A1B2, C3D4')
  })

  it('logs out when a decision is refused with 401', async () => {
    const user = setup()
    mockServer(three(), 401, 'invalid reviewer token')
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')

    await user.click(screen.getByRole('button', { name: 'OK' }))

    expect(await screen.findByText('Nieprawidłowy token recenzenta.')).toBeInTheDocument()
    expect(screen.getByLabelText('Token recenzenta')).toBeInTheDocument()
  })

  it('shows another error inline and keeps the sample', async () => {
    const user = setup()
    mockServer(three(), 422, 'bad decision')
    renderQuick()
    await counter('1 z 2 w tej grupie / 3 łącznie')

    await user.click(screen.getByRole('button', { name: 'OK' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('bad decision')
    expect(screen.getByText('1 z 2 w tej grupie / 3 łącznie')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OK' })).toBeEnabled()
  })

  it('shows the server message for an unknown participant code', async () => {
    const user = setup()
    const fn = vi.fn((url: string) => {
      const bad = url.includes('writer=')
      return Promise.resolve({
        ok: !bad,
        status: bad ? 422 : 200,
        json: () => Promise.resolve(bad ? { detail: 'unknown writer code: ZZ' } : url.includes('groups') ? { groups: [], total: 0 } : { total: 0, items: [] }),
      })
    })
    vi.stubGlobal('fetch', fn)
    renderQuick()
    await screen.findByText('Brak niezweryfikowanych próbek do oceny.')

    await user.type(screen.getByLabelText('Kod uczestnika (kilka po przecinku)'), 'ZZ')
    await user.click(screen.getByRole('button', { name: 'Zastosuj filtry' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('unknown writer code: ZZ')
  })

  it('loads the next pages while the queue runs low, without repeating samples', async () => {
    const user = setup()
    const many = Array.from({ length: 8 }, (_, n) => item(`s${n + 1}`, A))
    const server = mockServer(many, 200, undefined, 3)
    renderQuick()
    await counter('1 z 8 w tej grupie / 8 łącznie')

    await waitFor(() => {
      const offsets = server.calls().filter(([url]) => url.startsWith('/api/review/samples?')).map(([url]) => new URLSearchParams(url.split('?')[1]).get('offset'))
      expect(offsets).toEqual(['0', '3'])
    })
    for (let n = 2; n <= 8; n++) {
      await user.click(screen.getByRole('button', { name: 'OK' }))
      await counter(`${n} z 8 w tej grupie / 8 łącznie`)
    }
    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(await screen.findByText('Brak niezweryfikowanych próbek do oceny.')).toBeInTheDocument()
    expect(server.decisions().map((d) => d.id)).toEqual(many.map((i) => i.sample_id))
  })
})

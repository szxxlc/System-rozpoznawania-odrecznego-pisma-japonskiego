import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearProgress, loadProgress, PROGRESS_KEY, saveProgress, type Progress } from '../collection/progress'
import { drawStroke, mockFetch, renderAt, sentBodies, submissions } from '../test-helpers'
import { acceptConsent, getWriter, withdrawConsent } from '../writer'

type User = ReturnType<typeof userEvent.setup>

const start = (user: User) => user.click(screen.getByRole('button', { name: 'Zaczynam' }))
const send = async (user: User) => {
  drawStroke()
  await user.click(screen.getByRole('button', { name: 'Wyślij' }))
}
const position = () => screen.getByText(/^Znak \d+ \/ \d+$/).textContent

function savedSeries(plan: number[], index = 0, extra: Partial<Progress> = {}): Progress {
  const progress: Progress = {
    version: 1,
    plan,
    index,
    repetitions: 1,
    savedCount: 0,
    skippedCount: 0,
    startedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  }
  saveProgress(progress)
  return progress
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  clearProgress()
  withdrawConsent()
  acceptConsent({ handedness: 'right', japanese_level: 'none' }, 'pl')
})

describe('CollectionPage start screen', () => {
  it('offers the repetitions with 1 by default and starts a series of 92 characters', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/collect')

    expect(screen.getByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('Liczba powtórzeń')).toHaveValue('1')
    await start(user)

    expect(screen.getByRole('heading', { name: 'Przepisz znak' })).toBeInTheDocument()
    expect(position()).toBe('Znak 1 / 92')
    expect(screen.getByRole('progressbar')).toHaveAttribute('max', '92')
    expect(screen.getByRole('img', { name: /Wzorzec znaku/ })).toBeInTheDocument()
    expect(loadProgress()?.plan).toHaveLength(92)
  })

  it('takes the repetitions from the link and builds 184 characters for two', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/collect?powtorzenia=2')

    expect(screen.getByLabelText('Liczba powtórzeń')).toHaveValue('2')
    await start(user)
    expect(position()).toBe('Znak 1 / 184')
  })

  it('lets the writer change the repetitions and ignores an invalid link value', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/collect?powtorzenia=9')

    expect(screen.getByLabelText('Liczba powtórzeń')).toHaveValue('1')
    await user.selectOptions(screen.getByLabelText('Liczba powtórzeń'), '3')
    await start(user)
    expect(position()).toBe('Znak 1 / 276')
  })

  it('offers to continue or restart a saved series', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    savedSeries(Array.from({ length: 92 }, (_, i) => i), 12)
    renderAt('/collect')

    expect(screen.queryByLabelText('Liczba powtórzeń')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kontynuuj serię (12 / 92)' }))
    expect(position()).toBe('Znak 13 / 92')
  })

  it('"Zacznij od nowa" clears the saved series', async () => {
    const user = userEvent.setup()
    savedSeries([1, 2, 3], 1)
    renderAt('/collect')

    await user.click(screen.getByRole('button', { name: 'Zacznij od nowa' }))
    expect(screen.getByLabelText('Liczba powtórzeń')).toBeInTheDocument()
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull()
  })
})

describe('CollectionPage series', () => {
  it('saves a sample and moves on without a result screen or a prediction', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/collect')
    await start(user)
    const [first] = loadProgress()!.plan
    await send(user)

    expect(await screen.findByText('Znak 2 / 92')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Próbka zapisana' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Wyślij' })).toBeDisabled()
    const [body] = sentBodies(fetchMock)
    expect(body.task).toMatchObject({ expected_class_id: first, mode: 'collection', reference_glyph_shown: true })
    expect(loadProgress()).toMatchObject({ index: 1, savedCount: 1, skippedCount: 0 })
    const urls = (fetchMock.mock.calls as unknown as [string][]).map(([url]) => url)
    expect(urls.some((url) => url.includes('predict'))).toBe(false)
  })

  it('records the stroke order as shown by default and keeps the hidden preference for the next character', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/collect')
    await start(user)

    expect(screen.getByRole('button', { name: 'Ukryj kolejność kresek' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('img', { name: /Kolejność kresek/ })).toBeInTheDocument()
    await send(user)
    await screen.findByText('Znak 2 / 92')

    await user.click(screen.getByRole('button', { name: 'Ukryj kolejność kresek' }))
    expect(screen.queryByRole('img', { name: /Kolejność kresek/ })).not.toBeInTheDocument()
    await send(user)
    await screen.findByText('Znak 3 / 92')

    const [first, second] = sentBodies(fetchMock)
    expect(first.schema_version).toBe('1.1.0')
    expect(first.task.stroke_order_shown).toBe(true)
    // The diagram was visible when this character was displayed, so hiding it later does not undo that.
    expect(second.task.stroke_order_shown).toBe(true)
    // The preference stays for the next character.
    expect(screen.getByRole('button', { name: 'Pokaż kolejność kresek' })).toHaveAttribute('aria-pressed', 'false')
  })

  describe('stroke order shown at any time while writing', () => {
    const toggle = (user: User, name: 'Ukryj kolejność kresek' | 'Pokaż kolejność kresek') =>
      user.click(screen.getByRole('button', { name }))

    it('records true when the diagram was visible and hidden before sending', async () => {
      const user = userEvent.setup()
      const fetchMock = mockFetch(201)
      renderAt('/collect')
      await start(user)
      await toggle(user, 'Ukryj kolejność kresek')
      await send(user)
      await screen.findByText('Znak 2 / 92')
      expect(sentBodies(fetchMock)[0].task.stroke_order_shown).toBe(true)
    })

    it('records false when the diagram stayed hidden for the whole character', async () => {
      const user = userEvent.setup()
      const fetchMock = mockFetch(201)
      renderAt('/collect')
      await start(user)
      await toggle(user, 'Ukryj kolejność kresek')
      await send(user)
      await screen.findByText('Znak 2 / 92')
      await send(user)
      await screen.findByText('Znak 3 / 92')
      expect(sentBodies(fetchMock)[1].task.stroke_order_shown).toBe(false)
    })

    it('records true when the diagram was hidden and shown again', async () => {
      const user = userEvent.setup()
      const fetchMock = mockFetch(201)
      renderAt('/collect')
      await start(user)
      await toggle(user, 'Ukryj kolejność kresek')
      await send(user)
      await screen.findByText('Znak 2 / 92')
      await toggle(user, 'Pokaż kolejność kresek')
      await toggle(user, 'Ukryj kolejność kresek')
      await send(user)
      await screen.findByText('Znak 3 / 92')
      expect(sentBodies(fetchMock)[1].task.stroke_order_shown).toBe(true)
    })

    it('does not carry the flag over to the next character', async () => {
      const user = userEvent.setup()
      const fetchMock = mockFetch(201)
      renderAt('/collect')
      await start(user)
      await send(user)
      await screen.findByText('Znak 2 / 92')
      await toggle(user, 'Ukryj kolejność kresek')
      await send(user)
      await screen.findByText('Znak 3 / 92')
      const [first, second] = sentBodies(fetchMock)
      expect(first.task.stroke_order_shown).toBe(true)
      expect(second.task.stroke_order_shown).toBe(true)
      await send(user)
      await screen.findByText('Znak 4 / 92')
      expect(sentBodies(fetchMock)[2].task.stroke_order_shown).toBe(false)
    })

    it('keeps the flag after clearing the drawing', async () => {
      const user = userEvent.setup()
      const fetchMock = mockFetch(201)
      renderAt('/collect')
      await start(user)
      await toggle(user, 'Ukryj kolejność kresek')
      drawStroke()
      await user.click(screen.getByRole('button', { name: 'Wyczyść' }))
      await send(user)
      await screen.findByText('Znak 2 / 92')
      expect(sentBodies(fetchMock)[0].task.stroke_order_shown).toBe(true)
    })
  })

  it('skips a character without sending anything', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/collect')
    await start(user)
    await user.click(screen.getByRole('button', { name: 'Pomiń' }))

    expect(position()).toBe('Znak 2 / 92')
    expect(submissions(fetchMock)).toHaveLength(0)
    expect(loadProgress()).toMatchObject({ index: 1, savedCount: 0, skippedCount: 1 })
  })

  it('shows an alert and stays on the character after a failure, then retries the identical body', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(['network', 201])
    renderAt('/collect')
    await start(user)
    await send(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się wysłać')
    expect(position()).toBe('Znak 1 / 92')
    await user.click(screen.getByRole('button', { name: 'Wyślij' }))
    expect(await screen.findByText('Znak 2 / 92')).toBeInTheDocument()
    const [first, second] = sentBodies(fetchMock)
    expect(second).toEqual(first)
  })

  it('pauses and resumes after the page is opened again', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/collect')
    await start(user)
    await send(user)
    await screen.findByText('Znak 2 / 92')

    await user.click(screen.getByRole('button', { name: 'Przerwij' }))
    expect(screen.getByRole('button', { name: 'Kontynuuj serię (1 / 92)' })).toBeInTheDocument()

    cleanup()
    renderAt('/collect')
    await user.click(screen.getByRole('button', { name: 'Kontynuuj serię (1 / 92)' }))
    expect(position()).toBe('Znak 2 / 92')
  })

  it('ends with a summary and clears the saved series', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    savedSeries([5, 6], 0)
    renderAt('/collect')
    await user.click(screen.getByRole('button', { name: /Kontynuuj serię/ }))

    await user.click(screen.getByRole('button', { name: 'Pomiń' }))
    await send(user)

    expect(await screen.findByText('Dziękujemy! Zapisano 1 znak, pominięto 1 znak.')).toBeInTheDocument()
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Nowa seria' }))
    expect(screen.getByLabelText('Liczba powtórzeń')).toBeInTheDocument()
  })
})

describe('CollectionPage progress from all visits', () => {
  // Wraps the shared fetch mock and answers the progress request with `classIds` (or a failure).
  function mockProgress(classIds: number[] | 'fail') {
    const base = mockFetch(201)
    const fn = vi.fn((url: string) =>
      url === '/api/writers/progress'
        ? classIds === 'fail'
          ? Promise.reject(new TypeError('network'))
          : Promise.resolve({ status: 200, json: () => Promise.resolve({ class_ids: classIds, count: classIds.length }) })
        : base(url),
    )
    vi.stubGlobal('fetch', fn)
    return fn
  }
  const firstIds = Array.from({ length: 30 }, (_, i) => i)

  it('shows how many characters were already written', async () => {
    mockProgress(firstIds)
    renderAt('/collect')

    expect(await screen.findByText('Masz już 30 z 92 znaków.')).toBeInTheDocument()
  })

  it('asks for progress with the writer id and plans the missing characters first', async () => {
    const user = userEvent.setup()
    const fetchMock = mockProgress(firstIds)
    renderAt('/collect')
    await screen.findByText('Masz już 30 z 92 znaków.')
    await start(user)

    await screen.findByRole('heading', { name: 'Przepisz znak' })
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u === '/api/writers/progress')!
    expect(JSON.parse(call[1].body as string)).toEqual({ writer_id: getWriter()!.writer_id })
    const plan = loadProgress()!.plan
    expect(plan.slice(0, 62).every((id) => !firstIds.includes(id))).toBe(true)
    expect(plan.slice(62).every((id) => firstIds.includes(id))).toBe(true)
  })

  it('falls back to the plain plan without a message when the progress request fails', async () => {
    const user = userEvent.setup()
    mockProgress('fail')
    renderAt('/collect')
    await start(user)

    await screen.findByRole('heading', { name: 'Przepisz znak' })
    expect(loadProgress()?.plan).toHaveLength(92)
  })

  it('refreshes the count when the start screen is shown again after pausing', async () => {
    const user = userEvent.setup()
    const served: number[] = []
    mockProgress(served)
    renderAt('/collect')
    await screen.findByText('Masz już 0 z 92 znaków.')
    await start(user)
    await screen.findByRole('heading', { name: 'Przepisz znak' })

    served.push(1, 2, 3) // the server now holds three samples
    await user.click(screen.getByRole('button', { name: 'Przerwij' }))

    expect(await screen.findByText('Masz już 3 z 92 znaków.')).toBeInTheDocument()
  })
})

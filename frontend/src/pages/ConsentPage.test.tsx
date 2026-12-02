import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../router'
import { consentVersion } from '../consent'
import { formatCode } from '../participantCode'
import { acceptConsent, getWriter, withdrawConsent } from '../writer'

function renderAt(path: string, state?: unknown) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [{ pathname: path, state }] })} />)
}

// Fetch mock answering every call with one status ('network' rejects); other calls (health check) fail.
function mockFetch(status: number | 'network', urls = ['/api/consents', '/api/consents/withdraw']) {
  const fn = vi.fn((url: string) =>
    urls.includes(url) && status !== 'network'
      ? Promise.resolve({ status, json: () => Promise.resolve({}) })
      : Promise.reject(new TypeError('network')),
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

const bodyOf = (fn: ReturnType<typeof mockFetch>, url: string) => {
  const call = (fn.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u === url)
  return call && JSON.parse(call[1].body as string)
}

beforeEach(() => {
  localStorage.clear()
  withdrawConsent()
})

describe('ConsentPage', () => {
  it('enables the start button only after the checkbox is checked', async () => {
    const user = userEvent.setup()
    renderAt('/')
    const start = screen.getByRole('button', { name: 'Rozpoczynam' })
    expect(start).toBeDisabled()
    await user.click(screen.getByRole('checkbox'))
    expect(start).toBeEnabled()
  })

  it('stores optional answers and goes to /write', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('radio', { name: 'Lewą' }))
    await user.click(screen.getByRole('radio', { name: 'Średnio' }))
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
    expect(getWriter()?.writer_info).toEqual({ handedness: 'left', japanese_level: 'intermediate' })
  })

  it('returns to the requested writing mode after consent', async () => {
    const user = userEvent.setup()
    renderAt('/collect')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Zbieranie danych' })).toBeInTheDocument()
  })

  it('keeps the query string of the requested page through the consent', async () => {
    const user = userEvent.setup()
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/collect?powtorzenia=2'] })} />)
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('Liczba powtórzeń')).toHaveValue('2')
  })

  it('keeps the query string on "Dalej" and drops a hash or a foreign path', () => {
    acceptConsent({ handedness: null, japanese_level: null })
    renderAt('/', { from: '/collect?powtorzenia=3#x' })
    expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/collect?powtorzenia=3')
  })

  it.each(['/result?x=1', '//evil.example/collect', 'https://evil.example/collect', '/collectx?a=1'])(
    'does not follow the target %s',
    (from) => {
      acceptConsent({ handedness: null, japanese_level: null })
      renderAt('/', { from })
      expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/write')
    },
  )

  it('returns to /write when /write was requested', async () => {
    const user = userEvent.setup()
    renderAt('/write')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('falls back to /write for an unknown or non-string target', async () => {
    const user = userEvent.setup()
    renderAt('/', { from: '/result' })
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('sends "Dalej" to the requested mode when consent is already valid', () => {
    acceptConsent({ handedness: null, japanese_level: null })
    renderAt('/', { from: '/collect' })
    expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/collect')
  })

  it('stores null for "Wolę nie podawać"', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(getWriter()?.writer_info).toEqual({ handedness: null, japanese_level: null })
  })

  it('shows the participant code and lets the writer withdraw consent', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(200)
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    const id = getWriter()!.writer_id

    await user.click(screen.getByRole('link', { name: 'Zgoda' }))
    expect(screen.getByText(/Twój kod uczestnika/)).toBeInTheDocument()
    expect(screen.getByText(formatCode(id))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Wycofaj zgodę' }))
    await user.click(screen.getByRole('button', { name: 'Tak, wycofaj' }))
    await waitFor(() => expect(getWriter()).toBeNull())
    expect(bodyOf(fetchMock, '/api/consents/withdraw')).toEqual({ writer_id: id })
    expect(screen.getByRole('button', { name: 'Rozpoczynam' })).toBeDisabled()
  })

  it('keeps the consent and shows an alert when the withdrawal cannot be saved', async () => {
    const user = userEvent.setup()
    mockFetch('network')
    acceptConsent({ handedness: null, japanese_level: null })
    renderAt('/')
    await user.click(screen.getByRole('button', { name: 'Wycofaj zgodę' }))
    await user.click(screen.getByRole('button', { name: 'Tak, wycofaj' }))

    expect(await screen.findByText(/Nie udało się zapisać wycofania zgody/)).toHaveTextContent(
      'Nie udało się zapisać wycofania zgody – sprawdź połączenie i spróbuj ponownie.',
    )
    expect(getWriter()).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Dalej' })).toBeInTheDocument()
  })

  it('posts the consent with the stored id, version and time, and remembers it was recorded', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })
    const writer = getWriter()!
    expect(bodyOf(fetchMock, '/api/consents')).toEqual({
      writer_id: writer.writer_id,
      consent_version: consentVersion,
      accepted_at: writer.accepted_at,
    })
    expect(writer.consent_recorded).toBe(true)
  })

  it('posts the new version when an older consent is accepted again, keeping the writer id', async () => {
    const user = userEvent.setup()
    const old = acceptConsent(null)
    localStorage.setItem('momo.writer.v1', JSON.stringify({ ...old, consent_version: 'old' }))
    const fetchMock = mockFetch(201)
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })
    expect(bodyOf(fetchMock, '/api/consents')).toMatchObject({
      writer_id: old.writer_id,
      consent_version: consentVersion,
    })
  })

  it('still continues when recording fails; the writing page records it later', async () => {
    const user = userEvent.setup()
    mockFetch('network')
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    expect(await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
    expect(getWriter()?.consent_recorded).toBe(false)
  })

  it('forgets a writer id the server knows as withdrawn and asks for consent again', async () => {
    const user = userEvent.setup()
    mockFetch(409)
    renderAt('/collect')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    expect(
      await screen.findByText('Zgoda dla tego identyfikatora została wycofana – udziel jej ponownie.'),
    ).toBeInTheDocument()
    expect(getWriter()).toBeNull()
    expect(screen.getByRole('button', { name: 'Rozpoczynam' })).toBeDisabled()
  })

  it('renders option keys without React warnings and keeps stored values', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/')
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()

    await user.click(screen.getByRole('radio', { name: 'Wcale' }))
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(getWriter()?.writer_info).toEqual({ handedness: null, japanese_level: 'none' })
  })
})

import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderAt } from '../test-helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consentVersion } from '../consent'
import { formatCode } from '../participantCode'
import { acceptConsent, getWriter, withdrawConsent } from '../writer'

const renderWithState = (path: string, state?: unknown) => renderAt({ pathname: path, state })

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

  it('stores optional answers and goes to /collect by default', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('radio', { name: 'Lewą' }))
    await user.click(screen.getByRole('radio', { name: 'Średnio' }))
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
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
    renderAt('/collect?powtorzenia=2')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('Liczba powtórzeń')).toHaveValue('2')
  })

  it('keeps the query string on "Dalej" and drops a hash or a foreign path', () => {
    acceptConsent({ handedness: null, japanese_level: null }, 'pl')
    renderWithState('/', { from: '/collect?powtorzenia=3#x' })
    expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/collect?powtorzenia=3')
  })

  it.each(['/result?x=1', '//evil.example/collect', 'https://evil.example/collect', '/collectx?a=1'])(
    'does not follow the target %s',
    (from) => {
      acceptConsent({ handedness: null, japanese_level: null }, 'pl')
      renderWithState('/', { from })
      expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/collect')
    },
  )

  it('returns to /write when /write was requested', async () => {
    const user = userEvent.setup()
    renderAt('/write')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('falls back to /collect for an unknown or non-string target', async () => {
    const user = userEvent.setup()
    renderWithState('/', { from: '/result' })
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
  })

  it('sends "Dalej" to /collect when consent is valid and no page was requested', () => {
    acceptConsent({ handedness: null, japanese_level: null }, 'pl')
    renderAt('/')
    expect(screen.getByRole('link', { name: 'Dalej' })).toHaveAttribute('href', '/collect')
  })

  it('sends "Dalej" to the requested mode when consent is already valid', () => {
    acceptConsent({ handedness: null, japanese_level: null }, 'pl')
    renderWithState('/', { from: '/collect' })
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
    acceptConsent({ handedness: null, japanese_level: null }, 'pl')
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

    await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })
    const writer = getWriter()!
    expect(bodyOf(fetchMock, '/api/consents')).toEqual({
      writer_id: writer.writer_id,
      consent_version: consentVersion,
      accepted_at: writer.accepted_at,
      language: 'pl',
    })
    expect(writer.consent_recorded).toBe(true)
  })

  it('shows the English consent text and records its language', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(201)
    renderAt('/', 'en')
    expect(screen.getByText(/I am at least 18 years old/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(getWriter()?.consent_recorded).toBe(true))
    expect(getWriter()?.consent_language).toBe('en')
    expect(bodyOf(fetchMock, '/api/consents')).toMatchObject({ consent_version: consentVersion, language: 'en' })
  })

  it('posts the new version when an older consent is accepted again, keeping the writer id', async () => {
    const user = userEvent.setup()
    const old = acceptConsent(null, 'pl')
    localStorage.setItem('momo.writer.v1', JSON.stringify({ ...old, consent_version: 'old' }))
    const fetchMock = mockFetch(201)
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

    await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })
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

    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()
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

  describe('participant code lookup', () => {
    const FOUND_ID = '3f6c1a52-9b0e-4c4b-9a43-2d8f0b7e1c11'

    // Answers the lookup with `lookup` ({status, body}); consent recordings succeed.
    function mockLookup(lookup: { status: number; body?: unknown } | 'network') {
      const fn = vi.fn((url: string) => {
        if (url === '/api/writers/lookup') {
          return lookup === 'network'
            ? Promise.reject(new TypeError('network'))
            : Promise.resolve({ status: lookup.status, json: () => Promise.resolve(lookup.body ?? {}) })
        }
        if (url === '/api/consents') return Promise.resolve({ status: 201, json: () => Promise.resolve({}) })
        return Promise.reject(new TypeError('network'))
      })
      vi.stubGlobal('fetch', fn)
      return fn
    }

    async function enterCode(user: ReturnType<typeof userEvent.setup>, code: string) {
      await user.click(screen.getByRole('button', { name: /Pisałeś\(-aś\) już wcześniej/ }))
      await user.type(screen.getByLabelText('Kod uczestnika'), code)
      await user.click(screen.getByRole('button', { name: 'Sprawdź kod' }))
    }

    it('continues as the found writer: stores the id and records the consent for it', async () => {
      const user = userEvent.setup()
      const fetchMock = mockLookup({ status: 200, body: { writer_id: FOUND_ID } })
      renderAt('/')
      await enterCode(user, '3f6c-1A52-9b0e')

      expect(await screen.findByText(/Znaleziono kod 3F6C-1A52-9B0E/)).toBeInTheDocument()
      expect(bodyOf(fetchMock, '/api/writers/lookup')).toEqual({ code: '3f6c1a529b0e' })
      await user.click(screen.getByRole('checkbox'))
      await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))

      await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })
      expect(getWriter()?.writer_id).toBe(FOUND_ID)
      expect(bodyOf(fetchMock, '/api/consents')).toMatchObject({ writer_id: FOUND_ID })
    })

    it('says the code was not found on 404 and keeps a new writer id', async () => {
      const user = userEvent.setup()
      mockLookup({ status: 404 })
      renderAt('/')
      await enterCode(user, '3F6C-1A52-9B0E')

      expect(await screen.findByRole('alert')).toHaveTextContent('Nie znaleziono kodu, sprawdź go.')
      await user.click(screen.getByRole('checkbox'))
      await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
      await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })
      expect(getWriter()?.writer_id).not.toBe(FOUND_ID)
    })

    it('asks to contact the researchers when the code is ambiguous (409)', async () => {
      const user = userEvent.setup()
      mockLookup({ status: 409 })
      renderAt('/')
      await enterCode(user, '3F6C-1A52-9B0E')

      expect(await screen.findByRole('alert')).toHaveTextContent(/więcej niż jednej osoby – napisz do nas/)
    })

    it('shows a retry message on a network error', async () => {
      const user = userEvent.setup()
      mockLookup('network')
      renderAt('/')
      await enterCode(user, '3F6C-1A52-9B0E')

      expect(await screen.findByRole('alert')).toHaveTextContent(/sprawdź połączenie i spróbuj ponownie/)
    })

    it('rejects a malformed code without calling the server', async () => {
      const user = userEvent.setup()
      const fetchMock = mockLookup({ status: 404 })
      renderAt('/')
      await enterCode(user, '3F6C-1A52')

      expect(await screen.findByRole('alert')).toHaveTextContent('Kod ma 12 znaków')
      expect(bodyOf(fetchMock, '/api/writers/lookup')).toBeUndefined()
    })
  })
})

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../router'
import type { ExportEvent, ExportPreview } from './reviewApi'

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown }

function mockApi(handler: Handler) {
  const fn = vi.fn((url: string, init?: RequestInit) => {
    const { status, body } = url === '/api/health' ? { status: 200, body: { status: 'ok' } } : handler(url, init)
    return Promise.resolve({
      ok: status < 300,
      status,
      json: () => Promise.resolve(body),
      blob: () => Promise.resolve(new Blob(['zip'])),
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="kana92-v1-20261201-abcd1234.zip"' }),
    })
  })
  vi.stubGlobal('fetch', fn)
  return () => fn.mock.calls.filter(([url]) => url !== '/api/health') as unknown as [string, RequestInit?][]
}

const event = (changes: Partial<ExportEvent> = {}): ExportEvent => ({
  id: 1,
  reviewer: 'anna',
  created_at: '2026-12-01T10:00:00Z',
  filters: { status: ['verified'], pointer_type: ['pen'], mode: 'all', writers: 'all', since: '2026-11-01', until: null },
  samples: 42,
  dataset_version: 'kana92-v1-20261201-abcd1234',
  sha256: 'a'.repeat(64),
  ...changes,
})

const previewBody = (changes: Partial<ExportPreview> = {}): ExportPreview => ({
  samples: 12,
  writers: 3,
  classes: 9,
  training_ready: true,
  warnings: [],
  filters: {},
  ...changes,
})

const renderExport = () =>
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/review/export'] })} />)

describe('export page', () => {
  beforeEach(() => {
    sessionStorage.clear()
    sessionStorage.setItem('momo.reviewer.v1', 'secret')
  })

  it('renders the form, the link in the layout and the history', async () => {
    mockApi(() => ({ status: 200, body: [event()] }))
    renderExport()

    expect(screen.getByRole('link', { name: 'Eksport danych' })).toHaveAttribute('href', '/review/export')
    expect(screen.getByRole('button', { name: 'Wyloguj' })).toBeInTheDocument()
    expect(screen.getByLabelText('Zweryfikowane')).not.toBeChecked()
    expect(screen.getByLabelText('mysz')).toBeInTheDocument()
    expect(screen.getByLabelText('zbieranie danych')).toBeInTheDocument()
    expect(screen.getByText(/domyślnie: tylko zweryfikowane/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pobierz ZIP' })).toBeDisabled()

    const row = (await screen.findAllByRole('row'))[1]
    expect(within(row).getByText('anna')).toBeInTheDocument()
    expect(within(row).getByText('42')).toBeInTheDocument()
    expect(within(row).getByText('kana92-v1-20261201-abcd1234')).toBeInTheDocument()
    expect(within(row).getByText(/status: zweryfikowana; urządzenia: rysik; od: 2026-11-01/)).toBeInTheDocument()
    expect(within(row).getByTitle('a'.repeat(64))).toHaveTextContent('aaaaaaaaaaaa…')
  })

  it('shows the preview with warnings and a note when the set is not training-ready', async () => {
    const user = userEvent.setup()
    const calls = mockApi((url) =>
      url.endsWith('/preview')
        ? { status: 200, body: previewBody({ training_ready: false, warnings: ['mało próbek'] }) }
        : { status: 200, body: [] },
    )
    renderExport()

    await user.click(screen.getByLabelText('Odrzucone'))
    await user.click(screen.getByLabelText('rysik'))
    await user.type(screen.getByLabelText('Kody uczestników'), 'ABCD-1234-5678, aaaa\nbbbb')
    await user.click(screen.getByRole('button', { name: 'Podsumowanie' }))

    expect(await screen.findByText('Próbki: 12, uczestnicy: 3, klasy: 9')).toBeInTheDocument()
    expect(screen.getByText(/nie jest gotowy do treningu/)).toBeInTheDocument()
    expect(screen.getByText('mało próbek')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pobierz ZIP' })).toBeEnabled()
    const [, init] = calls().find(([url]) => url.endsWith('/preview'))!
    expect(JSON.parse(init!.body as string)).toEqual({
      statuses: ['rejected'],
      pointers: ['pen'],
      writers: ['ABCD-1234-5678', 'aaaa', 'bbbb'],
    })

    await user.click(screen.getByLabelText('Odrzucone'))
    expect(screen.queryByText(/Próbki: 12/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pobierz ZIP' })).toBeDisabled()
  })

  it('says so when no samples match and keeps the download disabled', async () => {
    const user = userEvent.setup()
    mockApi((url) =>
      url.endsWith('/preview')
        ? { status: 422, body: { detail: 'no samples match the filters' } }
        : { status: 200, body: [] },
    )
    renderExport()

    await user.click(screen.getByRole('button', { name: 'Podsumowanie' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Brak próbek spełniających wybrane filtry.')
    expect(screen.getByRole('button', { name: 'Pobierz ZIP' })).toBeDisabled()
  })

  it('downloads the zip through a temporary link and refreshes the history', async () => {
    const user = userEvent.setup()
    let exports = [] as ExportEvent[]
    const calls = mockApi((url, init) => {
      if (url.endsWith('/preview')) return { status: 200, body: previewBody() }
      if (init?.method === 'POST') {
        exports = [event()]
        return { status: 200 }
      }
      return { status: 200, body: exports }
    })
    const createObjectURL = vi.fn(() => 'blob:zip')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('kana92-v1-20261201-abcd1234.zip')
      expect(this.href).toBe('blob:zip')
    })
    renderExport()
    await screen.findByText('Brak eksportów.')

    await user.click(screen.getByRole('button', { name: 'Podsumowanie' }))
    await user.click(await screen.findByRole('button', { name: 'Pobierz ZIP' }).then((b) => (expect(b).toBeEnabled(), b)))

    expect(await screen.findByText('kana92-v1-20261201-abcd1234')).toBeInTheDocument()
    expect(click).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:zip')
    expect(calls().filter(([url, init]) => url === '/api/review/exports' && !init?.method)).toHaveLength(2)
  })

  it('logs out when the token is rejected', async () => {
    mockApi(() => ({ status: 401, body: { detail: 'invalid reviewer token' } }))
    renderExport()

    expect(await screen.findByText('Nieprawidłowy token recenzenta.')).toBeInTheDocument()
    expect(screen.getByLabelText('Token recenzenta')).toBeInTheDocument()
  })
})

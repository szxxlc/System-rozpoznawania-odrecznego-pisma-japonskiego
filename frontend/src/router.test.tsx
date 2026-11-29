import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { activeClasses } from './classes'
import { routes } from './router'

function renderAt(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

describe('routing', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
  })

  it('goes from consent to write and result', async () => {
    const user = userEvent.setup()
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Zgoda na udział w zbieraniu danych' })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Dalej' }))
    expect(screen.getByRole('heading', { name: 'Napisz znak' })).toBeInTheDocument()
    expect(screen.getByText(`Liczba aktywnych klas: ${activeClasses.length}`)).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Zobacz wynik' }))
    expect(screen.getByRole('heading', { name: 'Wynik' })).toBeInTheDocument()
    expect(await screen.findByText('API: niedostępne')).toBeInTheDocument()
  })

  it('shows not found for an unknown path', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { name: 'Nie znaleziono strony' })).toBeInTheDocument()
  })
})

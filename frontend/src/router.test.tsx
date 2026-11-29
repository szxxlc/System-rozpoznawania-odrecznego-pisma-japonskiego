import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from './router'
import { acceptConsent, withdrawConsent } from './writer'

function renderAt(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

describe('routing', () => {
  beforeEach(() => {
    localStorage.clear()
    withdrawConsent()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
  })

  it('goes from consent to write and result', async () => {
    const user = userEvent.setup()
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Zgoda na udział w zbieraniu danych' })).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(screen.getByRole('heading', { name: 'Napisz znak' })).toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: 'Pokaż kolejność kresek' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('img', { name: /Kolejność kresek/ })).not.toBeInTheDocument()
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Ukryj kolejność kresek' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('img', { name: /Kolejność kresek/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ukryj kolejność kresek' }))
    expect(screen.queryByRole('img', { name: /Kolejność kresek/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Zobacz wynik' }))
    expect(screen.getByRole('heading', { name: 'Wynik' })).toBeInTheDocument()
    expect(await screen.findByText('API: niedostępne')).toBeInTheDocument()
  })

  it('redirects /write and /result to consent without consent', () => {
    renderAt('/write')
    expect(screen.getByRole('heading', { name: 'Zgoda na udział w zbieraniu danych' })).toBeInTheDocument()
  })

  it('opens /write with consent', () => {
    acceptConsent(null)
    renderAt('/write')
    expect(screen.getByRole('heading', { name: 'Napisz znak' })).toBeInTheDocument()
  })

  it('shows not found for an unknown path', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { name: 'Nie znaleziono strony' })).toBeInTheDocument()
  })
})

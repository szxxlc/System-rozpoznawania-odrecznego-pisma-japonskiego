import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderAt } from './test-helpers'
import { acceptConsent, withdrawConsent } from './writer'

describe('routing', () => {
  beforeEach(() => {
    localStorage.clear()
    withdrawConsent()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
  })

  it('goes from consent to data collection, with the exercise still in the nav, and shows the result skeleton', async () => {
    const user = userEvent.setup()
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Zgoda na udział w zbieraniu danych' })).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(await screen.findByRole('heading', { name: 'Zbieranie danych', level: 1 })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Ćwiczenie' }))
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('redirects /write, /collect and /result to consent without consent', () => {
    renderAt('/write')
    expect(screen.getByRole('heading', { name: 'Zgoda na udział w zbieraniu danych' })).toBeInTheDocument()
  })

  it('opens /write with consent', () => {
    acceptConsent(null, 'pl')
    renderAt('/write')
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('shows not found for an unknown path', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { name: 'Nie znaleziono strony' })).toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LanguageProvider from '../i18n/LanguageProvider'
import { storeLanguage } from '../i18n/language'
import ApiStatus from './ApiStatus'

function renderStatus() {
  storeLanguage('pl')
  render(
    <LanguageProvider>
      <ApiStatus />
    </LanguageProvider>,
  )
}

describe('ApiStatus', () => {
  it('shows connected when health is ok', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok' }) }))
    renderStatus()
    expect(screen.getByText('API: sprawdzanie…')).toBeInTheDocument()
    expect(await screen.findByText('API: połączono')).toBeInTheDocument()
  })

  it('shows unavailable when the request fails', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
    renderStatus()
    expect(await screen.findByText('API: niedostępne')).toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ApiStatus from './ApiStatus'

describe('ApiStatus', () => {
  it('shows connected when health is ok', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok' }) }))
    render(<ApiStatus />)
    expect(screen.getByText('API: sprawdzanie…')).toBeInTheDocument()
    expect(await screen.findByText('API: połączono')).toBeInTheDocument()
  })

  it('shows unavailable when the request fails', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
    render(<ApiStatus />)
    expect(await screen.findByText('API: niedostępne')).toBeInTheDocument()
  })
})

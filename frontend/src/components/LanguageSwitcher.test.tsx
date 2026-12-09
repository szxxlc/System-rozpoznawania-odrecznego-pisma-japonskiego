import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { LANG_KEY } from '../i18n/language'
import { getWriter, acceptConsent, withdrawConsent } from '../writer'
import { mockFetch, renderAt } from '../test-helpers'

beforeEach(() => {
  mockFetch(201)
  withdrawConsent()
})

describe('Layout language', () => {
  it('shows Polish by default with the switcher in the header', () => {
    renderAt('/')
    expect(screen.getByRole('navigation', { name: 'Główna nawigacja' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Język' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'PL' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('is translated when started in English', async () => {
    renderAt('/', 'en')
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Data collection' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument()
    expect(await screen.findByText('API: unavailable')).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
  })

  it('switches language, remembers it and keeps writer and consent', () => {
    const writer = acceptConsent(null, 'pl')
    renderAt('/write')
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem(LANG_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(getWriter()).toEqual(writer)
  })
})

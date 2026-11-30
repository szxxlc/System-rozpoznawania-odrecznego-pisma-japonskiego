import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../router'
import { acceptConsent, getWriter, withdrawConsent } from '../writer'

function renderAt(path: string, state?: unknown) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [{ pathname: path, state }] })} />)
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
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
    expect(getWriter()?.writer_info).toEqual({ handedness: 'left', japanese_level: 'intermediate' })
  })

  it('returns to the requested writing mode after consent', async () => {
    const user = userEvent.setup()
    renderAt('/collect')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(screen.getByRole('heading', { name: 'Przepisz znak' })).toBeInTheDocument()
  })

  it('returns to /write when /write was requested', async () => {
    const user = userEvent.setup()
    renderAt('/write')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
  })

  it('falls back to /write for an unknown or non-string target', async () => {
    const user = userEvent.setup()
    renderAt('/', { from: '/result' })
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    expect(screen.getByRole('heading', { name: 'Napisz znak z pamięci' })).toBeInTheDocument()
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
    renderAt('/')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Rozpoczynam' }))
    const id = getWriter()!.writer_id

    await user.click(screen.getByRole('link', { name: 'Zgoda' }))
    expect(screen.getByText(/Twój kod uczestnika/)).toBeInTheDocument()
    expect(screen.getByText(id.slice(0, 8))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Wycofaj zgodę' }))
    await user.click(screen.getByRole('button', { name: 'Tak, wycofaj' }))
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

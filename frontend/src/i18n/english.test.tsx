import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearProgress, saveProgress } from '../collection/progress'
import { consentFor } from '../consent'
import type { ResultState } from '../pages/ResultPage'
import { drawStroke, mockFetch, renderAt } from '../test-helpers'
import { acceptConsent, getWriter, withdrawConsent } from '../writer'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  clearProgress()
  withdrawConsent()
})

const consented = () => acceptConsent({ handedness: 'right', japanese_level: 'none' }, 'en')

describe('English rendering', () => {
  it('ConsentPage', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/', 'en')
    expect(screen.getByRole('heading', { name: 'Consent to take part in data collection' })).toBeInTheDocument()
    expect(screen.getByText('Optional questions')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Which hand do you write with?' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Left' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Intermediate' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio', { name: 'Prefer not to say' })).toHaveLength(2)
    expect(screen.getByRole('button', { name: consentFor('en').startLabel })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Have you written here before? Enter your participant code' }))
    await user.click(screen.getByRole('button', { name: 'Check code' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The code has 12 characters')
  })

  it('ConsentPage once consent is given', () => {
    consented()
    renderAt('/', 'en')
    expect(screen.getByText(/^Consent given on .+ \(version .+\)\.$/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Withdraw consent' })).toBeInTheDocument()
  })

  it('CollectionPage: start screen, series and summary', async () => {
    const user = userEvent.setup()
    consented()
    mockFetch(201)
    renderAt('/collect', 'en')
    expect(screen.getByRole('heading', { name: 'Data collection', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('Number of repetitions')).toBeInTheDocument()

    saveProgress({
      version: 1,
      plan: [0, 1],
      index: 0,
      repetitions: 1,
      savedCount: 0,
      skippedCount: 0,
      startedAt: '2026-01-01T00:00:00.000Z',
    })
    cleanup()
    renderAt('/collect', 'en')
    await user.click(await screen.findByRole('button', { name: 'Continue series (0 / 2)' }))
    expect(screen.getByRole('heading', { name: 'Copy the character' })).toBeInTheDocument()
    expect(screen.getByText('Character 1 / 2')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Series progress' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /^Template of the character/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /^Stroke order of the character/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide stroke order' }))
    expect(screen.getByRole('button', { name: 'Show stroke order' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByRole('heading', { name: 'Series finished' })).toBeInTheDocument()
    expect(screen.getByText('Thank you! Saved 0 characters, skipped 2 characters.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New series' })).toBeInTheDocument()
  })

  it('WritingPage', async () => {
    const user = userEvent.setup()
    consented()
    mockFetch([500, 201])
    renderAt('/write', 'en')
    expect(screen.getByRole('heading', { name: 'Write the character from memory' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Character writing area' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Skip character' })).toBeInTheDocument()
    drawStroke()
    expect(screen.getByText(/^Strokes: 1 · points: \d+ · device: mouse · pressure: /)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on the server – please try again.')
  })

  describe('ResultPage', () => {
    const state: ResultState = {
      sampleId: 'abc',
      expectedClassId: 0,
      mode: 'exercise',
      drawing: {
        strokes: [{ points: [{ x: 10, y: 10, t: 0, p: null }] }],
        canvas: { width_css_px: 180, height_css_px: 180, device_pixel_ratio: 1 },
        pointerType: 'mouse',
        clearCount: 0,
      },
    }

    it('shows the result and the verdict', async () => {
      const user = userEvent.setup()
      consented()
      vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
          url.endsWith('/predict')
            ? Promise.resolve({
                status: 200,
                json: () => Promise.resolve({ model_version: 'mock', predicted_class_id: 4, predicted_character: 'x', created_at: 'now' }),
              })
            : url.endsWith('/feedback')
              ? Promise.resolve({
                  status: 200,
                  json: () => Promise.resolve({ ai_marked_correct: false, user_final_marked_correct: false, created_at: 'now' }),
                })
              : Promise.reject(new TypeError('network')),
        ),
      )
      renderAt({ pathname: '/result', state }, 'en')
      expect(screen.getByText('Recognizing the character…')).toBeInTheDocument()
      expect(await screen.findByRole('heading', { name: 'Sample saved' })).toBeInTheDocument()
      expect(screen.getByText(/Character to write:/)).toHaveTextContent('Character to write: あ (a)')
      expect(screen.getByText(/Recognized character:/)).toBeInTheDocument()
      expect(screen.getByText('✗ Incorrect')).toBeInTheDocument()
      expect(screen.getByRole('note')).toHaveTextContent('This is a test version')
      expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Recorded sample' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Change to correct – I wrote it right' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Accept the result' }))
      expect(await screen.findByText('Not passed')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Next character' })).toHaveAttribute('href', '/write')
    })

    it('shows what each of two models recognized', async () => {
      consented()
      vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
          url.endsWith('/predict')
            ? Promise.resolve({
                status: 200,
                json: () =>
                  Promise.resolve({
                    model_version: 'offline_cnn-x',
                    predicted_class_id: 4,
                    predicted_character: 'x',
                    other_models: [{ model_version: 'online_bilstm-y', predicted_class_id: 0, predicted_character: 'y' }],
                    created_at: 'now',
                  }),
              })
            : Promise.reject(new TypeError('network')),
        ),
      )
      renderAt({ pathname: '/result', state }, 'en')
      expect(await screen.findByText('Recognized correctly only by: Online model (pen movement).')).toBeInTheDocument()
      expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'Offline model (image of the character): お (o) ✗',
        'Online model (pen movement): あ (a) ✓',
      ])
    })

    it('without a sample offers the two modes', () => {
      consented()
      renderAt({ pathname: '/result', state: null }, 'en')
      expect(screen.getByText('There is no saved sample yet. Choose a mode:')).toBeInTheDocument()
      expect(screen.getAllByRole('link', { name: 'Practice' })).toHaveLength(2) // navigation and the mode button
    })
  })

  it('NotFoundPage', () => {
    renderAt('/nope', 'en')
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to the home page' })).toHaveAttribute('href', '/')
  })

  it('ParticipantCode', async () => {
    const user = userEvent.setup()
    consented()
    mockFetch(201)
    renderAt('/', 'en')
    expect(screen.getByText(/Your participant code:/)).toBeInTheDocument()
    expect(screen.getByText(/^Save this code\./)).toBeInTheDocument()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText('Could not copy – select the code and copy it manually.')).toBeInTheDocument()
  })
})

describe('switching language mid-flow', () => {
  it('keeps the writer and the consent', () => {
    const writer = consented()
    renderAt('/')
    expect(screen.getByText(/^Zgoda udzielona/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByText(/^Consent given on/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: consentFor('en').startLabel })).not.toBeInTheDocument()
    expect(getWriter()).toEqual(writer)
    fireEvent.click(screen.getByRole('button', { name: 'PL' }))
    expect(screen.getByText(/^Zgoda udzielona/)).toBeInTheDocument()
    expect(getWriter()?.writer_id).toBe(writer.writer_id)
  })

  it('keeps the form state and shows the lookup error in the new language', async () => {
    const user = userEvent.setup()
    mockFetch(201)
    renderAt('/')
    await user.click(screen.getByRole('radio', { name: 'Lewą' }))
    await user.click(screen.getByRole('button', { name: /Pisałeś/ }))
    await user.click(screen.getByRole('button', { name: 'Sprawdź kod' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Kod ma 12 znaków')
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByRole('radio', { name: 'Left' })).toBeChecked()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The code has 12 characters'))
    expect(getWriter()).toBeNull()
  })
})

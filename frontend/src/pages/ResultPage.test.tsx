import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderAt } from '../test-helpers'
import { acceptConsent, withdrawConsent } from '../writer'
import type { ResultState } from './ResultPage'

const drawing: ResultState['drawing'] = {
  strokes: [{ points: [{ x: 10, y: 10, t: 0, p: null }] }],
  canvas: { width_css_px: 180, height_css_px: 180, device_pixel_ratio: 1 },
  pointerType: 'mouse',
  clearCount: 0,
}
const state = (mode: ResultState['mode'] = 'exercise'): ResultState => ({
  sampleId: 'abc',
  expectedClassId: 0, // あ (a)
  mode,
  drawing,
})

type Reply = { status: number; body?: unknown } | 'network'
const respond = (reply: Reply) =>
  reply === 'network'
    ? Promise.reject(new TypeError('network'))
    : Promise.resolve({ status: reply.status, json: () => Promise.resolve(reply.body ?? {}) })

// Answers predict and feedback calls with the given replies in turn (the last one repeats); other
// URLs (the footer's health check) fail.
function mockApi(predict: Reply[] | Reply, feedback: Reply[] | Reply = { status: 500 }) {
  const queues: Record<string, Reply[]> = {
    '/api/samples/abc/predict': [predict].flat(),
    '/api/samples/abc/feedback': [feedback].flat(),
  }
  const fn = vi.fn((url: string) => {
    const queue = queues[url]
    if (!queue) return Promise.reject(new TypeError('network'))
    return respond(queue.length > 1 ? queue.shift()! : queue[0])
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
const callsTo = (fn: ReturnType<typeof mockApi>, suffix: string) =>
  (fn.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url.endsWith(suffix))
const feedbackBodies = (fn: ReturnType<typeof mockApi>) =>
  callsTo(fn, '/feedback').map(([, init]) => JSON.parse(init.body as string))

const predicted = (classId: number, modelVersion = 'mock'): Reply => ({
  status: 200,
  body: { model_version: modelVersion, predicted_class_id: classId, predicted_character: 'x', created_at: 'now' },
})
const feedbackOk = (aiCorrect: boolean, userFinal: boolean): Reply => ({
  status: 200,
  body: { ai_marked_correct: aiCorrect, user_final_marked_correct: userFinal, created_at: 'now' },
})

function renderResult(resultState: ResultState | null = state()) {
  const entry = { pathname: '/result', state: resultState }
  renderAt(entry)
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  withdrawConsent()
  acceptConsent({ handedness: 'right', japanese_level: 'none' }, 'pl')
})

describe('ResultPage', () => {
  it('shows a loading message, then the prediction with template, replay and verdict', async () => {
    mockApi(predicted(4))
    renderResult()
    expect(screen.getByText('Rozpoznawanie znaku…')).toHaveAttribute('aria-live', 'polite')

    expect(await screen.findByText(/Rozpoznany znak:/)).toHaveTextContent('Rozpoznany znak: お (o)')
    expect(screen.getByText(/Znak do napisania:/)).toHaveTextContent('Znak do napisania: あ (a)')
    expect(screen.getByLabelText('Wzorzec znaku あ (a)')).toBeInTheDocument()
    expect(screen.getByLabelText('Zapis próbki')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Odtwórz' })).toBeInTheDocument()
    expect(screen.getByText('✗ Niepoprawnie')).toBeInTheDocument()
  })

  it('marks a matching prediction as correct', async () => {
    mockApi(predicted(0))
    renderResult()
    expect(await screen.findByText('✓ Poprawnie')).toBeInTheDocument()
  })

  it('shows the test-version note for the mock model', async () => {
    mockApi(predicted(0))
    renderResult()
    expect(await screen.findByRole('note')).toHaveTextContent('To wersja testowa')
  })

  describe('with two models', () => {
    const both = (main: number, other: number): Reply => ({
      status: 200,
      body: {
        model_version: 'offline_cnn-x',
        predicted_class_id: main,
        predicted_character: 'x',
        other_models: [{ model_version: 'online_bilstm-y', predicted_class_id: other, predicted_character: 'y' }],
        created_at: 'now',
      },
    })
    const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent)

    it('lists what each model recognized and that both are right', async () => {
      mockApi(both(0, 0))
      renderResult()
      expect(await screen.findByText('Oba modele rozpoznały zadany znak.')).toBeInTheDocument()
      expect(rows()).toEqual(['Model offline (obraz znaku): あ (a) ✓', 'Model online (ruch pisaka): あ (a) ✓'])
      expect(screen.getByText('✓ Poprawnie')).toBeInTheDocument()
    })

    it('says when only one model is right; the main model decides the verdict', async () => {
      mockApi(both(4, 0))
      renderResult()
      expect(await screen.findByText('Zadany znak rozpoznał tylko: Model online (ruch pisaka).')).toBeInTheDocument()
      expect(rows()).toEqual(['Model offline (obraz znaku): お (o) ✗', 'Model online (ruch pisaka): あ (a) ✓'])
      expect(screen.getByText('✗ Niepoprawnie')).toBeInTheDocument()
    })

    it('says when neither model is right', async () => {
      mockApi(both(4, 1))
      renderResult()
      expect(await screen.findByText('Żaden model nie rozpoznał zadanego znaku.')).toBeInTheDocument()
    })

    it('with the fusion as main model, shows it first and counts only the two networks', async () => {
      mockApi({
        status: 200,
        body: {
          model_version: 'fusion-w0.60-offline_cnn-x+online_bilstm-y',
          predicted_class_id: 0,
          predicted_character: 'x',
          other_models: [
            { model_version: 'offline_cnn-x', predicted_class_id: 4, predicted_character: 'x' },
            { model_version: 'online_bilstm-y', predicted_class_id: 0, predicted_character: 'y' },
          ],
          created_at: 'now',
        },
      })
      renderResult()
      expect(await screen.findByText('Zadany znak rozpoznał tylko: Model online (ruch pisaka).')).toBeInTheDocument()
      expect(rows()).toEqual([
        'Połączenie obu modeli: あ (a) ✓',
        'Model offline (obraz znaku): お (o) ✗',
        'Model online (ruch pisaka): あ (a) ✓',
      ])
      expect(screen.getByText('✓ Poprawnie')).toBeInTheDocument()
    })
  })

  it('has no test-version note for a real model', async () => {
    mockApi(predicted(0, 'cnn-1'))
    renderResult()
    await screen.findByText('✓ Poprawnie')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('accepting posts the AI verdict as the final decision', async () => {
    const user = userEvent.setup()
    const fn = mockApi(predicted(14), feedbackOk(false, false))
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Akceptuję wynik' }))
    expect(await screen.findByText('Niezaliczone')).toBeInTheDocument()
    expect(feedbackBodies(fn)).toEqual([{ user_final_marked_correct: false }])
  })

  it('changing posts the opposite of the AI verdict', async () => {
    const user = userEvent.setup()
    const fn = mockApi(predicted(14), feedbackOk(false, true))
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Zmieniam na poprawnie – napisałem dobrze' }))
    expect(await screen.findByText('Zaliczone')).toBeInTheDocument()
    expect(feedbackBodies(fn)).toEqual([{ user_final_marked_correct: true }])
  })

  it('offers to change a correct verdict to incorrect', async () => {
    const user = userEvent.setup()
    const fn = mockApi(predicted(0), feedbackOk(true, false))
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Zmieniam na niepoprawnie' }))
    expect(await screen.findByText('Niezaliczone')).toBeInTheDocument()
    expect(feedbackBodies(fn)).toEqual([{ user_final_marked_correct: false }])
  })

  it('hides the next link until a decision, then links to the mode and takes focus', async () => {
    const user = userEvent.setup()
    mockApi(predicted(0), feedbackOk(true, true))
    renderResult(state('collection'))
    const accept = await screen.findByRole('button', { name: 'Akceptuję wynik' })
    expect(screen.queryByRole('link', { name: 'Następny znak' })).not.toBeInTheDocument()
    await user.click(accept)
    expect(await screen.findByRole('link', { name: 'Następny znak' })).toHaveAttribute('href', '/collect')
    await waitFor(() => expect(screen.getByText('Zaliczone').parentElement).toHaveFocus())
  })

  it('offers a retry and the next link when the prediction fails', async () => {
    const user = userEvent.setup()
    mockApi([{ status: 503 }, predicted(0)])
    renderResult()
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się rozpoznać znaku.')
    expect(screen.getByRole('link', { name: 'Następny znak' })).toHaveAttribute('href', '/write')
    await user.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }))
    expect(await screen.findByText('✓ Poprawnie')).toBeInTheDocument()
  })

  it('offers only the next link when the sample is not found', async () => {
    mockApi({ status: 404 })
    renderResult()
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie znaleziono zapisanej próbki.')
    expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Następny znak' })).toBeInTheDocument()
  })

  it('shows an alert on a feedback network error and retries the same decision', async () => {
    const user = userEvent.setup()
    const fn = mockApi(predicted(14), ['network', feedbackOk(false, false)])
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Akceptuję wynik' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się zapisać oceny')
    expect(screen.queryByRole('link', { name: 'Następny znak' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Akceptuję wynik' }))
    expect(await screen.findByText('Niezaliczone')).toBeInTheDocument()
    expect(feedbackBodies(fn)).toEqual([{ user_final_marked_correct: false }, { user_final_marked_correct: false }])
  })

  it('says the sample was already assessed on a conflict', async () => {
    const user = userEvent.setup()
    mockApi(predicted(0), { status: 409, body: { detail: 'feedback already recorded with a different decision' } })
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Akceptuję wynik' }))
    expect(await screen.findByText('Ocena tej próbki została już zapisana.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Następny znak' })).toBeInTheDocument()
  })

  it('predicts again when the server has no prediction yet', async () => {
    const user = userEvent.setup()
    const fn = mockApi(predicted(0), { status: 409, body: { detail: 'sample has no prediction yet' } })
    renderResult()
    await user.click(await screen.findByRole('button', { name: 'Akceptuję wynik' }))
    await waitFor(() => expect(callsTo(fn, '/predict')).toHaveLength(2))
    expect(await screen.findByRole('button', { name: 'Akceptuję wynik' })).toBeEnabled()
  })

  it('without state links to both modes', () => {
    mockApi(predicted(0))
    renderResult(null)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('link', { name: 'Ćwiczenie' })).toHaveAttribute('href', '/write')
    expect(main.getByRole('link', { name: 'Zbieranie danych' })).toHaveAttribute('href', '/collect')
  })
})

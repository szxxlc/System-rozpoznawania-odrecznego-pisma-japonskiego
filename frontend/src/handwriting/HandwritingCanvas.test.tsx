import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import HandwritingCanvas, { type Drawing } from './HandwritingCanvas'
import { renderIn } from '../test-helpers'

const pointer = (extra: PointerEventInit = {}): PointerEventInit => ({
  pointerId: 1,
  pointerType: 'pen',
  isPrimary: true,
  button: 0,
  pressure: 0.5,
  clientX: 50,
  clientY: 60,
  ...extra,
})

function setup() {
  const onChange = vi.fn<(d: Drawing) => void>()
  renderIn(<HandwritingCanvas onChange={onChange} />)
  const canvas = screen.getByLabelText('Pole do pisania znaku')
  const last = () => onChange.mock.lastCall![0]
  return { canvas, onChange, last }
}

describe('HandwritingCanvas', () => {
  it('renders a canvas and a clear button', () => {
    const { canvas } = setup()
    expect(canvas.tagName).toBe('CANVAS')
    expect(screen.getByRole('button', { name: 'Wyczyść' })).toBeInTheDocument()
  })

  it('reports a recorded stroke', () => {
    const { canvas, last } = setup()
    fireEvent.pointerDown(canvas, pointer())
    fireEvent.pointerMove(canvas, pointer({ clientX: 70, clientY: 80 }))
    fireEvent.pointerMove(canvas, pointer({ clientX: 90, clientY: 100 }))
    fireEvent.pointerUp(canvas, pointer({ clientX: 90, clientY: 100 }))

    const drawing = last()
    expect(drawing.pointerType).toBe('pen')
    expect(drawing.canvas.width_css_px).toBe(360)
    expect(drawing.strokes).toHaveLength(1)
    expect(drawing.strokes[0].points.map((p) => [p.x, p.y, p.p])).toEqual([
      [50, 60, 0.5],
      [70, 80, 0.5],
      [90, 100, 0.5],
    ])
  })

  it('does not record an extra point on pointer up and keeps the last pen pressure', () => {
    const { canvas, last } = setup()
    fireEvent.pointerDown(canvas, pointer({ pressure: 0.4 }))
    fireEvent.pointerMove(canvas, pointer({ clientX: 70, clientY: 80, pressure: 0.6 }))
    fireEvent.pointerMove(canvas, pointer({ clientX: 90, clientY: 100, pressure: 0.8 }))
    fireEvent.pointerUp(canvas, pointer({ clientX: 90, clientY: 100, pressure: 0 }))

    const points = last().strokes[0].points
    expect(points).toHaveLength(3)
    const lastPoint = points[points.length - 1]
    expect([lastPoint.x, lastPoint.y]).toEqual([90, 100])
    expect(lastPoint.p).toBeCloseTo(0.8, 5) // PointerEvent.pressure is a float32
  })

  it('keeps drawing when pointer capture fails', () => {
    const { canvas, last } = setup()
    canvas.setPointerCapture = () => {
      throw new DOMException('No active pointer with the given id', 'NotFoundError')
    }
    fireEvent.pointerDown(canvas, pointer())

    expect(last().strokes).toHaveLength(1)
    expect(last().strokes[0].points).toHaveLength(1)
  })

  it('ignores moves without contact', () => {
    const { canvas, onChange } = setup()
    fireEvent.pointerMove(canvas, pointer({ button: -1 }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('clears the drawing and counts the clears', async () => {
    const { canvas, last } = setup()
    fireEvent.pointerDown(canvas, pointer())
    fireEvent.pointerUp(canvas, pointer())
    expect(last().strokes).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Wyczyść' }))
    expect(last()).toMatchObject({ strokes: [], pointerType: null, clearCount: 1 })
  })
})

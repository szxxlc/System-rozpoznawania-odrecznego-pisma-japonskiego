import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HandwritingSample } from '../types/sample'
import StrokeReplay from './StrokeReplay'
import { renderIn } from '../test-helpers'

const strokes: HandwritingSample['strokes'] = [
  {
    points: [
      { x: 90, y: 90, t: 0 },
      { x: 180, y: 180, t: 100 },
    ],
  },
]
const canvas = { width_css_px: 180, height_css_px: 180, device_pixel_ratio: 1 }

function fakeContext() {
  const lineTo = vi.fn()
  const ctx = { setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo, stroke: vi.fn() }
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext
  return { ctx, lineTo }
}

describe('StrokeReplay', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  beforeEach(() => vi.stubGlobal('devicePixelRatio', 1))
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext
    vi.useRealTimers()
  })

  it('draws the whole sample at once, scaled to the display size', () => {
    const { lineTo } = fakeContext()
    renderIn(<StrokeReplay strokes={strokes} canvas={canvas} />)

    expect(screen.getByRole('img', { name: 'Zapis próbki' })).toBeInTheDocument()
    expect(lineTo).toHaveBeenLastCalledWith(320, 320) // 180 px recorded -> 320 px displayed
  })

  it('draws instantly when the user prefers reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const raf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    const { ctx } = fakeContext()
    renderIn(<StrokeReplay strokes={strokes} canvas={canvas} />)
    ctx.clearRect.mockClear()

    await userEvent.click(screen.getByRole('button', { name: 'Odtwórz' }))

    expect(raf).not.toHaveBeenCalled()
    expect(ctx.clearRect).toHaveBeenCalledTimes(1)
    expect(ctx.lineTo).toHaveBeenLastCalledWith(320, 320)
  })

  it('animates by the recorded time otherwise', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { lineTo } = fakeContext()
    renderIn(<StrokeReplay strokes={strokes} canvas={canvas} />)

    await userEvent.click(screen.getByRole('button', { name: 'Odtwórz' }))
    lineTo.mockClear()
    frames.shift()!(1050) // 50 ms in: the second point (t = 100) is not there yet
    expect(lineTo).toHaveBeenLastCalledWith(160, 160) // a dot at the first point
    expect(frames).toHaveLength(1)

    frames.shift()!(1100)
    expect(lineTo).toHaveBeenLastCalledWith(320, 320)
    expect(frames).toHaveLength(0) // finished: no more frames
  })

  it('starts by itself, at the chosen speed, and replays again when the key changes', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { lineTo } = fakeContext()
    const { rerender } = renderIn(<StrokeReplay strokes={strokes} canvas={canvas} autoPlay speed={4} />)

    expect(frames).toHaveLength(1)
    lineTo.mockClear()
    frames.shift()!(1025) // 25 ms * 4 = 100 ms of the recording: all done
    expect(lineTo).toHaveBeenLastCalledWith(320, 320)
    expect(frames).toHaveLength(0)

    rerender(<StrokeReplay strokes={strokes} canvas={canvas} autoPlay speed={4} replayKey={1} />)
    expect(frames).toHaveLength(1)
  })

  it('shows numbers and arrows once the replay has finished', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { ctx } = fakeContext()
    const withText = Object.assign(ctx, { fill: vi.fn(), fillText: vi.fn(), closePath: vi.fn() })
    renderIn(<StrokeReplay strokes={strokes} canvas={canvas} autoPlay annotated />)

    frames.shift()!(1050)
    expect(withText.fillText).not.toHaveBeenCalled() // plain ink while it is being drawn
    frames.shift()!(1100)
    expect(withText.fillText).toHaveBeenCalledWith('1', expect.any(Number), expect.any(Number))
  })
})

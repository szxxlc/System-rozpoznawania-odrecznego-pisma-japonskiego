import { describe, expect, it } from 'vitest'
import { renderStrokes } from './renderStrokes'

function fakeContext() {
  const calls: unknown[][] = []
  const record = (name: string) => (...args: unknown[]) => calls.push([name, ...args])
  const ctx = {
    setTransform: record('setTransform'),
    clearRect: record('clearRect'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    stroke: record('stroke'),
    closePath: record('closePath'),
    fill: record('fill'),
    fillText: record('fillText'),
  } as unknown as CanvasRenderingContext2D
  return { ctx, calls, of: (name: string) => calls.filter((c) => c[0] === name).map((c) => c.slice(1)) }
}

const p = (x: number, y: number, t: number) => ({ x, y, t })
const strokes = [
  { points: [p(10, 20, 0), p(30, 40, 10)] },
  { points: [p(50, 60, 100), p(70, 80, 110)] },
]

describe('renderStrokes', () => {
  it('clears the area and draws every stroke as a path', () => {
    const { ctx, calls, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 2, size: 100 })

    expect(of('setTransform')).toEqual([[2, 0, 0, 2, 0, 0]])
    expect(of('clearRect')).toEqual([[0, 0, 100, 100]])
    expect(of('moveTo')).toEqual([[10, 20], [50, 60]])
    expect(of('lineTo')).toEqual([[30, 40], [70, 80]])
    expect(calls.filter((c) => c[0] === 'stroke')).toHaveLength(2)
  })

  it('scales recorded coordinates to the display size', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 1, size: 180, scale: 0.5 })

    expect(of('moveTo')).toEqual([[5, 10], [25, 30]])
    expect(of('lineTo')).toEqual([[15, 20], [35, 40]])
  })

  it('draws only points up to the given time', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 1, size: 100, upToT: 100 })

    expect(of('moveTo')).toEqual([[10, 20], [50, 60]])
    // the second stroke has one point so far: it becomes a dot (line to itself)
    expect(of('lineTo')).toEqual([[30, 40], [50, 60]])
  })

  it('skips strokes that have not started yet', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 1, size: 100, upToT: 5 })

    expect(of('moveTo')).toEqual([[10, 20]])
    expect(of('stroke')).toHaveLength(1)
  })

  it('only clears when there is nothing to draw', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, [], { dpr: 1, size: 100 })

    expect(of('clearRect')).toHaveLength(1)
    expect(of('beginPath')).toHaveLength(0)
  })

  it('annotates finished strokes with colours, numbers and arrows', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 1, size: 100, annotate: true })

    expect(of('fillText').map(([text]) => text)).toEqual(['1', '2'])
    expect(of('fill')).toHaveLength(2) // an arrow head per stroke
    expect((ctx as unknown as { strokeStyle: string }).strokeStyle).not.toBe('#0f172a')
  })

  it('draws a plain ink trace by default', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, strokes, { dpr: 1, size: 100 })
    expect(of('fillText')).toEqual([])
  })

  it('skips the arrow of a stroke that is too short to have a direction', () => {
    const { ctx, of } = fakeContext()
    renderStrokes(ctx, [{ points: [p(10, 10, 0)] }], { dpr: 1, size: 100, annotate: true })
    expect(of('fill')).toEqual([])
    expect(of('fillText')).toHaveLength(1)
  })
})

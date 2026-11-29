import schema from '@shared/sample.schema.json'
import submission from '@shared/examples/submission.json'
import { describe, expect, it } from 'vitest'
import {
  MAX_POINTS_PER_STROKE,
  MAX_STROKES,
  addPoints,
  clear,
  endStroke,
  initialState,
  startStroke,
  type PointerInput,
  type RecorderState,
} from './strokeRecorder'

const size = { width: 360, height: 360 }

const input = (over: Partial<PointerInput> = {}): PointerInput => ({
  pointerId: 1,
  pointerType: 'mouse',
  isPrimary: true,
  button: 0,
  x: 100,
  y: 100,
  timeStamp: 1000,
  pressure: 0.5,
  ...over,
})

// Records one stroke through the given points (x, relative time) and ends it.
function stroke(state: RecorderState, over: Partial<PointerInput>, pts: [number, number][], t0 = 1000) {
  let s = startStroke(state, input({ ...over, x: pts[0][0], timeStamp: t0 + pts[0][1] }), size)
  s = addPoints(
    s,
    pts.slice(1).map(([x, t]) => input({ ...over, x, timeStamp: t0 + t })),
    size,
  )
  return endStroke(s, over.pointerId ?? 1)
}

const allPoints = (s: RecorderState) => s.strokes.flatMap((st) => st.points)

describe('strokeRecorder', () => {
  it('records a mouse stroke with null pressure', () => {
    const s = stroke(initialState, {}, [[10, 0], [20, 8], [30, 16]])
    expect(s.pointerType).toBe('mouse')
    expect(s.strokes).toHaveLength(1)
    expect(s.strokes[0].points).toEqual([
      { x: 10, y: 100, t: 0, p: null },
      { x: 20, y: 100, t: 8, p: null },
      { x: 30, y: 100, t: 16, p: null },
    ])
  })

  it('records pen pressure', () => {
    const s = stroke(initialState, { pointerType: 'pen', pressure: 0.42 }, [[10, 0], [20, 8]])
    expect(s.pointerType).toBe('pen')
    expect(allPoints(s).map((p) => p.p)).toEqual([0.42, 0.42])
  })

  it('records touch with null pressure', () => {
    const s = stroke(initialState, { pointerType: 'touch', pressure: 1 }, [[10, 0], [20, 8]])
    expect(s.pointerType).toBe('touch')
    expect(allPoints(s).every((p) => p.p === null)).toBe(true)
  })

  it('keeps strokes separate and time relative to the first pointerdown, non-decreasing', () => {
    let s = stroke(initialState, {}, [[10, 0], [20, 50]], 5000)
    // second stroke has an earlier timestamp than the end of the first one
    s = stroke(s, {}, [[30, 20], [40, 70]], 5000)
    expect(s.strokes).toHaveLength(2)
    const ts = allPoints(s).map((p) => p.t)
    expect(ts[0]).toBe(0)
    expect(ts).toEqual([0, 50, 50, 70])
  })

  it('ignores hover moves without a pointerdown', () => {
    const s = addPoints(initialState, [input({ button: -1 })], size)
    expect(s).toBe(initialState)
  })

  it('ignores the pen eraser and the barrel/right button', () => {
    expect(startStroke(initialState, input({ button: 5 }), size)).toBe(initialState)
    expect(startStroke(initialState, input({ button: 2 }), size)).toBe(initialState)
  })

  it('ignores non-primary pointers and unknown pointer types', () => {
    expect(startStroke(initialState, input({ isPrimary: false }), size)).toBe(initialState)
    expect(startStroke(initialState, input({ pointerType: '' }), size)).toBe(initialState)
  })

  it('ignores a second pointerdown during a stroke', () => {
    const s = startStroke(initialState, input(), size)
    expect(startStroke(s, input({ pointerId: 2, x: 50 }), size)).toBe(s)
    // moves of another pointer are not recorded either
    expect(addPoints(s, [input({ pointerId: 2, x: 50 })], size).strokes[0].points).toHaveLength(1)
  })

  it('locks the input type until clear', () => {
    let s = stroke(initialState, { pointerType: 'pen' }, [[10, 0], [20, 5]])
    expect(startStroke(s, input({ pointerType: 'touch' }), size)).toBe(s)
    s = stroke(s, { pointerType: 'pen' }, [[30, 10], [40, 15]])
    expect(s.strokes).toHaveLength(2)
    s = clear()
    expect(startStroke(s, input({ pointerType: 'touch' }), size).pointerType).toBe('touch')
  })

  it('ends the stroke at the first point outside the canvas and ignores later moves', () => {
    let s = startStroke(initialState, input({ x: 350, timeStamp: 1000 }), size)
    s = addPoints(s, [input({ x: 355, timeStamp: 1010 }), input({ x: 361, timeStamp: 1020 }), input({ x: 300, timeStamp: 1030 })], size)
    expect(s.activePointerId).toBeNull()
    expect(s.strokes[0].points.map((p) => p.x)).toEqual([350, 355])
    expect(addPoints(s, [input({ x: 200 })], size)).toBe(s)
    // a new pointerdown starts a new stroke
    expect(startStroke(s, input({ x: 200 }), size).strokes).toHaveLength(2)
  })

  it('does not start a stroke outside the canvas', () => {
    expect(startStroke(initialState, input({ y: -1 }), size)).toBe(initialState)
  })

  it('limits the number of strokes', () => {
    let s = initialState
    for (let i = 0; i < MAX_STROKES + 3; i++) s = stroke(s, {}, [[10, i], [20, i + 1]])
    expect(s.strokes).toHaveLength(MAX_STROKES)
  })

  it('limits the number of points per stroke', () => {
    let s = startStroke(initialState, input(), size)
    s = addPoints(s, Array.from({ length: MAX_POINTS_PER_STROKE + 10 }, (_, i) => input({ timeStamp: 1001 + i })), size)
    expect(s.strokes[0].points).toHaveLength(MAX_POINTS_PER_STROKE)
  })

  it('resets everything on clear', () => {
    const s = stroke(initialState, {}, [[10, 0], [20, 5]], 9000)
    expect(s.t0).toBe(9000)
    expect(clear()).toEqual(initialState)
    expect(stroke(clear(), {}, [[10, 0]], 123).strokes[0].points[0].t).toBe(0)
  })
})

describe('sample composition', () => {
  it('fits the shared sample schema for strokes, canvas and device', () => {
    const s = stroke(initialState, { pointerType: 'pen', pressure: 0.3 }, [[10, 0], [20, 8], [30, 16]])
    const sample = {
      ...submission,
      device: { ...submission.device, pointer_type: s.pointerType },
      canvas: { width_css_px: 360, height_css_px: 360, device_pixel_ratio: 2 },
      strokes: s.strokes,
    }

    const { point } = schema.$defs
    for (const p of sample.strokes[0].points) {
      expect(Object.keys(p).sort()).toEqual(Object.keys(point.properties).sort())
      expect(p.t).toBeGreaterThanOrEqual(0)
      expect(p.p == null || (p.p >= 0 && p.p <= 1)).toBe(true)
    }
    expect(schema.properties.device.properties.pointer_type.enum).toContain(sample.device.pointer_type)
    expect(Object.keys(sample.canvas).sort()).toEqual(Object.keys(schema.properties.canvas.properties).sort())
    expect(sample.strokes.length).toBeGreaterThanOrEqual(schema.properties.strokes.minItems)
    expect(Object.keys(sample.strokes[0])).toEqual(['points'])
  })
})
